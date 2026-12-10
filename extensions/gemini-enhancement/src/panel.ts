import { getSortedNotebooks } from "./storage.ts";
import {
  chatUrl,
  notebookUrl,
  type ChatRecord,
  type DockStoreData,
  type NotebookRecord,
  type ParsedGeminiRoute,
} from "./types.ts";

const HOST_ID = "gemini-notebook-dock-root";
const DEFAULT_VISIBLE_CHATS = 6;

const PANEL_STYLES = `
:host {
  all: initial;
  font-family: "Google Sans", "Segoe UI", system-ui, -apple-system, sans-serif;
  color-scheme: light dark;
}

*, *::before, *::after {
  box-sizing: border-box;
}

.gnd-root {
  --bg: rgba(255, 255, 255, 0.96);
  --bg-subtle: #f4f6f9;
  --bg-hover: #eef2f8;
  --bg-active: #e4edff;
  --border: rgba(15, 23, 42, 0.1);
  --border-strong: rgba(15, 23, 42, 0.16);
  --text: #18202c;
  --text-muted: #5f6b7c;
  --accent: #1a73e8;
  --accent-soft: rgba(26, 115, 232, 0.12);
  --shadow: 0 14px 36px rgba(15, 23, 42, 0.14), 0 2px 8px rgba(15, 23, 42, 0.08);
  --handle-shadow: 0 4px 14px rgba(15, 23, 42, 0.12);

  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 2147483000;
  color: var(--text);
  font-size: 13px;
  line-height: 1.4;
}

.gnd-root[data-theme="dark"] {
  --bg: rgba(27, 29, 34, 0.96);
  --bg-subtle: #24272e;
  --bg-hover: #2d313a;
  --bg-active: rgba(138, 180, 248, 0.16);
  --border: rgba(255, 255, 255, 0.1);
  --border-strong: rgba(255, 255, 255, 0.18);
  --text: #e8eaed;
  --text-muted: #9aa0a6;
  --accent: #8ab4f8;
  --accent-soft: rgba(138, 180, 248, 0.16);
  --shadow: 0 18px 44px rgba(0, 0, 0, 0.48), 0 2px 10px rgba(0, 0, 0, 0.3);
  --handle-shadow: 0 4px 16px rgba(0, 0, 0, 0.36);
}

.gnd-backdrop {
  position: fixed;
  inset: 0;
  background: transparent;
  pointer-events: none;
}

.gnd-root[data-open="true"][data-pinned="false"] .gnd-backdrop {
  pointer-events: auto;
}

.gnd-handle {
  position: fixed;
  right: 0;
  top: 40%;
  transform: translateY(-50%);
  width: 28px;
  height: 76px;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 1px solid var(--border);
  border-right: none;
  border-radius: 12px 0 0 12px;
  background: var(--bg);
  color: var(--text-muted);
  box-shadow: var(--handle-shadow);
  backdrop-filter: blur(12px);
  cursor: pointer;
  pointer-events: auto;
  transition: width 140ms ease, color 140ms ease, background 140ms ease, opacity 140ms ease;
}

.gnd-handle:hover {
  width: 34px;
  color: var(--accent);
  background: var(--bg-hover);
}

.gnd-root[data-open="true"] .gnd-handle {
  opacity: 0;
  pointer-events: none;
}

.gnd-panel {
  position: fixed;
  top: 68px;
  right: 16px;
  width: 344px;
  max-width: calc(100vw - 32px);
  max-height: min(76vh, 660px);
  display: flex;
  flex-direction: column;
  border: 1px solid var(--border);
  border-radius: 16px;
  background: var(--bg);
  box-shadow: var(--shadow);
  backdrop-filter: blur(16px);
  pointer-events: none;
  opacity: 0;
  transform: translateX(12px) scale(0.985);
  transform-origin: top right;
  transition: opacity 150ms cubic-bezier(0.2, 0, 0, 1), transform 150ms cubic-bezier(0.2, 0, 0, 1);
  overflow: hidden;
}

.gnd-root[data-open="true"] .gnd-panel {
  pointer-events: auto;
  opacity: 1;
  transform: translateX(0) scale(1);
}

.gnd-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 14px 10px;
  border-bottom: 1px solid var(--border);
  gap: 8px;
}

.gnd-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.01em;
  color: var(--text);
}

.gnd-header-actions {
  display: flex;
  align-items: center;
  gap: 4px;
}

.gnd-icon-btn {
  width: 28px;
  height: 28px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  transition: background 120ms ease, color 120ms ease;
}

.gnd-icon-btn:hover {
  background: var(--bg-hover);
  color: var(--text);
}

.gnd-icon-btn[aria-pressed="true"] {
  background: var(--accent-soft);
  color: var(--accent);
}

.gnd-search-wrap {
  padding: 8px 12px 6px;
}

.gnd-search {
  width: 100%;
  height: 32px;
  padding: 0 10px;
  border: 1px solid transparent;
  border-radius: 9px;
  background: var(--bg-subtle);
  color: var(--text);
  font: inherit;
  font-size: 12.5px;
  outline: none;
  transition: border-color 120ms ease, background 120ms ease;
}

.gnd-search::placeholder {
  color: var(--text-muted);
}

.gnd-search:focus {
  border-color: var(--accent);
  background: var(--bg);
}

.gnd-body {
  flex: 1;
  overflow-y: auto;
  padding: 6px 10px 10px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.gnd-body::-webkit-scrollbar {
  width: 6px;
}

.gnd-body::-webkit-scrollbar-thumb {
  background: var(--border-strong);
  border-radius: 999px;
}

.gnd-group {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.gnd-group + .gnd-group {
  padding-top: 8px;
  border-top: 1px solid var(--border);
}

.gnd-nb-row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 2px 2px 4px;
}

.gnd-nb-link {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 5px 8px;
  border-radius: 9px;
  color: var(--text);
  text-decoration: none;
  font-weight: 600;
  font-size: 13px;
  transition: background 120ms ease, color 120ms ease;
}

.gnd-nb-link:hover,
.gnd-nb-link.is-focused {
  background: var(--bg-hover);
}

.gnd-nb-link.is-active {
  background: var(--bg-active);
  color: var(--accent);
}

.gnd-nb-emoji {
  flex-shrink: 0;
  font-size: 14px;
  line-height: 1;
}

.gnd-nb-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.gnd-new-btn {
  flex-shrink: 0;
  height: 28px;
  padding: 0 9px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--bg);
  color: var(--text-muted);
  text-decoration: none;
  font-size: 12px;
  font-weight: 500;
  transition: border-color 120ms ease, background 120ms ease, color 120ms ease;
}

.gnd-new-btn:hover {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--accent);
}

.gnd-chat-list {
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding-left: 6px;
}

.gnd-chat-item {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px 6px 12px;
  border-radius: 8px;
  color: var(--text);
  text-decoration: none;
  font-size: 12.5px;
  transition: background 110ms ease, color 110ms ease;
}

.gnd-chat-item:hover,
.gnd-chat-item.is-focused {
  background: var(--bg-hover);
}

.gnd-chat-item.is-active {
  background: var(--bg-active);
  color: var(--accent);
  font-weight: 500;
}

.gnd-chat-item.is-active::before {
  content: "";
  position: absolute;
  left: 3px;
  top: 7px;
  bottom: 7px;
  width: 3px;
  border-radius: 999px;
  background: var(--accent);
}

.gnd-chat-title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.gnd-status-tag {
  flex-shrink: 0;
  font-size: 11px;
  color: var(--accent);
}

.gnd-empty-chats {
  padding: 5px 12px 6px;
  font-size: 12px;
  color: var(--text-muted);
}

.gnd-more-btn {
  align-self: flex-start;
  margin: 2px 0 0 8px;
  padding: 3px 8px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--text-muted);
  font: inherit;
  font-size: 11.5px;
  cursor: pointer;
}

.gnd-more-btn:hover {
  background: var(--bg-hover);
  color: var(--text);
}

.gnd-empty {
  padding: 20px 14px;
  text-align: center;
  color: var(--text-muted);
  font-size: 12.5px;
  line-height: 1.55;
}

.gnd-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 7px 14px;
  border-top: 1px solid var(--border);
  font-size: 11px;
  color: var(--text-muted);
}

.gnd-kbd {
  display: inline-block;
  padding: 1px 5px;
  border: 1px solid var(--border-strong);
  border-radius: 4px;
  background: var(--bg-subtle);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10.5px;
}

.gnd-debug-btn {
  border: none;
  background: transparent;
  color: var(--text-muted);
  font: inherit;
  font-size: 11px;
  cursor: pointer;
  padding: 2px 6px;
  border-radius: 5px;
}

.gnd-debug-btn:hover {
  background: var(--bg-hover);
  color: var(--text);
}

.gnd-debug-btn[aria-pressed="true"] {
  color: var(--accent);
  background: var(--accent-soft);
}

@media (prefers-reduced-motion: reduce) {
  .gnd-handle,
  .gnd-panel,
  .gnd-chat-item,
  .gnd-nb-link,
  .gnd-new-btn {
    transition: none;
  }
}
`;

function svgIcon(pathD: string, size = 16): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.9");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");

  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", pathD);
  svg.appendChild(path);
  return svg;
}

function detectDarkTheme(): boolean {
  try {
    const bg = window.getComputedStyle(document.body).backgroundColor;
    const match = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
    if (match?.[1] && match[2] && match[3]) {
      const r = Number(match[1]);
      const g = Number(match[2]);
      const b = Number(match[3]);
      // Relative luminance threshold
      const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      return luminance < 128;
    }
  } catch {
    // Fallback to system preference.
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

export interface PanelCallbacks {
  onTogglePin: () => void;
  onToggleDebug: () => void;
  onBeforeOpen?: () => void;
}

export class GeminiNotebookDockPanel {
  private host: HTMLDivElement;
  private root: HTMLDivElement;
  private bodyEl: HTMLDivElement;
  private searchInput: HTMLInputElement;
  private pinBtn: HTMLButtonElement;
  private debugBtn: HTMLButtonElement;

  private isOpen = false;
  private query = "";
  private navigatingUrl: string | null = null;
  private expandedNotebooks = new Set<string>();
  private focusedIndex = -1;
  private focusableLinks: HTMLAnchorElement[] = [];

  private store: DockStoreData;
  private route: ParsedGeminiRoute;
  private callbacks: PanelCallbacks;

  constructor(store: DockStoreData, route: ParsedGeminiRoute, callbacks: PanelCallbacks) {
    this.store = store;
    this.route = route;
    this.callbacks = callbacks;

    const existing = document.getElementById(HOST_ID);
    if (existing) {
      existing.remove();
    }

    this.host = document.createElement("div");
    this.host.id = HOST_ID;
    const shadow = this.host.attachShadow({ mode: "open" });

    const style = document.createElement("style");
    style.textContent = PANEL_STYLES;
    shadow.appendChild(style);

    this.root = document.createElement("div");
    this.root.className = "gnd-root";
    this.root.dataset.open = "false";
    this.root.dataset.pinned = String(store.pinned);
    this.root.dataset.theme = detectDarkTheme() ? "dark" : "light";

    const backdrop = document.createElement("div");
    backdrop.className = "gnd-backdrop";
    backdrop.addEventListener("click", () => this.close());
    this.root.appendChild(backdrop);

    const handle = document.createElement("button");
    handle.type = "button";
    handle.className = "gnd-handle";
    handle.title = "Notebooks (Alt+K)";
    handle.setAttribute("aria-label", "Open Notebooks panel");
    handle.appendChild(
      svgIcon("M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20", 16),
    );
    handle.addEventListener("click", () => this.open(false));
    this.root.appendChild(handle);

    const panel = document.createElement("aside");
    panel.className = "gnd-panel";
    panel.setAttribute("aria-label", "Gemini Notebooks");

    // Header
    const header = document.createElement("div");
    header.className = "gnd-header";

    const title = document.createElement("div");
    title.className = "gnd-title";
    title.appendChild(
      svgIcon("M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20", 15),
    );
    const titleText = document.createElement("span");
    titleText.textContent = "Notebooks";
    title.appendChild(titleText);
    header.appendChild(title);

    const actions = document.createElement("div");
    actions.className = "gnd-header-actions";

    this.pinBtn = document.createElement("button");
    this.pinBtn.type = "button";
    this.pinBtn.className = "gnd-icon-btn";
    this.pinBtn.title = "Keep panel open";
    this.pinBtn.setAttribute("aria-pressed", String(store.pinned));
    this.pinBtn.appendChild(
      svgIcon(
        "M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16h14v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1h1V4H7v2h1a1 1 0 0 1 1 1z",
        14,
      ),
    );
    this.pinBtn.addEventListener("click", () => this.callbacks.onTogglePin());
    actions.appendChild(this.pinBtn);

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "gnd-icon-btn";
    closeBtn.title = "Close (Esc)";
    closeBtn.setAttribute("aria-label", "Close panel");
    closeBtn.appendChild(svgIcon("M18 6 6 18M6 6l12 12", 15));
    closeBtn.addEventListener("click", () => this.close());
    actions.appendChild(closeBtn);

    header.appendChild(actions);
    panel.appendChild(header);

    // Search
    const searchWrap = document.createElement("div");
    searchWrap.className = "gnd-search-wrap";
    this.searchInput = document.createElement("input");
    this.searchInput.type = "search";
    this.searchInput.className = "gnd-search";
    this.searchInput.placeholder = "Filter chats or notebooks…";
    this.searchInput.addEventListener("input", () => {
      this.query = this.searchInput.value.trim().toLowerCase();
      this.focusedIndex = -1;
      this.renderList();
    });
    this.searchInput.addEventListener("keydown", (event) => this.handleSearchKeydown(event));
    searchWrap.appendChild(this.searchInput);
    panel.appendChild(searchWrap);

    // Body
    this.bodyEl = document.createElement("div");
    this.bodyEl.className = "gnd-body";
    panel.appendChild(this.bodyEl);

    // Footer
    const footer = document.createElement("div");
    footer.className = "gnd-footer";

    const hint = document.createElement("span");
    const kbd = document.createElement("span");
    kbd.className = "gnd-kbd";
    kbd.textContent = "Alt+K";
    hint.appendChild(kbd);
    hint.appendChild(document.createTextNode(" toggle · Ctrl+Click new tab"));
    footer.appendChild(hint);

    const footerRight = document.createElement("div");
    footerRight.style.display = "flex";
    footerRight.style.alignItems = "center";
    footerRight.style.gap = "6px";

    const versionEl = document.createElement("span");
    versionEl.textContent = `v${chrome.runtime.getManifest().version}`;
    footerRight.appendChild(versionEl);

    this.debugBtn = document.createElement("button");
    this.debugBtn.type = "button";
    this.debugBtn.className = "gnd-debug-btn";
    this.debugBtn.textContent = "Debug";
    this.debugBtn.title = "Log captured snapshots to DevTools Console";
    this.debugBtn.setAttribute("aria-pressed", String(store.debug));
    this.debugBtn.addEventListener("click", () => this.callbacks.onToggleDebug());
    footerRight.appendChild(this.debugBtn);

    footer.appendChild(footerRight);

    panel.appendChild(footer);
    this.root.appendChild(panel);
    shadow.appendChild(this.root);

    document.documentElement.appendChild(this.host);
    this.renderList();
  }

  public update(store: DockStoreData, route: ParsedGeminiRoute): void {
    this.store = store;
    this.route = route;
    this.navigatingUrl = null;
    this.root.dataset.pinned = String(store.pinned);
    this.pinBtn.setAttribute("aria-pressed", String(store.pinned));
    this.debugBtn.setAttribute("aria-pressed", String(store.debug));
    this.syncTheme();
    this.renderList();
  }

  public toggle(focusSearch = true): void {
    if (this.isOpen) {
      this.close();
    } else {
      this.open(focusSearch);
    }
  }

  public open(focusSearch = true): void {
    this.callbacks.onBeforeOpen?.();
    this.syncTheme();
    this.isOpen = true;
    this.root.dataset.open = "true";
    this.focusedIndex = -1;
    this.renderList();
    if (focusSearch) {
      window.setTimeout(() => {
        this.searchInput.focus();
        this.searchInput.select();
      }, 20);
    }
  }

  public close(): void {
    this.isOpen = false;
    this.root.dataset.open = "false";
    this.focusedIndex = -1;
  }

  public getIsOpen(): boolean {
    return this.isOpen;
  }

  private syncTheme(): void {
    this.root.dataset.theme = detectDarkTheme() ? "dark" : "light";
  }

  private handleSearchKeydown(event: KeyboardEvent): void {
    if (event.key === "Escape") {
      event.preventDefault();
      if (this.query.length > 0) {
        this.query = "";
        this.searchInput.value = "";
        this.focusedIndex = -1;
        this.renderList();
      } else {
        this.close();
      }
      return;
    }

    if (this.focusableLinks.length === 0) {
      return;
    }

    if (event.key === "ArrowDown") {
      event.preventDefault();
      this.focusedIndex = (this.focusedIndex + 1) % this.focusableLinks.length;
      this.applyKeyboardFocus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      this.focusedIndex =
        this.focusedIndex <= 0 ? this.focusableLinks.length - 1 : this.focusedIndex - 1;
      this.applyKeyboardFocus();
    } else if (event.key === "Enter") {
      const target =
        this.focusedIndex >= 0 ? this.focusableLinks[this.focusedIndex] : this.focusableLinks[0];
      if (target) {
        event.preventDefault();
        this.navigateTo(target.href, event.ctrlKey || event.metaKey || event.shiftKey);
      }
    }
  }

  private applyKeyboardFocus(): void {
    this.focusableLinks.forEach((link, idx) => {
      const focused = idx === this.focusedIndex;
      link.classList.toggle("is-focused", focused);
      if (focused) {
        link.scrollIntoView({ block: "nearest" });
      }
    });
  }

  private navigateTo(url: string, openInNewTab: boolean): void {
    if (openInNewTab) {
      window.open(url, "_blank", "noopener,noreferrer");
      return;
    }
    this.navigatingUrl = url;
    this.renderList();
    if (!this.store.pinned) {
      window.setTimeout(() => this.close(), 120);
    }
    window.location.assign(url);
  }

  private bindLinkNavigation(link: HTMLAnchorElement, url: string): void {
    link.href = url;
    link.addEventListener("click", (event) => {
      if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) {
        return;
      }
      event.preventDefault();
      this.navigateTo(url, false);
    });
  }

  private renderList(): void {
    this.bodyEl.textContent = "";
    this.focusableLinks = [];

    const notebooks = getSortedNotebooks(this.store);
    if (notebooks.length === 0) {
      const empty = document.createElement("div");
      empty.className = "gnd-empty";
      empty.textContent =
        "No notebooks indexed yet. Open any Notebook once (or refresh) and your notebooks and past chats will appear here automatically.";
      this.bodyEl.appendChild(empty);
      return;
    }

    let renderedGroups = 0;

    for (const notebook of notebooks) {
      const matchedChats = this.filterChats(notebook);
      const nbMatchesQuery =
        this.query.length === 0 || notebook.title.toLowerCase().includes(this.query);

      if (!nbMatchesQuery && matchedChats.length === 0) {
        continue;
      }

      renderedGroups++;
      const group = document.createElement("section");
      group.className = "gnd-group";

      // Notebook header row
      const nbRow = document.createElement("div");
      nbRow.className = "gnd-nb-row";

      const nbHref = notebookUrl(notebook.id);
      const nbLink = document.createElement("a");
      nbLink.className = "gnd-nb-link";
      if (this.route.kind === "notebook" && this.route.notebookId === notebook.id) {
        nbLink.classList.add("is-active");
      }
      this.bindLinkNavigation(nbLink, nbHref);

      if (notebook.emoji) {
        const emojiEl = document.createElement("span");
        emojiEl.className = "gnd-nb-emoji";
        emojiEl.textContent = notebook.emoji;
        nbLink.appendChild(emojiEl);
      } else {
        nbLink.appendChild(
          svgIcon("M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20", 14),
        );
      }

      const nameEl = document.createElement("span");
      nameEl.className = "gnd-nb-name";
      nameEl.textContent = notebook.title;
      nbLink.appendChild(nameEl);
      nbRow.appendChild(nbLink);

      const newBtn = document.createElement("a");
      newBtn.className = "gnd-new-btn";
      newBtn.title = `New chat in ${notebook.title}`;
      this.bindLinkNavigation(newBtn, nbHref);
      newBtn.appendChild(svgIcon("M12 5v14M5 12h14", 13));
      const newLabel = document.createElement("span");
      newLabel.textContent = "New";
      newBtn.appendChild(newLabel);
      nbRow.appendChild(newBtn);

      group.appendChild(nbRow);

      // Chat list
      const chatsToRender = this.query.length > 0 ? matchedChats : notebook.chats;
      const isExpanded = this.query.length > 0 || this.expandedNotebooks.has(notebook.id);
      const visibleChats = isExpanded
        ? chatsToRender
        : chatsToRender.slice(0, DEFAULT_VISIBLE_CHATS);

      if (visibleChats.length === 0) {
        const noChats = document.createElement("div");
        noChats.className = "gnd-empty-chats";
        noChats.textContent =
          this.query.length > 0
            ? "No matching chats"
            : "Open this notebook once to load past chats";
        group.appendChild(noChats);
      } else {
        const listEl = document.createElement("div");
        listEl.className = "gnd-chat-list";

        for (const chat of visibleChats) {
          const item = this.renderChatItem(chat);
          this.focusableLinks.push(item);
          listEl.appendChild(item);
        }
        group.appendChild(listEl);

        if (this.query.length === 0 && chatsToRender.length > DEFAULT_VISIBLE_CHATS) {
          const remaining = chatsToRender.length - DEFAULT_VISIBLE_CHATS;
          const moreBtn = document.createElement("button");
          moreBtn.type = "button";
          moreBtn.className = "gnd-more-btn";
          moreBtn.textContent = isExpanded ? "Show less" : `Show ${remaining} more`;
          moreBtn.addEventListener("click", () => {
            if (isExpanded) {
              this.expandedNotebooks.delete(notebook.id);
            } else {
              this.expandedNotebooks.add(notebook.id);
            }
            this.renderList();
          });
          group.appendChild(moreBtn);
        }
      }

      this.bodyEl.appendChild(group);
    }

    if (renderedGroups === 0) {
      const empty = document.createElement("div");
      empty.className = "gnd-empty";
      empty.textContent = `No matches for "${this.searchInput.value.trim()}".`;
      this.bodyEl.appendChild(empty);
    }
  }

  private filterChats(notebook: NotebookRecord): ChatRecord[] {
    if (this.query.length === 0) {
      return notebook.chats;
    }
    return notebook.chats.filter((chat) => chat.title.toLowerCase().includes(this.query));
  }

  private renderChatItem(chat: ChatRecord): HTMLAnchorElement {
    const href = chatUrl(chat.id);
    const link = document.createElement("a");
    link.className = "gnd-chat-item";

    if (this.route.kind === "chat" && this.route.chatId === chat.id) {
      link.classList.add("is-active");
    }

    this.bindLinkNavigation(link, href);

    const titleEl = document.createElement("span");
    titleEl.className = "gnd-chat-title";
    titleEl.textContent = chat.title;
    titleEl.title = chat.title;
    link.appendChild(titleEl);

    if (this.navigatingUrl === href) {
      const statusEl = document.createElement("span");
      statusEl.className = "gnd-status-tag";
      statusEl.textContent = "Opening…";
      link.appendChild(statusEl);
    }

    return link;
  }
}
