import type { ExtractedChat } from "./types.ts";

export interface NotebookRequest {
  notebookId: string;
  cursor: string | null;
}

export interface NotebookResponse extends NotebookRequest {
  nextCursor: string | null;
  chats: ExtractedChat[];
}

export interface NotebookRequestContext extends NotebookRequest {
  generation: number;
}

export interface CompletedNotebookSnapshot {
  notebookId: string;
  chats: ExtractedChat[];
  startedAt: number;
}

const NOTEBOOK_RESOURCE_RE =
  /^notebooks\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
const CHAT_RESOURCE_RE = /^c_([0-9a-f]{8,})$/i;

function decodeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function isCursor(value: unknown): value is string | null {
  return value === null || (typeof value === "string" && value.length > 0);
}

/** Reads only MaZiqc's observed notebook filter, never UUIDs elsewhere in a batch. */
export function parseNotebookRequest(body: string): NotebookRequest | null {
  const encoded = new URLSearchParams(body).getAll("f.req");
  if (encoded.length !== 1) {
    return null;
  }
  const batches = decodeJson(encoded[0]!);
  if (!Array.isArray(batches)) {
    return null;
  }
  const calls: unknown[][] = [];
  for (const batch of batches) {
    if (!Array.isArray(batch)) {
      return null;
    }
    for (const call of batch) {
      if (Array.isArray(call) && call[0] === "MaZiqc") {
        calls.push(call);
      }
    }
  }
  // Multiple calls share the same response RPC id and cannot be correlated safely.
  const call = calls.length === 1 ? calls[0] : undefined;
  if (!call || typeof call[1] !== "string") {
    return null;
  }
  const args = decodeJson(call[1]);
  if (
    !Array.isArray(args) ||
    !Number.isInteger(args[0]) ||
    args[0] <= 0 ||
    !isCursor(args[1]) ||
    !Array.isArray(args[2])
  ) {
    return null;
  }
  const filter: unknown[] = args[2];
  if (filter[2] !== 1 || filter[4] !== 1 || typeof filter[3] !== "string") {
    return null;
  }
  const match = filter[3].match(NOTEBOOK_RESOURCE_RE);
  return match?.[1] ? { notebookId: match[1].toLowerCase(), cursor: args[1] } : null;
}

/** Decodes one unambiguous MaZiqc response and validates every row's notebook owner. */
export function parseNotebookResponse(
  text: string,
  request: NotebookRequest,
): NotebookResponse | null {
  const payloads: unknown[] = [];
  for (const line of text.replace(/^\)\]\}'\s*/, "").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || /^\d+$/.test(trimmed)) {
      continue;
    }
    const chunk = decodeJson(trimmed);
    if (!Array.isArray(chunk)) {
      return null;
    }
    for (const frame of chunk) {
      if (Array.isArray(frame) && frame[0] === "wrb.fr" && frame[1] === "MaZiqc") {
        if (typeof frame[2] !== "string") {
          return null;
        }
        payloads.push(decodeJson(frame[2]));
      }
    }
  }
  const payload = payloads.length === 1 ? payloads[0] : undefined;
  if (
    !Array.isArray(payload) ||
    payload[0] !== null ||
    !isCursor(payload[1]) ||
    (payload[2] !== undefined && payload[2] !== null && !Array.isArray(payload[2]))
  ) {
    return null;
  }

  const chats: ExtractedChat[] = [];
  const rows: unknown[] = payload[2] ?? [];
  for (const row of rows) {
    if (
      !Array.isArray(row) ||
      typeof row[0] !== "string" ||
      typeof row[1] !== "string" ||
      !row[1].trim() ||
      row[7] !== `notebooks/${request.notebookId}`
    ) {
      return null;
    }
    const chatMatch = row[0].match(CHAT_RESOURCE_RE);
    const timestamp: unknown = row[5];
    if (
      !chatMatch?.[1] ||
      !Array.isArray(timestamp) ||
      !Number.isSafeInteger(timestamp[0]) ||
      timestamp[0] < 0 ||
      !Number.isInteger(timestamp[1]) ||
      timestamp[1] < 0 ||
      timestamp[1] >= 1_000_000_000
    ) {
      return null;
    }
    const updatedAt = timestamp[0] * 1000 + Math.floor(timestamp[1] / 1_000_000);
    if (!Number.isSafeInteger(updatedAt)) {
      return null;
    }
    chats.push({ id: chatMatch[1].toLowerCase(), title: row[1].trim(), updatedAt });
  }
  return { ...request, nextCursor: payload[1], chats };
}

interface Collection {
  generation: number;
  startedAt: number;
  expectedCursor: string | null;
  pages: Map<string | null, NotebookResponse>;
  consumedCursors: Set<string | null>;
  chats: Map<string, ExtractedChat>;
  complete: boolean;
}

/** Publishes only a complete first-page-to-terminal-page chain from the latest request. */
export class NotebookPageCollector {
  private generation = 0;
  private collections = new Map<string, Collection>();

  public begin(request: NotebookRequest, startedAt: number): NotebookRequestContext | null {
    const current = this.collections.get(request.notebookId);
    if (current && startedAt < current.startedAt) {
      return null;
    }
    if (request.cursor === null) {
      this.collections.set(request.notebookId, {
        generation: ++this.generation,
        startedAt,
        expectedCursor: null,
        pages: new Map(),
        consumedCursors: new Set(),
        chats: new Map(),
        complete: false,
      });
    }
    const collection = this.collections.get(request.notebookId);
    if (!collection || collection.complete) {
      return null;
    }
    return { ...request, generation: collection.generation };
  }

  public accept(
    context: NotebookRequestContext,
    response: NotebookResponse,
  ): CompletedNotebookSnapshot | null {
    const collection = this.collections.get(context.notebookId);
    if (
      !collection ||
      collection.complete ||
      collection.generation !== context.generation ||
      response.notebookId !== context.notebookId ||
      response.cursor !== context.cursor ||
      collection.consumedCursors.has(response.cursor)
    ) {
      return null;
    }
    // A subsequent request can start/finish before the interception callback parses
    // its predecessor. Keep it pending, but consume only explicitly linked cursors.
    collection.pages.set(response.cursor, response);
    while (collection.pages.has(collection.expectedCursor)) {
      const page = collection.pages.get(collection.expectedCursor)!;
      collection.pages.delete(collection.expectedCursor);
      collection.consumedCursors.add(collection.expectedCursor);
      for (const chat of page.chats) {
        if (!collection.chats.has(chat.id)) {
          collection.chats.set(chat.id, chat);
        }
      }
      if (page.nextCursor === null) {
        collection.complete = true;
        collection.pages.clear();
        return {
          notebookId: context.notebookId,
          chats: [...collection.chats.values()],
          startedAt: collection.startedAt,
        };
      }
      if (collection.consumedCursors.has(page.nextCursor)) {
        // A looping cursor chain cannot establish a complete snapshot.
        collection.complete = true;
        collection.pages.clear();
        return null;
      }
      collection.expectedCursor = page.nextCursor;
    }
    return null;
  }
}
