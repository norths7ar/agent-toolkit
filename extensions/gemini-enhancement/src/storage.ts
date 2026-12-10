import type { ChatRecord, DockStoreData, ExtractedChat, NotebookRecord } from "./types.ts";

const STORAGE_KEY = "gnd_store_v4";
const LEGACY_STORAGE_KEYS = ["gnd_store_v1", "gnd_store_v2", "gnd_store_v3"];
const MAX_CHATS_PER_NOTEBOOK = 60;

export interface StoreBackend {
  load: () => Promise<DockStoreData>;
  save: (store: DockStoreData) => Promise<void>;
}

export function createEmptyStore(): DockStoreData {
  return {
    version: 1,
    revision: 0,
    pinned: false,
    debug: false,
    notebooks: {},
  };
}

export async function loadStore(): Promise<DockStoreData> {
  void chrome.storage.local.remove(LEGACY_STORAGE_KEYS);
  const result = await chrome.storage.local.get(STORAGE_KEY);
  const raw = result[STORAGE_KEY] as Partial<DockStoreData> | undefined;
  if (!raw || raw.version !== 1 || typeof raw.notebooks !== "object" || raw.notebooks === null) {
    return createEmptyStore();
  }
  return {
    version: 1,
    revision: raw.revision ?? 0,
    pinned: Boolean(raw.pinned),
    debug: Boolean(raw.debug),
    notebooks: raw.notebooks,
  };
}

export async function saveStore(store: DockStoreData): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEY]: store });
}

/**
 * Creates a serialized read-modify-write queue. The background service worker owns
 * the sole production instance; creating one per tab does not coordinate tab writes.
 */
export function createStoreMutator(backend: StoreBackend = { load: loadStore, save: saveStore }) {
  let queue: Promise<unknown> = Promise.resolve();

  return function mutateStore(
    mutator: (latest: DockStoreData) => boolean,
  ): Promise<{ store: DockStoreData; changed: boolean }> {
    const run = queue.then(async () => {
      const latest = await backend.load();
      const changed = mutator(latest);
      if (changed) {
        latest.revision = (latest.revision ?? 0) + 1;
        await backend.save(latest);
      }
      return { store: latest, changed };
    });
    queue = run.catch(() => undefined);
    return run;
  };
}

/** Both mutation replies and storage events must pass the same freshness check. */
export function isStoreAtLeastAsRecent(next: DockStoreData, current: DockStoreData): boolean {
  return (next.revision ?? 0) >= (current.revision ?? 0);
}

export function subscribeStore(listener: (store: DockStoreData) => void): () => void {
  const handler = (
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: string,
  ): void => {
    if (areaName !== "local" || !changes[STORAGE_KEY]) {
      return;
    }
    const next = changes[STORAGE_KEY].newValue as DockStoreData | undefined;
    if (next && next.version === 1) {
      listener(next);
    }
  };
  chrome.storage.onChanged.addListener(handler);
  return () => chrome.storage.onChanged.removeListener(handler);
}

export function upsertNotebookInStore(
  store: DockStoreData,
  input: { id: string; title?: string; emoji?: string; visitedAt?: number },
): boolean {
  const id = input.id.toLowerCase();
  const existing = store.notebooks[id];
  const cleanTitle = input.title?.trim();
  const cleanEmoji = input.emoji?.trim();

  if (!existing) {
    store.notebooks[id] = {
      id,
      title: cleanTitle && cleanTitle.length > 0 ? cleanTitle : "Notebook",
      ...(cleanEmoji ? { emoji: cleanEmoji } : {}),
      lastVisitedAt: input.visitedAt ?? Date.now(),
      chats: [],
    };
    return true;
  }

  let changed = false;
  if (cleanTitle && cleanTitle.length > 0 && cleanTitle !== existing.title) {
    existing.title = cleanTitle;
    changed = true;
  }
  if (cleanEmoji && cleanEmoji !== existing.emoji) {
    existing.emoji = cleanEmoji;
    changed = true;
  }
  if (input.visitedAt !== undefined && input.visitedAt > existing.lastVisitedAt) {
    existing.lastVisitedAt = input.visitedAt;
    changed = true;
  }
  return changed;
}

/**
 * Replaces or merges a Notebook's chat list.
 * When `replaceExisting` is true (a verified complete Notebook chat snapshot),
 * the incoming order is preserved verbatim, deleted chats are pruned, and an empty list
 * clears the cached chats.
 */
export function mergeNotebookChatsInStore(
  store: DockStoreData,
  notebookId: string,
  incoming: ExtractedChat[],
  replaceExisting: boolean,
): boolean {
  if (!replaceExisting && incoming.length === 0) {
    return false;
  }

  const id = notebookId.toLowerCase();
  if (!store.notebooks[id]) {
    upsertNotebookInStore(store, { id });
  }
  const notebook = store.notebooks[id]!;
  const existingById = new Map<string, ChatRecord>(notebook.chats.map((c) => [c.id, c]));

  const now = Date.now();
  const nextList: ChatRecord[] = [];
  const addedIds = new Set<string>();

  for (let i = 0; i < incoming.length; i++) {
    const item = incoming[i]!;
    const chatId = item.id.toLowerCase();
    if (addedIds.has(chatId)) {
      continue;
    }
    addedIds.add(chatId);

    const prev = existingById.get(chatId);
    const title = item.title.trim() || prev?.title || "Untitled chat";
    const updatedAt = item.updatedAt ?? now - i;
    nextList.push({ id: chatId, title, updatedAt });
  }

  if (!replaceExisting) {
    for (const prev of notebook.chats) {
      if (!addedIds.has(prev.id)) {
        nextList.push(prev);
      }
    }
  }

  const nextChats = nextList.slice(0, MAX_CHATS_PER_NOTEBOOK);
  const changed =
    nextChats.length !== notebook.chats.length ||
    nextChats.some((chat, idx) => {
      const prev = notebook.chats[idx];
      return !prev || prev.id !== chat.id || prev.title !== chat.title;
    });

  if (changed) {
    notebook.chats = nextChats;
  }
  return changed;
}

export function upsertSingleChatInStore(
  store: DockStoreData,
  notebookId: string,
  chat: { id: string; title?: string; updatedAt?: number },
  attributedAt?: number,
): boolean {
  const nbId = notebookId.toLowerCase();
  const chatId = chat.id.toLowerCase();
  const snapshotStartedAt = store.notebooks[nbId]?.snapshotStartedAt;
  const canInsert =
    attributedAt !== undefined &&
    (snapshotStartedAt === undefined || snapshotStartedAt < attributedAt);
  if (!store.notebooks[nbId]) {
    if (!canInsert) return false;
    upsertNotebookInStore(store, { id: nbId });
  }
  const notebook = store.notebooks[nbId]!;
  const existingIndex = notebook.chats.findIndex((c) => c.id === chatId);
  const cleanTitle = chat.title?.trim();

  if (existingIndex === -1) {
    if (!canInsert) return false;
    const record: ChatRecord = {
      id: chatId,
      title: cleanTitle && cleanTitle.length > 0 ? cleanTitle : "New chat",
      updatedAt: chat.updatedAt ?? Date.now(),
    };
    notebook.chats = [record, ...notebook.chats].slice(0, MAX_CHATS_PER_NOTEBOOK);
    return true;
  }

  const existing = notebook.chats[existingIndex]!;
  let changed = false;
  if (cleanTitle && cleanTitle.length > 0 && cleanTitle !== existing.title) {
    existing.title = cleanTitle;
    changed = true;
  }
  if (chat.updatedAt !== undefined && chat.updatedAt > existing.updatedAt) {
    existing.updatedAt = chat.updatedAt;
    changed = true;
  }
  return changed;
}

export function findNotebookIdByChatId(store: DockStoreData, chatId: string): string | undefined {
  const target = chatId.toLowerCase();
  for (const notebook of Object.values(store.notebooks)) {
    if (notebook.chats.some((c) => c.id === target)) {
      return notebook.id;
    }
  }
  return undefined;
}

export function getSortedNotebooks(store: DockStoreData): NotebookRecord[] {
  return Object.values(store.notebooks).sort((a, b) => {
    const aRecent = Math.max(a.lastVisitedAt, a.chats[0]?.updatedAt ?? 0);
    const bRecent = Math.max(b.lastVisitedAt, b.chats[0]?.updatedAt ?? 0);
    if (bRecent !== aRecent) {
      return bRecent - aRecent;
    }
    return a.title.localeCompare(b.title);
  });
}
