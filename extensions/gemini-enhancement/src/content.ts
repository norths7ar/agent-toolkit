import {
  cleanPageTitle,
  extractNotebookHomeSnapshot,
  extractSidebarNotebooks,
  snapshotBelongsToNotebook,
} from "./dom-extract.ts";
import { GeminiNotebookDockPanel } from "./panel.ts";
import {
  findNotebookIdByChatId,
  isStoreAtLeastAsRecent,
  loadStore,
  subscribeStore,
} from "./storage.ts";
import { mutateStore } from "./store-client.ts";
import type { StoreOperation } from "./store-operations.ts";
import type { NotebookSnapshotMessage } from "./notebook-bridge.ts";
import {
  BRIDGE_CHANNEL,
  parseGeminiUrl,
  type BridgeMessage,
  type DockStoreData,
  type ParsedGeminiRoute,
} from "./types.ts";

const NEW_CHAT_ATTRIBUTION_TTL_MS = 20_000;
const SIDEBAR_CLICK_GUARD_MS = 3_000;

function attributionTime(): number {
  return performance.timeOrigin + performance.now();
}

interface NotebookVisitState {
  notebookId: string;
  previousNotebook?: { id: string; title?: string };
}

interface PendingAttribution {
  notebookId: string;
  armedAt: number;
}

async function bootstrap(): Promise<void> {
  let store: DockStoreData = await loadStore();
  let currentRoute: ParsedGeminiRoute = parseGeminiUrl(window.location.href);
  let previousRoute: ParsedGeminiRoute = { kind: "other" };
  let visitState: NotebookVisitState | null = null;
  let pendingAttribution: PendingAttribution | null = null;
  let activeAttributedChat: (PendingAttribution & { chatId: string }) | null = null;
  let lastSidebarClickAt = 0;

  const debugLog = (...args: unknown[]): void => {
    if (store.debug) {
      console.debug("[GND]", ...args);
    }
  };

  const acceptStore = (nextStore: DockStoreData): void => {
    if (!isStoreAtLeastAsRecent(nextStore, store)) {
      return;
    }
    store = nextStore;
    panel.update(store, currentRoute);
  };

  const applyMutation = async (operations: StoreOperation[]): Promise<void> => {
    try {
      const result = await mutateStore(operations);
      acceptStore(result.store);
    } catch (error) {
      console.error("[GND] Could not save notebook changes", error);
    }
  };

  const syncSidebarNotebooks = (): void => {
    const sidebarNotebooks = extractSidebarNotebooks(document);
    if (sidebarNotebooks.length === 0) {
      return;
    }
    void applyMutation([{ type: "upsert-notebooks", notebooks: sidebarNotebooks }]);
  };

  const syncCurrentNotebookHome = (): void => {
    if (currentRoute.kind !== "notebook") {
      return;
    }
    const nbId = currentRoute.notebookId;
    if (!visitState || visitState.notebookId !== nbId) {
      visitState = {
        notebookId: nbId,
      };
    }

    const snap = extractNotebookHomeSnapshot(document, nbId);
    const belongs = snapshotBelongsToNotebook(snap, visitState.previousNotebook);

    debugLog("notebook snapshot", {
      nbId,
      belongs,
      headerReady: snap.headerReady,
      composerReady: snap.composerReady,
      title: snap.title,
      expectedTitle: snap.expectedTitle,
      chatCount: snap.chats.length,
    });

    const sidebarNotebooks = extractSidebarNotebooks(document);
    if (!belongs && sidebarNotebooks.length === 0) {
      return;
    }

    const operations: StoreOperation[] = [];
    if (belongs) {
      const notebook = {
        id: nbId,
        ...(snap.title ? { title: snap.title } : {}),
        ...(snap.emoji ? { emoji: snap.emoji } : {}),
        visitedAt: Date.now(),
      };
      // DOM describes the title, never whether a paginated list is complete.
      operations.push({ type: "upsert-notebooks", notebooks: [notebook] });
    }
    operations.push({ type: "upsert-notebooks", notebooks: sidebarNotebooks });
    void applyMutation(operations);
  };

  const panel = new GeminiNotebookDockPanel(store, currentRoute, {
    onTogglePin: () => {
      void applyMutation([{ type: "toggle-setting", setting: "pinned" }]);
    },
    onToggleDebug: () => {
      void applyMutation([{ type: "toggle-setting", setting: "debug" }]);
    },
    onBeforeOpen: () => {
      if (currentRoute.kind === "notebook") {
        syncCurrentNotebookHome();
      } else {
        syncSidebarNotebooks();
      }
    },
  });

  subscribeStore(acceptStore);
  // Notebook titles/sidebar links may mount long after document_idle on slow loads.
  // Watch only relevant mutations; the panel lives in a separate shadow tree.
  let metadataFrame = 0;
  const metadataSelector =
    'notebook-title-container-content, .notebook-title-container-content, a[href*="/notebook/"]';
  const metadataObserver = new MutationObserver((records) => {
    const relevant = records.some((record) => {
      const target = record.target instanceof Element ? record.target : record.target.parentElement;
      if (target?.closest(metadataSelector)) return true;
      return [...record.addedNodes].some(
        (node) =>
          node instanceof Element &&
          (node.matches(metadataSelector) || node.querySelector(metadataSelector)),
      );
    });
    if (!relevant || metadataFrame) return;
    metadataFrame = requestAnimationFrame(() => {
      metadataFrame = 0;
      syncSidebarNotebooks();
      syncCurrentNotebookHome();
    });
  });
  metadataObserver.observe(document.body, { childList: true, subtree: true, characterData: true });
  // Reconcile writes that happened between the initial load and subscribing.
  // Revision ordering also makes a late read safe alongside live notifications.
  void loadStore()
    .then(acceptStore)
    .catch((error: unknown) => {
      console.error("[GND] Could not refresh notebook storage", error);
    });

  // Track user intent so ordinary sidebar clicks never get misattributed to a Notebook,
  // while starting a new chat from a Notebook composer explicitly arms attribution.
  document.addEventListener(
    "click",
    (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) {
        return;
      }

      if (target.closest('a.gem-nav-list-item, a[href="/app"], nav, bard-sidenav, mat-sidenav')) {
        lastSidebarClickAt = Date.now();
        pendingAttribution = null;
        return;
      }

      if (currentRoute.kind === "notebook") {
        if (
          target.closest(
            'a.project-chat-row-content, button[aria-label*="Send" i], button[type="submit"]',
          )
        ) {
          pendingAttribution = { notebookId: currentRoute.notebookId, armedAt: attributionTime() };
        }
      }
    },
    true,
  );

  document.addEventListener(
    "keydown",
    (event: KeyboardEvent) => {
      if (
        currentRoute.kind === "notebook" &&
        event.key === "Enter" &&
        !event.shiftKey &&
        !event.isComposing
      ) {
        const target = event.target instanceof Element ? event.target : null;
        if (target?.closest('rich-textarea, [contenteditable="true"], textarea')) {
          pendingAttribution = { notebookId: currentRoute.notebookId, armedAt: attributionTime() };
        }
      }
    },
    true,
  );

  let settleTimers: number[] = [];
  const clearSettleTimers = (): void => {
    for (const id of settleTimers) {
      window.clearTimeout(id);
    }
    settleTimers = [];
  };

  const syncCurrentChatTitle = (): void => {
    if (currentRoute.kind !== "chat") {
      return;
    }
    const chatId = currentRoute.chatId;
    const knownNbId = findNotebookIdByChatId(store, chatId);
    const attribution = activeAttributedChat?.chatId === chatId ? activeAttributedChat : null;
    const notebookId = knownNbId ?? attribution?.notebookId;
    if (!notebookId) {
      return;
    }
    const title = cleanPageTitle(document.title);
    if (!title) {
      return;
    }
    void applyMutation([
      {
        type: "upsert-chat",
        notebookId,
        ...(!knownNbId && attribution ? { attributedAt: attribution.armedAt } : {}),
        chat: {
          id: chatId,
          title,
          updatedAt: Date.now(),
        },
      },
    ]);
  };

  const titleEl = document.querySelector("head > title");
  if (titleEl) {
    const titleObserver = new MutationObserver(() => {
      syncCurrentChatTitle();
    });
    titleObserver.observe(titleEl, { childList: true, characterData: true, subtree: true });
  }

  const handleRoute = (href: string): void => {
    clearSettleTimers();
    previousRoute = currentRoute;
    currentRoute = parseGeminiUrl(href);
    panel.update(store, currentRoute);

    if (currentRoute.kind === "notebook") {
      const nbId = currentRoute.notebookId;
      const prevNb =
        previousRoute.kind === "notebook" && previousRoute.notebookId !== nbId
          ? {
              id: previousRoute.notebookId,
              title: store.notebooks[previousRoute.notebookId]?.title,
            }
          : undefined;
      visitState = {
        notebookId: nbId,
        ...(prevNb ? { previousNotebook: prevNb } : {}),
      };
      activeAttributedChat = null;

      settleTimers.push(window.setTimeout(syncCurrentNotebookHome, 600));
      settleTimers.push(window.setTimeout(syncCurrentNotebookHome, 1800));
      settleTimers.push(window.setTimeout(syncCurrentNotebookHome, 3800));
      return;
    }

    if (currentRoute.kind === "chat") {
      const chatId = currentRoute.chatId;
      const existingNbId = findNotebookIdByChatId(store, chatId);

      if (activeAttributedChat?.chatId !== chatId || existingNbId) {
        activeAttributedChat = null;
      }
      if (!existingNbId && pendingAttribution) {
        const directFromNotebook =
          previousRoute.kind === "notebook" &&
          previousRoute.notebookId === pendingAttribution.notebookId;
        const fresh = attributionTime() - pendingAttribution.armedAt <= NEW_CHAT_ATTRIBUTION_TTL_MS;
        const notFromSidebar = Date.now() - lastSidebarClickAt > SIDEBAR_CLICK_GUARD_MS;

        if (directFromNotebook && fresh && notFromSidebar) {
          activeAttributedChat = { chatId, ...pendingAttribution };
          debugLog("attributed new chat to notebook", activeAttributedChat);
        }
      }
      // Always consume pendingAttribution so it can never leak to a subsequent ordinary chat.
      pendingAttribution = null;

      settleTimers.push(window.setTimeout(syncCurrentChatTitle, 900));
      settleTimers.push(window.setTimeout(syncCurrentChatTitle, 3000));
      return;
    }

    pendingAttribution = null;
    activeAttributedChat = null;
  };

  window.addEventListener("message", (event: MessageEvent<unknown>) => {
    if (event.source !== window || event.origin !== window.location.origin) {
      return;
    }
    const msg = event.data as
      (Partial<BridgeMessage | NotebookSnapshotMessage> & { channel?: string }) | null;
    if (!msg || msg.channel !== BRIDGE_CHANNEL) {
      return;
    }
    if (msg.type === "route-change" && typeof msg.href === "string") {
      handleRoute(msg.href);
    } else if (
      msg.type === "notebook-snapshot" &&
      typeof msg.notebookId === "string" &&
      typeof msg.startedAt === "number" &&
      Array.isArray(msg.chats)
    ) {
      debugLog("complete notebook snapshot", {
        notebookId: msg.notebookId,
        count: msg.chats.length,
      });
      void applyMutation([
        {
          type: "notebook-snapshot",
          notebook: { id: msg.notebookId },
          chats: msg.chats,
          replaceExisting: true,
          startedAt: msg.startedAt,
        },
      ]);
      syncCurrentNotebookHome();
    }
  });

  chrome.runtime.onMessage.addListener((message: unknown) => {
    if (
      typeof message === "object" &&
      message !== null &&
      "type" in message &&
      (message as { type: unknown }).type === "toggle-panel"
    ) {
      panel.toggle(true);
    }
  });

  window.addEventListener("keydown", (event: KeyboardEvent) => {
    if (event.altKey && !event.ctrlKey && !event.metaKey && event.key.toLowerCase() === "k") {
      event.preventDefault();
      panel.toggle(true);
    } else if (event.key === "Escape" && panel.getIsOpen()) {
      event.preventDefault();
      panel.close();
    }
  });

  syncSidebarNotebooks();
  window.setTimeout(syncSidebarNotebooks, 2000);
  handleRoute(window.location.href);
  window.postMessage({ channel: BRIDGE_CHANNEL, type: "content-ready" }, window.location.origin);
}

void bootstrap();
