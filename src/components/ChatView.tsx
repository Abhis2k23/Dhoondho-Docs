import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  AlertTriangle,
  ArrowUp,
  BookOpen,
  CalendarClock,
  Check,
  ClipboardPaste,
  Copy,
  GitCompareArrows,
  Layers,
  Loader2,
  Paperclip,
  Square,
  Upload,
} from "lucide-react";
import type { ChatMessage, UploadedDocument } from "../types";
import { safeUrlTransform } from "../utils/format";

interface ChatViewProps {
  messages: ChatMessage[];
  activeDocuments: UploadedDocument[];
  totalDocuments: number;
  isStreaming: boolean;
  onSendMessage: (text: string) => void;
  onRunPromptChain: () => void;
  onStopStreaming: () => void;
  onUploadFiles: (files: FileList | File[]) => Promise<void>;
  onOpenPasteModal: () => void;
}

const STARTER_PROMPTS = [
  {
    title: "Quick summary",
    prompt: "Summarize the main points and conclusion in plain language.",
    icon: BookOpen,
    iconBg: "bg-indigo-100 text-indigo-700",
    hoverBorder: "hover:border-indigo-300",
  },
  {
    title: "Metrics & dates",
    prompt: "List every key metric, date, or deadline mentioned in the document.",
    icon: CalendarClock,
    iconBg: "bg-teal-100 text-teal-700",
    hoverBorder: "hover:border-teal-300",
  },
  {
    title: "Risks & gaps",
    prompt: "What are the biggest risks, gaps, or unresolved questions?",
    icon: AlertTriangle,
    iconBg: "bg-amber-100 text-amber-700",
    hoverBorder: "hover:border-amber-300",
  },
  {
    title: "Compare sections",
    prompt: "Compare the major sections and highlight any contradictions.",
    icon: GitCompareArrows,
    iconBg: "bg-rose-100 text-rose-700",
    hoverBorder: "hover:border-rose-300",
  },
];

function chainStepHeaderClass(step: number): string {
  if (step === 1) return "bg-indigo-50/90 border-indigo-100 text-indigo-950";
  if (step === 2) return "bg-teal-50/90 border-teal-100 text-teal-950";
  return "bg-amber-50/90 border-amber-100 text-amber-950";
}

function chainStepBadgeClass(step: number): string {
  if (step === 1) return "bg-indigo-600 text-white";
  if (step === 2) return "bg-teal-600 text-white";
  return "bg-amber-600 text-white";
}

function MarkdownContent({ content }: { content: string }) {
  return (
    <div className="doc-prose">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        urlTransform={safeUrlTransform}
        components={{
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noopener noreferrer">
              {children}
            </a>
          ),
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}

export function ChatView({
  messages,
  activeDocuments,
  totalDocuments,
  isStreaming,
  onSendMessage,
  onRunPromptChain,
  onStopStreaming,
  onUploadFiles,
  onOpenPasteModal,
}: ChatViewProps) {
  const [input, setInput] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [isDraggingEmpty, setIsDraggingEmpty] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages, isStreaming]);

  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = `${Math.min(ta.scrollHeight, 168)}px`;
  }, [input]);

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isStreaming) return;
    onSendMessage(trimmed);
    setInput("");
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const handleCopy = async (msg: ChatMessage) => {
    const text =
      msg.isChain && msg.chainSteps?.length
        ? msg.chainSteps
            .map((s) => `### ${s.step}. ${s.title}\n\n${s.content}`)
            .join("\n\n")
        : msg.content;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(msg.id);
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // Clipboard may be blocked in some contexts
    }
  };

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      await onUploadFiles(e.target.files);
      e.target.value = "";
    }
  };

  const handleEmptyDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingEmpty(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      await onUploadFiles(e.dataTransfer.files);
    }
  };

  const hasMessages = messages.length > 0;

  return (
    <div className="dhoondo-canvas-bg flex h-full flex-col">
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,.txt,.md,application/pdf,text/plain,text/markdown"
        multiple
        onChange={handleFilePick}
        className="hidden"
      />

      {/* Scrollable conversation stream */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-8 sm:px-8">
        {!hasMessages ? (
          <div className="mx-auto flex min-h-full max-w-2xl flex-col justify-center">
            <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
              Find answers inside{" "}
              <span className="bg-gradient-to-r from-indigo-600 via-violet-600 to-teal-600 bg-clip-text text-transparent">
                every document
              </span>
            </h1>
            <p className="mt-3 text-[15px] leading-relaxed text-slate-600">
              Upload PDFs, text files, or Markdown notes to run grounded
              multi-turn Q&amp;A with conversation memory and 3-step prompt
              chaining.
            </p>

            {/* Upload or ready state */}
            {totalDocuments === 0 ? (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDraggingEmpty(true);
                }}
                onDragLeave={() => setIsDraggingEmpty(false)}
                onDrop={handleEmptyDrop}
                className={`mt-8 rounded-2xl border border-dashed bg-white/95 p-9 text-center shadow-sm shadow-indigo-950/5 transition-all ${
                  isDraggingEmpty
                    ? "border-teal-500 bg-teal-50/70"
                    : "border-indigo-200 hover:border-indigo-400"
                }`}
              >
                <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-teal-500 text-white shadow-sm">
                  <Upload className="h-5 w-5" />
                </div>
                <p className="text-sm font-semibold text-slate-900">
                  Drag and drop a PDF, TXT, or Markdown file here
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Up to 5 documents · 15 MB max per file
                </p>
                <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="rounded-lg bg-gradient-to-r from-indigo-600 to-indigo-700 px-5 py-2.5 text-sm font-medium text-white shadow-sm shadow-indigo-600/20 transition-all hover:from-indigo-700 hover:to-teal-600 whitespace-nowrap"
                  >
                    Choose files
                  </button>
                  <button
                    type="button"
                    onClick={onOpenPasteModal}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:border-teal-300 hover:bg-teal-50/60 hover:text-teal-900 whitespace-nowrap"
                  >
                    <ClipboardPaste className="h-4 w-4 text-teal-600" />
                    Paste notes
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-8 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-gradient-to-r from-[#0F172A] via-[#1E293B] to-[#1E3A5F] px-6 py-5 text-white shadow-md shadow-slate-900/10">
                  <div className="min-w-0">
                    <p className="font-display text-sm font-semibold text-white">
                      Ready to search {activeDocuments.length}{" "}
                      {activeDocuments.length === 1 ? "document" : "documents"}
                    </p>
                    <p className="mt-1 truncate text-xs text-slate-300">
                      {activeDocuments.map((d) => d.name).join(" · ")}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onRunPromptChain}
                    disabled={isStreaming || activeDocuments.length === 0}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 transition-colors hover:bg-amber-400 disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <Layers className="h-4 w-4" />
                    Run 3-step summary chain
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {STARTER_PROMPTS.map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.title}
                        type="button"
                        onClick={() => onSendMessage(item.prompt)}
                        disabled={isStreaming}
                        className={`flex items-start gap-3.5 rounded-xl border border-slate-200/90 bg-white p-4 text-left shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-all hover:shadow-sm disabled:opacity-50 ${item.hoverBorder}`}
                      >
                        <span
                          className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${item.iconBg}`}
                        >
                          <Icon className="h-4 w-4" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900">
                            {item.title}
                          </p>
                          <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
                            {item.prompt}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="mx-auto max-w-3xl space-y-6">
            {messages.map((msg) =>
              msg.role === "user" ? (
                <div key={msg.id} className="flex justify-end">
                  <div className="max-w-[85%] rounded-2xl rounded-tr-md bg-gradient-to-br from-indigo-600 to-indigo-700 px-4.5 py-3 text-[15px] leading-relaxed text-white shadow-sm shadow-indigo-900/15">
                    {msg.content}
                  </div>
                </div>
              ) : (
                <article key={msg.id} className="space-y-2.5">
                  {msg.isChain && msg.chainSteps && msg.chainSteps.length > 0 ? (
                    <div className="space-y-4">
                      {msg.chainSteps.map((step) => (
                        <div
                          key={step.step}
                          className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)]"
                        >
                          <div
                            className={`flex items-center justify-between gap-4 border-b px-5 py-3 ${chainStepHeaderClass(step.step)}`}
                          >
                            <div className="flex items-center gap-2.5">
                              <span
                                className={`flex h-5 w-5 items-center justify-center rounded-md text-[11px] font-bold tabular-nums ${chainStepBadgeClass(step.step)}`}
                              >
                                {step.step}
                              </span>
                              <h3 className="font-display text-sm font-semibold">
                                {step.title}
                              </h3>
                            </div>
                            <span className="inline-flex items-center gap-1.5 text-xs font-medium opacity-75 whitespace-nowrap shrink-0">
                              {step.status === "streaming" && (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              )}
                              {step.status === "pending"
                                ? "Queued"
                                : step.status === "streaming"
                                  ? "Generating"
                                  : "Completed"}
                            </span>
                          </div>
                          <div className="px-5 py-4">
                            {step.content ? (
                              <MarkdownContent content={step.content} />
                            ) : step.status === "streaming" ? (
                              <p className="text-sm text-slate-500">
                                Reading document context...
                              </p>
                            ) : null}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : msg.error ? (
                    <div className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-900">
                      <p className="font-semibold">Unable to generate response</p>
                      <p className="mt-1 text-rose-700">{msg.error}</p>
                    </div>
                  ) : msg.content ? (
                    <div className="rounded-2xl rounded-tl-md border border-slate-200/90 bg-white px-5 py-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)] sm:px-6">
                      <MarkdownContent content={msg.content} />
                    </div>
                  ) : isStreaming ? (
                    <div className="inline-flex items-center gap-2.5 rounded-2xl border border-indigo-100 bg-white px-4 py-3 text-sm text-slate-600 shadow-sm">
                      <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
                      Searching your documents...
                    </div>
                  ) : (
                    <div className="rounded-2xl border border-slate-200 bg-white px-5 py-3.5 text-sm text-slate-500">
                      Response was interrupted before completion. Ask again to continue.
                    </div>
                  )}

                  {/* Quiet unboxed metadata row */}
                  {(msg.content || (msg.chainSteps && msg.chainSteps.length > 0)) &&
                    !msg.error && (
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-1 text-xs text-slate-500 tabular-nums">
                        <span className="font-medium text-indigo-700">
                          Dhoondo Docs
                        </span>
                        {msg.turnNumber !== undefined && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>Turn {msg.turnNumber}</span>
                          </>
                        )}
                        {msg.durationMs !== undefined && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{(msg.durationMs / 1000).toFixed(1)}s</span>
                          </>
                        )}
                        {msg.isChain && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>Prompt chain (3 steps)</span>
                          </>
                        )}
                        {msg.referencedDocs && msg.referencedDocs.length > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>
                              {msg.referencedDocs.length}{" "}
                              {msg.referencedDocs.length === 1
                                ? "document"
                                : "documents"}{" "}
                              referenced
                            </span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <button
                          type="button"
                          onClick={() => handleCopy(msg)}
                          className="inline-flex items-center gap-1 font-medium text-slate-500 transition-colors hover:text-indigo-700"
                        >
                          {copiedId === msg.id ? (
                            <>
                              <Check className="h-3 w-3 text-teal-600" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              Copy
                            </>
                          )}
                        </button>
                      </div>
                    )}
                </article>
              )
            )}
          </div>
        )}
      </div>

      {/* Bottom Composer */}
      <div className="border-t border-slate-200/90 bg-white/95 px-4 py-3.5 backdrop-blur-sm sm:px-8">
        <form onSubmit={handleSubmit} className="mx-auto max-w-3xl">
          <div className="flex items-end gap-2 rounded-2xl border border-slate-300 bg-white px-3 py-2 shadow-sm shadow-slate-900/5 transition-all focus-within:border-indigo-500 focus-within:ring-3 focus-within:ring-indigo-500/15">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="mb-0.5 shrink-0 rounded-lg p-2 text-slate-500 transition-colors hover:bg-indigo-50 hover:text-indigo-700"
              aria-label="Attach document"
              title="Attach PDF, TXT, or MD"
            >
              <Paperclip className="h-4 w-4" />
            </button>

            <textarea
              ref={textareaRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={
                activeDocuments.length > 0
                  ? "Ask Dhoondo Docs anything about your files..."
                  : "Ask a question, or attach a PDF first..."
              }
              rows={1}
              className="max-h-40 flex-1 resize-none bg-transparent py-1.5 text-[15px] leading-relaxed text-slate-900 placeholder:text-slate-400 focus:outline-none"
            />

            <div className="mb-0.5 flex shrink-0 items-center gap-1.5">
              {activeDocuments.length > 0 && !isStreaming && (
                <button
                  type="button"
                  onClick={onRunPromptChain}
                  className="hidden items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 transition-colors hover:bg-amber-100 sm:inline-flex whitespace-nowrap"
                  title="Chain Summary → Key Facts → Open Questions"
                >
                  <Layers className="h-3.5 w-3.5" />
                  Run chain
                </button>
              )}

              {isStreaming ? (
                <button
                  type="button"
                  onClick={onStopStreaming}
                  className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-900 text-white transition-colors hover:bg-slate-800"
                  aria-label="Stop generating"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!input.trim()}
                  className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-indigo-700 text-white shadow-sm transition-all hover:from-indigo-500 hover:to-teal-600 disabled:cursor-not-allowed disabled:from-slate-200 disabled:to-slate-200 disabled:text-slate-400 disabled:shadow-none"
                  aria-label="Send message"
                >
                  <ArrowUp className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>

          <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500">
            <span className="truncate">
              {activeDocuments.length > 0
                ? `${activeDocuments.length} active · ${activeDocuments.map((d) => d.name).join(", ")}`
                : "No documents attached"}
            </span>
            <span className="hidden shrink-0 pl-4 sm:inline">
              Enter to send · Shift+Enter for newline
            </span>
          </div>
        </form>
      </div>
    </div>
  );
}
