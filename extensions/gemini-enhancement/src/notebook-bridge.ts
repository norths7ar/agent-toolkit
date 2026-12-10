import type { ExtractedChat } from "./types.ts";

export interface NotebookSnapshotMessage {
  type: "notebook-snapshot";
  notebookId: string;
  chats: ExtractedChat[];
  startedAt: number;
}
