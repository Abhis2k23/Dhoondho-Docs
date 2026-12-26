export type ResponseStyle = "concise" | "detailed" | "bullets" | "citations";
export type ThinkingLevel = "minimal" | "medium" | "high";
export type AppView = "chat" | "documents" | "deploy";

export interface UploadedDocument {
  id: string;
  name: string;
  mimeType: "application/pdf" | "text/plain" | "text/markdown";
  size: number;
  uploadedAt: string;
  source: "upload" | "paste";
  textPreview?: string;
}

export interface ChainStep {
  step: number;
  title: string;
  content: string;
  status: "pending" | "streaming" | "done";
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  referencedDocs?: string[];
  turnNumber?: number;
  isChain?: boolean;
  chainSteps?: ChainStep[];
  durationMs?: number;
  error?: string;
}

export interface ChatThread {
  id: string;
  title: string;
  messages: ChatMessage[];
  createdAt: string;
  updatedAt: string;
  turnCount: number;
}
