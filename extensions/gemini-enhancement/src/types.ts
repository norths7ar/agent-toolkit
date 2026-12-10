export interface ChatRecord {
  id: string;
  title: string;
  updatedAt: number;
}

export interface NotebookRecord {
  id: string;
  title: string;
  emoji?: string;
  lastVisitedAt: number;
  /** Start time of the last accepted complete chat snapshot. */
  snapshotStartedAt?: number;
  chats: ChatRecord[];
}

export interface DockStoreData {
  version: 1;
  /** Persisted write sequence; older v4 stores without this field start at zero. */
  revision?: number;
  pinned: boolean;
  debug: boolean;
  notebooks: Record<string, NotebookRecord>;
}

export interface ExtractedChat {
  id: string;
  title: string;
  updatedAt?: number;
}

export const BRIDGE_CHANNEL = "gemini-notebook-dock-bridge";

export type BridgeMessage = {
  channel: typeof BRIDGE_CHANNEL;
  type: "route-change";
  href: string;
};

export type ParsedGeminiRoute =
  { kind: "notebook"; notebookId: string } | { kind: "chat"; chatId: string } | { kind: "other" };

const NOTEBOOK_PATH_RE =
  /^\/notebook\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;
const CHAT_PATH_RE = /^\/app\/([0-9a-f]{8,})/i;

export function parseGeminiPathname(pathname: string): ParsedGeminiRoute {
  const nbMatch = pathname.match(NOTEBOOK_PATH_RE);
  if (nbMatch?.[1]) {
    return { kind: "notebook", notebookId: nbMatch[1].toLowerCase() };
  }
  const chatMatch = pathname.match(CHAT_PATH_RE);
  if (chatMatch?.[1]) {
    return { kind: "chat", chatId: chatMatch[1].toLowerCase() };
  }
  return { kind: "other" };
}

export function parseGeminiUrl(url: string): ParsedGeminiRoute {
  try {
    const parsed = new URL(url, "https://gemini.google.com");
    return parseGeminiPathname(parsed.pathname);
  } catch {
    return { kind: "other" };
  }
}

export function notebookUrl(notebookId: string): string {
  return `https://gemini.google.com/notebook/${encodeURIComponent(notebookId)}`;
}

export function chatUrl(chatId: string): string {
  return `https://gemini.google.com/app/${encodeURIComponent(chatId)}`;
}
