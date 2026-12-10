import { parseGeminiUrl, type ExtractedChat } from "./types.ts";

export interface ExtractedNotebookLink {
  id: string;
  title: string;
}

export interface NotebookHomeSnapshot {
  /** True when the Notebook header (`notebook-title-container-content h1`) is rendered. */
  headerReady: boolean;
  /** True when the Notebook input composer is rendered. */
  composerReady: boolean;
  /** Sidebar title for this exact notebookId, if mounted. */
  expectedTitle?: string;
  /** Rendered Notebook title in the main header. */
  title?: string;
  emoji?: string;
  chats: ExtractedChat[];
}

const GENERIC_TITLES = new Set([
  "google gemini",
  "gemini",
  "gemini notebook",
  "conversation with gemini",
  "new chat",
  "new notebook",
  "notebooks",
  "past chats",
  "ask gemini",
]);

export function isGenericTitle(value: string): boolean {
  return GENERIC_TITLES.has(value.trim().toLowerCase());
}

export function cleanPageTitle(raw: string): string | undefined {
  const cleaned = raw
    .replace(/\s*[-–—|]\s*Google Gemini\s*$/i, "")
    .replace(/^\s*Google Gemini\s*[-–—|]\s*/i, "")
    .trim();
  if (!cleaned || isGenericTitle(cleaned)) {
    return undefined;
  }
  return cleaned;
}

/**
 * Checks whether a Notebook home DOM snapshot can be trusted as belonging to `targetNotebookId`
 * (preventing stale DOM from a previously visited Notebook during SPA transitions).
 */
export function snapshotBelongsToNotebook(
  snap: NotebookHomeSnapshot,
  previousNotebook?: { id: string; title?: string },
): boolean {
  if (!snap.headerReady) {
    return false;
  }
  if (snap.expectedTitle && snap.title && snap.title !== snap.expectedTitle) {
    return false;
  }
  if (
    previousNotebook &&
    previousNotebook.title &&
    !snap.expectedTitle &&
    snap.title === previousNotebook.title
  ) {
    return false;
  }
  return true;
}

/**
 * Extracts the current Notebook's readiness, title, optional emoji, and Past chats
 * from the verified Gemini Notebook home DOM structure.
 */
export function extractNotebookHomeSnapshot(
  doc: Document,
  notebookId: string,
): NotebookHomeSnapshot {
  let title: string | undefined;
  let emoji: string | undefined;
  let headerReady = false;

  const nbLink = doc.querySelector<HTMLAnchorElement>(`a[href*="/notebook/${notebookId}"]`);
  const sidebarLabel =
    nbLink?.querySelector(".title-text")?.textContent?.trim() ?? nbLink?.textContent?.trim();
  const expectedTitle =
    sidebarLabel && !isGenericTitle(sidebarLabel) && sidebarLabel.length <= 120
      ? sidebarLabel
      : undefined;

  // 1. Primary: Notebook home header
  const headerHeading = doc.querySelector(
    "notebook-title-container-content h1, .notebook-title-container-content h1, .title-row h1",
  );
  if (headerHeading?.textContent) {
    const text = headerHeading.textContent.trim();
    if (text && !isGenericTitle(text) && text.length <= 120) {
      title = text;
      headerReady = true;
    }
    const container = headerHeading.closest(
      "notebook-title-container-content, .notebook-title-container-content",
    );
    const prevText =
      headerHeading.previousElementSibling?.textContent?.trim() ??
      container?.querySelector("[class*='emoji'], [class*='icon']")?.textContent?.trim();
    if (prevText && prevText.length <= 4 && /\p{Extended_Pictographic}/u.test(prevText)) {
      emoji = prevText;
    }
  }

  // Composer presence is diagnostic only; it does not establish list completeness.
  const composerReady = Boolean(
    doc.querySelector(
      'rich-textarea, [contenteditable="true"][role="textbox"], textarea[aria-label], input-container',
    ),
  );

  // Visible Past chats for diagnostics, not an authoritative deletion snapshot.
  const chats: ExtractedChat[] = [];
  const seen = new Set<string>();
  const rows = doc.querySelectorAll<HTMLAnchorElement>('a.project-chat-row-content[href*="/app/"]');

  for (const row of rows) {
    if (row.classList.contains("gem-nav-list-item")) {
      continue;
    }
    const href = row.getAttribute("href") ?? row.href;
    const parsed = parseGeminiUrl(href);
    if (parsed.kind !== "chat" || seen.has(parsed.chatId)) {
      continue;
    }

    const titleNode = row.querySelector(".chat-title, h2, h3");
    const chatTitle = titleNode?.textContent?.trim();
    if (!chatTitle || isGenericTitle(chatTitle) || chatTitle.length > 200) {
      continue;
    }

    seen.add(parsed.chatId);
    chats.push({ id: parsed.chatId, title: chatTitle });
  }

  return {
    headerReady,
    composerReady,
    ...(expectedTitle ? { expectedTitle } : {}),
    ...(title ? { title } : expectedTitle ? { title: expectedTitle } : {}),
    ...(emoji ? { emoji } : {}),
    chats,
  };
}

/**
 * Extracts already-mounted sidebar Notebook links (`a[href*="/notebook/"]`).
 */
export function extractSidebarNotebooks(doc: Document): ExtractedNotebookLink[] {
  const notebooks: ExtractedNotebookLink[] = [];
  const seen = new Set<string>();
  const links = doc.querySelectorAll<HTMLAnchorElement>('a[href*="/notebook/"]');

  for (const link of links) {
    const href = link.getAttribute("href") ?? link.href;
    const parsed = parseGeminiUrl(href);
    if (parsed.kind !== "notebook" || seen.has(parsed.notebookId)) {
      continue;
    }
    const label =
      link.querySelector(".title-text")?.textContent?.trim() ?? link.textContent?.trim();
    if (!label || isGenericTitle(label) || label.length > 120) {
      continue;
    }
    seen.add(parsed.notebookId);
    notebooks.push({ id: parsed.notebookId, title: label });
  }

  return notebooks;
}
