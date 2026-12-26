import type { ChatThread, UploadedDocument } from "../types";

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatShortTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      hour: "numeric",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return "";
  }
}

export function formatDocKind(mimeType: UploadedDocument["mimeType"]): string {
  if (mimeType === "application/pdf") return "PDF";
  if (mimeType === "text/markdown") return "MD";
  return "TXT";
}

export function safeUrlTransform(url: string): string {
  const trimmed = url.trim();
  if (
    trimmed.startsWith("https://") ||
    trimmed.startsWith("http://") ||
    trimmed.startsWith("mailto:") ||
    trimmed.startsWith("#")
  ) {
    return trimmed;
  }
  return "";
}

export interface SseEvent {
  event: string;
  data: Record<string, unknown>;
}

export async function consumeSseStream(
  response: Response,
  onEvent: (evt: SseEvent) => void
): Promise<void> {
  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error("Streaming response body is unavailable.");
  }

  const decoder = new TextDecoder();
  let buffer = "";

  const flushBlock = (block: string) => {
    const lines = block.split("\n");
    let eventName = "message";
    const dataLines: string[] = [];

    for (const rawLine of lines) {
      const line = rawLine.replace(/\r$/, "");
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trim());
      }
    }

    if (dataLines.length === 0) return;
    const rawData = dataLines.join("\n");
    try {
      const parsed = JSON.parse(rawData) as Record<string, unknown>;
      onEvent({ event: eventName, data: parsed });
    } catch {
      // Ignore malformed SSE chunks
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let sepIndex = buffer.indexOf("\n\n");
    while (sepIndex !== -1) {
      const block = buffer.slice(0, sepIndex);
      buffer = buffer.slice(sepIndex + 2);
      if (block.trim()) flushBlock(block);
      sepIndex = buffer.indexOf("\n\n");
    }
  }

  if (buffer.trim()) flushBlock(buffer);
}

export function exportThreadToMarkdown(thread: ChatThread): string {
  const header = [
    `# ${thread.title}`,
    "",
    `Exported from Dhoondo Docs · ${new Date().toLocaleString()}`,
    "",
    "---",
    "",
  ];

  const body = thread.messages.flatMap((msg) => {
    const label = msg.role === "user" ? "## Question" : "## Answer";
    const metaParts: string[] = [];
    if (msg.turnNumber) metaParts.push(`Turn ${msg.turnNumber}`);
    if (msg.referencedDocs?.length) {
      metaParts.push(`Sources: ${msg.referencedDocs.join(", ")}`);
    }
    const metaLine = metaParts.length > 0 ? `*${metaParts.join(" · ")}*\n\n` : "";

    let content = msg.content;
    if (msg.isChain && msg.chainSteps?.length) {
      content = msg.chainSteps
        .map((s) => `### ${s.step}. ${s.title}\n\n${s.content}`)
        .join("\n\n");
    }

    return [label, "", `${metaLine}${content}`, "", "---", ""];
  });

  return [...header, ...body].join("\n");
}

export function triggerTextDownload(
  fileName: string,
  content: string,
  mimeType = "text/markdown;charset=utf-8"
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
