import { useRef, useState } from "react";
import {
  ClipboardPaste,
  FileCode2,
  FileText,
  FileType2,
  MessageSquarePlus,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import type {
  ChatThread,
  ResponseStyle,
  ThinkingLevel,
  UploadedDocument,
} from "../types";
import { formatBytes, formatDocKind } from "../utils/format";

interface SidebarProps {
  isOpen: boolean;
  onCloseMobile: () => void;
  documents: UploadedDocument[];
  activeDocIds: Set<string>;
  onToggleDocActive: (docId: string) => void;
  onUploadFiles: (files: FileList | File[]) => Promise<void>;
  onDeleteDoc: (docId: string) => Promise<void>;
  onPreviewDoc: (docId: string) => void;
  onOpenPasteModal: () => void;
  isUploading: boolean;
  uploadError: string | null;
  threads: ChatThread[];
  activeThreadId: string;
  onSelectThread: (threadId: string) => void;
  onNewThread: () => void;
  onDeleteThread: (threadId: string) => void;
  responseStyle: ResponseStyle;
  onChangeResponseStyle: (style: ResponseStyle) => void;
  thinkingLevel: ThinkingLevel;
  onChangeThinkingLevel: (level: ThinkingLevel) => void;
  onResetMemory: () => Promise<void>;
  isStreaming: boolean;
}

const STYLE_OPTIONS: { value: ResponseStyle; label: string }[] = [
  { value: "concise", label: "Concise" },
  { value: "detailed", label: "Detailed" },
  { value: "bullets", label: "Bullets" },
  { value: "citations", label: "Citations" },
];

const DEPTH_OPTIONS: { value: ThinkingLevel; label: string }[] = [
  { value: "minimal", label: "Fast" },
  { value: "medium", label: "Balanced" },
  { value: "high", label: "Deep" },
];

function docAccentIcon(mimeType: UploadedDocument["mimeType"]) {
  if (mimeType === "application/pdf") {
    return (
      <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-rose-500/20 text-rose-300">
        <FileType2 className="h-3.5 w-3.5" />
      </span>
    );
  }
  if (mimeType === "text/markdown") {
    return (
      <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-indigo-500/25 text-indigo-300">
        <FileCode2 className="h-3.5 w-3.5" />
      </span>
    );
  }
  return (
    <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-teal-500/20 text-teal-300">
      <FileText className="h-3.5 w-3.5" />
    </span>
  );
}

export function Sidebar({
  isOpen,
  onCloseMobile,
  documents,
  activeDocIds,
  onToggleDocActive,
  onUploadFiles,
  onDeleteDoc,
  onPreviewDoc,
  onOpenPasteModal,
  isUploading,
  uploadError,
  threads,
  activeThreadId,
  onSelectThread,
  onNewThread,
  onDeleteThread,
  responseStyle,
  onChangeResponseStyle,
  thinkingLevel,
  onChangeThinkingLevel,
  onResetMemory,
  isStreaming,
}: SidebarProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      await onUploadFiles(e.target.files);
      e.target.value = "";
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      await onUploadFiles(e.dataTransfer.files);
    }
  };

  const sidebarContent = (
    <aside className="flex h-full w-[280px] flex-col border-r border-slate-800/80 bg-gradient-to-b from-[#0F172A] via-[#131C31] to-[#0F172A] text-slate-200">
      {/* Mobile drawer header */}
      <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3.5 lg:hidden">
        <span className="font-display text-base font-semibold tracking-tight text-white">
          Dhoondo Docs
        </span>
        <button
          type="button"
          onClick={onCloseMobile}
          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          aria-label="Close sidebar"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Primary New Chat button */}
      <div className="border-b border-slate-800/80 p-4">
        <button
          type="button"
          onClick={() => {
            onNewThread();
            onCloseMobile();
          }}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-indigo-600 to-indigo-500 px-4 py-2.5 text-sm font-medium text-white shadow-sm shadow-indigo-950/50 transition-all hover:from-indigo-500 hover:to-teal-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 whitespace-nowrap"
        >
          <MessageSquarePlus className="h-4 w-4" />
          New conversation
        </button>
      </div>

      {/* Scrollable sidebar sections */}
      <div className="sidebar-scroll flex-1 space-y-6 overflow-y-auto px-4 py-4">
        {/* Documents Section */}
        <section>
          <div className="mb-2.5 flex items-baseline justify-between">
            <h2 className="text-sm font-semibold text-white">Documents</h2>
            <span className="text-xs text-slate-400 tabular-nums">
              {documents.length} / 5
            </span>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.txt,.md,application/pdf,text/plain,text/markdown"
            multiple
            onChange={handleFileChange}
            className="hidden"
          />

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            className={`cursor-pointer rounded-xl border border-dashed px-3 py-4 text-center transition-colors ${
              isDragging
                ? "border-teal-400 bg-teal-500/15"
                : "border-slate-700 bg-slate-900/60 hover:border-indigo-400/70 hover:bg-indigo-950/40"
            }`}
          >
            <div className="mx-auto mb-2 flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500/20 text-indigo-300">
              <Upload className="h-4 w-4" />
            </div>
            <p className="text-xs font-medium text-slate-100">
              {isUploading ? "Uploading..." : "Drop PDF, TXT, or MD"}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-400">
              Up to 15 MB per file
            </p>
          </div>

          <button
            type="button"
            onClick={onOpenPasteModal}
            className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-medium text-teal-300 transition-colors hover:bg-teal-500/10 hover:text-teal-200 whitespace-nowrap"
          >
            <ClipboardPaste className="h-3.5 w-3.5" />
            Paste text or notes
          </button>

          {uploadError && (
            <p className="mt-2 rounded-lg border border-rose-500/40 bg-rose-500/15 px-2.5 py-2 text-xs text-rose-200">
              {uploadError}
            </p>
          )}

          {documents.length > 0 && (
            <ul className="mt-3 divide-y divide-slate-800/80 border-t border-slate-800/80">
              {documents.map((doc) => {
                const isSelected = activeDocIds.has(doc.id);
                return (
                  <li
                    key={doc.id}
                    className="group flex items-start gap-2.5 py-2.5"
                  >
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => onToggleDocActive(doc.id)}
                      className="mt-1.5 h-3.5 w-3.5 shrink-0 cursor-pointer rounded border-slate-600 bg-slate-900 accent-teal-500"
                      aria-label={`Include ${doc.name} in context`}
                    />
                    {docAccentIcon(doc.mimeType)}
                    <button
                      type="button"
                      onClick={() => {
                        onPreviewDoc(doc.id);
                        onCloseMobile();
                      }}
                      className="min-w-0 flex-1 text-left"
                    >
                      <p className="truncate text-xs font-medium text-slate-100 group-hover:text-indigo-300">
                        {doc.name}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                        {formatDocKind(doc.mimeType)} · {formatBytes(doc.size)}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteDoc(doc.id)}
                      className="rounded p-1 text-slate-500 opacity-0 transition-opacity hover:bg-rose-500/20 hover:text-rose-300 focus-visible:opacity-100 group-hover:opacity-100"
                      aria-label={`Remove ${doc.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Response Settings Section */}
        <section className="space-y-4 border-t border-slate-800/80 pt-5">
          <h2 className="text-sm font-semibold text-white">
            Response settings
          </h2>

          <div>
            <p className="mb-1.5 text-xs font-medium text-slate-400">
              Output style
            </p>
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-900/90 p-1">
              {STYLE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onChangeResponseStyle(opt.value)}
                  className={`rounded-md px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    responseStyle === opt.value
                      ? "bg-indigo-600 text-white shadow-sm"
                      : "text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="mb-1.5 text-xs font-medium text-slate-400">
              Reasoning depth
            </p>
            <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-900/90 p-1">
              {DEPTH_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onChangeThinkingLevel(opt.value)}
                  className={`rounded-md px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    thinkingLevel === opt.value
                      ? "bg-teal-600 text-white shadow-sm"
                      : "text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={onResetMemory}
            disabled={isStreaming}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900/60 px-3 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:border-amber-400/50 hover:bg-amber-500/10 hover:text-amber-200 disabled:opacity-50 whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset conversation memory
          </button>
        </section>

        {/* Conversations History Section */}
        <section className="border-t border-slate-800/80 pt-5">
          <div className="mb-2 flex items-baseline justify-between">
            <h2 className="text-sm font-semibold text-white">History</h2>
            <span className="text-xs text-slate-400 tabular-nums">
              {threads.length}
            </span>
          </div>

          <ul className="space-y-1">
            {threads.map((thread) => {
              const isActive = thread.id === activeThreadId;
              return (
                <li key={thread.id} className="group flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      onSelectThread(thread.id);
                      onCloseMobile();
                    }}
                    className={`flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                      isActive
                        ? "bg-indigo-500/20 font-semibold text-white"
                        : "text-slate-400 hover:bg-slate-800/80 hover:text-slate-100"
                    }`}
                  >
                    <FileText
                      className={`h-3.5 w-3.5 shrink-0 ${
                        isActive ? "text-indigo-300" : "text-slate-500"
                      }`}
                    />
                    <span className="truncate">{thread.title}</span>
                  </button>
                  {threads.length > 1 && (
                    <button
                      type="button"
                      onClick={() => onDeleteThread(thread.id)}
                      className="rounded p-1 text-slate-500 opacity-0 transition-opacity hover:bg-rose-500/20 hover:text-rose-300 focus-visible:opacity-100 group-hover:opacity-100"
                      aria-label={`Delete ${thread.title}`}
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </aside>
  );

  return (
    <>
      {/* Desktop persistent sidebar */}
      <div className="hidden h-full shrink-0 lg:block">{sidebarContent}</div>

      {/* Mobile slide-over drawer */}
      {isOpen && (
        <div
          className="fixed inset-0 z-40 flex lg:hidden"
          role="dialog"
          aria-modal="true"
        >
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-[2px]"
            onClick={onCloseMobile}
          />
          <div className="relative z-10 h-full shadow-2xl">{sidebarContent}</div>
        </div>
      )}
    </>
  );
}
