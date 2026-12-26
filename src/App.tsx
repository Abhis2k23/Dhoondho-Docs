import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, Menu } from "lucide-react";
import { ChatView } from "./components/ChatView";
import { DeployCicdView } from "./components/DeployCicdView";
import { DocumentsView } from "./components/DocumentsView";
import { PasteTextModal } from "./components/PasteTextModal";
import { Sidebar } from "./components/Sidebar";
import type {
  AppView,
  ChainStep,
  ChatMessage,
  ChatThread,
  ResponseStyle,
  ThinkingLevel,
  UploadedDocument,
} from "./types";
import {
  consumeSseStream,
  exportThreadToMarkdown,
  triggerTextDownload,
} from "./utils/format";

const THREADS_KEY = "folio_threads_v1";
const PREFS_KEY = "folio_prefs_v2";
const SESSION_KEY = "folio_session_id_v1";

function createNewThread(): ChatThread {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    title: "New conversation",
    messages: [],
    createdAt: now,
    updatedAt: now,
    turnCount: 0,
  };
}

function deriveThreadTitle(text: string): string {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!cleaned) return "New conversation";
  return cleaned.length > 42 ? `${cleaned.slice(0, 42)}…` : cleaned;
}

export default function App() {
  const [sessionId, setSessionId] = useState<string>(() => {
    try {
      return localStorage.getItem(SESSION_KEY) || "";
    } catch {
      return "";
    }
  });

  const [threads, setThreads] = useState<ChatThread[]>(() => {
    try {
      const saved = localStorage.getItem(THREADS_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as ChatThread[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map((t) => ({
            ...t,
            messages: (t.messages || []).map((m) =>
              m.chainSteps
                ? {
                    ...m,
                    chainSteps: m.chainSteps.map((s) =>
                      s.status === "streaming" || s.status === "pending"
                        ? { ...s, status: "done" as const }
                        : s
                    ),
                  }
                : m
            ),
          }));
        }
      }
    } catch {
      // Fall back to fresh thread
    }
    return [createNewThread()];
  });

  const [activeThreadId, setActiveThreadId] = useState<string>(
    () => threads[0]?.id ?? ""
  );

  const [responseStyle, setResponseStyle] = useState<ResponseStyle>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(PREFS_KEY) || "{}");
      if (
        saved.responseStyle === "concise" ||
        saved.responseStyle === "detailed" ||
        saved.responseStyle === "bullets" ||
        saved.responseStyle === "citations"
      ) {
        return saved.responseStyle;
      }
    } catch {
      // Default below
    }
    return "concise";
  });

  const [thinkingLevel, setThinkingLevel] = useState<ThinkingLevel>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(PREFS_KEY) || "{}");
      if (
        saved.thinkingLevel === "minimal" ||
        saved.thinkingLevel === "medium" ||
        saved.thinkingLevel === "high"
      ) {
        return saved.thinkingLevel;
      }
    } catch {
      // Default below
    }
    return "minimal";
  });

  const [activeView, setActiveView] = useState<AppView>("chat");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [pasteModalOpen, setPasteModalOpen] = useState(false);
  const [documents, setDocuments] = useState<UploadedDocument[]>([]);
  const [activeDocIds, setActiveDocIds] = useState<Set<string>>(new Set());
  const [selectedPreviewDocId, setSelectedPreviewDocId] = useState<string | null>(
    null
  );
  const [previewUrls, setPreviewUrls] = useState<Record<string, string>>({});
  const previewUrlsRef = useRef<Record<string, string>>({});

  const [isUploading, setIsUploading] = useState(false);
  const [isPasting, setIsPasting] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);

  const showNotice = useCallback((text: string) => {
    setNotice(text);
    setTimeout(() => {
      setNotice((curr) => (curr === text ? null : curr));
    }, 2600);
  }, []);

  // Keep preview URLs ref synced and revoke on unmount
  useEffect(() => {
    previewUrlsRef.current = previewUrls;
  }, [previewUrls]);

  useEffect(() => {
    return () => {
      Object.values(previewUrlsRef.current).forEach((url) =>
        URL.revokeObjectURL(url)
      );
    };
  }, []);

  // Initialize or restore server session
  useEffect(() => {
    let cancelled = false;
    const init = async () => {
      try {
        const res = await fetch("/api/session", {
          method: "POST",
          headers: sessionId ? { "X-Session-Id": sessionId } : {},
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          sessionId: string;
          documents: UploadedDocument[];
        };
        if (cancelled) return;
        setSessionId(data.sessionId);
        try {
          localStorage.setItem(SESSION_KEY, data.sessionId);
        } catch {
          // Ignore storage errors
        }
        setDocuments(data.documents);
        setActiveDocIds(new Set(data.documents.map((d) => d.id)));
        if (data.documents[0]) setSelectedPreviewDocId(data.documents[0].id);
      } catch {
        // Ignore transient offline init
      }
    };
    init();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persist threads & preferences in localStorage
  useEffect(() => {
    try {
      localStorage.setItem(THREADS_KEY, JSON.stringify(threads.slice(0, 30)));
    } catch {
      // Ignore quota errors
    }
  }, [threads]);

  useEffect(() => {
    try {
      localStorage.setItem(
        PREFS_KEY,
        JSON.stringify({ responseStyle, thinkingLevel })
      );
    } catch {
      // Ignore quota errors
    }
  }, [responseStyle, thinkingLevel]);

  const activeThread = useMemo(
    () => threads.find((t) => t.id === activeThreadId) ?? threads[0],
    [threads, activeThreadId]
  );

  const activeDocuments = useMemo(
    () => documents.filter((d) => activeDocIds.has(d.id)),
    [documents, activeDocIds]
  );

  const updateThread = useCallback(
    (threadId: string, updater: (thread: ChatThread) => ChatThread) => {
      setThreads((prev) =>
        prev.map((t) => (t.id === threadId ? updater(t) : t))
      );
    },
    []
  );

  const handleUploadFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    setUploadError(null);
    setIsUploading(true);
    try {
      const formData = new FormData();
      for (const file of files) {
        formData.append("files", file);
      }

      const res = await fetch("/api/documents", {
        method: "POST",
        headers: sessionId ? { "X-Session-Id": sessionId } : {},
        body: formData,
      });

      const data = (await res.json()) as {
        sessionId?: string;
        documents?: UploadedDocument[];
        allDocuments?: UploadedDocument[];
        error?: string;
      };

      if (!res.ok) {
        throw new Error(data.error || "Upload failed.");
      }

      if (data.sessionId) {
        setSessionId(data.sessionId);
        try {
          localStorage.setItem(SESSION_KEY, data.sessionId);
        } catch {
          // Ignore storage errors
        }
      }

      const added = data.documents ?? [];
      const all = data.allDocuments ?? [];
      setDocuments(all);
      setActiveDocIds((prev) => {
        const next = new Set(prev);
        for (const doc of added) next.add(doc.id);
        return next;
      });

      // Create client-side blob URLs strictly for inline PDF preview
      setPreviewUrls((prev) => {
        const next = { ...prev };
        added.forEach((doc, idx) => {
          const originalFile = files[idx];
          if (originalFile && doc.mimeType === "application/pdf") {
            next[doc.id] = URL.createObjectURL(originalFile);
          }
        });
        return next;
      });

      if (added[0]) {
        setSelectedPreviewDocId(added[0].id);
      }
      showNotice(
        `Attached ${added.length} ${added.length === 1 ? "document" : "documents"}`
      );
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setIsUploading(false);
    }
  };

  const handlePasteSubmit = async (title: string, content: string) => {
    setIsPasting(true);
    setUploadError(null);
    try {
      const res = await fetch("/api/documents/text", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(sessionId ? { "X-Session-Id": sessionId } : {}),
        },
        body: JSON.stringify({ title, content }),
      });

      const data = (await res.json()) as {
        sessionId?: string;
        document?: UploadedDocument;
        allDocuments?: UploadedDocument[];
        error?: string;
      };

      if (!res.ok) {
        throw new Error(data.error || "Failed to attach text.");
      }

      if (data.sessionId) {
        setSessionId(data.sessionId);
        try {
          localStorage.setItem(SESSION_KEY, data.sessionId);
        } catch {
          // Ignore storage errors
        }
      }

      const all = data.allDocuments ?? [];
      setDocuments(all);
      if (data.document) {
        setActiveDocIds((prev) => new Set(prev).add(data.document!.id));
        setSelectedPreviewDocId(data.document.id);
      }
      showNotice(`Attached "${data.document?.name ?? title}"`);
    } finally {
      setIsPasting(false);
    }
  };

  const handleDeleteDoc = async (docId: string) => {
    try {
      const res = await fetch(`/api/documents/${encodeURIComponent(docId)}`, {
        method: "DELETE",
        headers: sessionId ? { "X-Session-Id": sessionId } : {},
      });
      if (!res.ok) return;
      const data = (await res.json()) as { allDocuments: UploadedDocument[] };
      setDocuments(data.allDocuments);
      setActiveDocIds((prev) => {
        const next = new Set(prev);
        next.delete(docId);
        return next;
      });
      setPreviewUrls((prev) => {
        if (!prev[docId]) return prev;
        URL.revokeObjectURL(prev[docId]);
        const next = { ...prev };
        delete next[docId];
        return next;
      });
      if (selectedPreviewDocId === docId) {
        setSelectedPreviewDocId(data.allDocuments[0]?.id ?? null);
      }
    } catch {
      showNotice("Unable to remove document");
    }
  };

  const handleToggleDocActive = (docId: string) => {
    setActiveDocIds((prev) => {
      const next = new Set(prev);
      if (next.has(docId)) next.delete(docId);
      else next.add(docId);
      return next;
    });
  };

  const handleNewThread = () => {
    const fresh = createNewThread();
    setThreads((prev) => [fresh, ...prev]);
    setActiveThreadId(fresh.id);
    setActiveView("chat");
  };

  const handleDeleteThread = (threadId: string) => {
    setThreads((prev) => {
      const next = prev.filter((t) => t.id !== threadId);
      if (next.length === 0) {
        const replacement = createNewThread();
        setActiveThreadId(replacement.id);
        return [replacement];
      }
      if (activeThreadId === threadId) {
        setActiveThreadId(next[0].id);
      }
      return next;
    });
    if (sessionId) {
      fetch("/api/memory/reset", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Session-Id": sessionId,
        },
        body: JSON.stringify({ threadId }),
      }).catch(() => {});
    }
  };

  const handleResetMemory = async () => {
    if (!activeThread) return;
    if (sessionId) {
      await fetch("/api/memory/reset", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Session-Id": sessionId,
        },
        body: JSON.stringify({ threadId: activeThread.id }),
      }).catch(() => {});
    }
    updateThread(activeThread.id, (t) => ({ ...t, turnCount: 0 }));
    showNotice("Conversation memory cleared");
  };

  const handleStopStreaming = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsStreaming(false);
  };

  const handleSendMessage = async (text: string) => {
    if (!activeThread || isStreaming) return;

    const threadId = activeThread.id;
    const now = new Date().toISOString();
    const userMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: "user",
      content: text,
      createdAt: now,
    };
    const assistantMsgId = crypto.randomUUID();
    const assistantPlaceholder: ChatMessage = {
      id: assistantMsgId,
      role: "assistant",
      content: "",
      createdAt: now,
    };

    updateThread(threadId, (t) => ({
      ...t,
      title:
        t.messages.length === 0 ? deriveThreadTitle(text) : t.title,
      updatedAt: now,
      messages: [...t.messages, userMsg, assistantPlaceholder],
    }));

    setIsStreaming(true);
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const res = await fetch("/api/chat/stream", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(sessionId ? { "X-Session-Id": sessionId } : {}),
        },
        body: JSON.stringify({
          threadId,
          message: text,
          responseStyle,
          thinkingLevel,
          documentIds: [...activeDocIds],
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(errData.error || `Request failed (${res.status})`);
      }

      await consumeSseStream(res, ({ event, data }) => {
        if (event === "meta") {
          if (typeof data.sessionId === "string" && data.sessionId !== sessionId) {
            setSessionId(data.sessionId);
            try {
              localStorage.setItem(SESSION_KEY, data.sessionId);
            } catch {
              // Ignore storage errors
            }
          }
          const refs = Array.isArray(data.referencedDocs)
            ? (data.referencedDocs as string[])
            : [];
          updateThread(threadId, (t) => ({
            ...t,
            messages: t.messages.map((m) =>
              m.id === assistantMsgId ? { ...m, referencedDocs: refs } : m
            ),
          }));
        } else if (event === "delta" && typeof data.text === "string") {
          updateThread(threadId, (t) => ({
            ...t,
            messages: t.messages.map((m) =>
              m.id === assistantMsgId
                ? { ...m, content: m.content + data.text }
                : m
            ),
          }));
        } else if (event === "done") {
          const turnCount =
            typeof data.turnCount === "number" ? data.turnCount : undefined;
          const durationMs =
            typeof data.durationMs === "number" ? data.durationMs : undefined;
          updateThread(threadId, (t) => ({
            ...t,
            turnCount: turnCount ?? t.turnCount,
            messages: t.messages.map((m) =>
              m.id === assistantMsgId
                ? { ...m, turnNumber: turnCount, durationMs }
                : m
            ),
          }));
        } else if (event === "error") {
          const errMsg =
            typeof data.error === "string"
              ? data.error
              : "Something went wrong while generating the response.";
          updateThread(threadId, (t) => ({
            ...t,
            messages: t.messages.map((m) =>
              m.id === assistantMsgId ? { ...m, error: errMsg } : m
            ),
          }));
        }
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        // User stopped streaming cleanly
        return;
      }
      const errMsg =
        err instanceof Error ? err.message : "Unable to reach the server.";
      updateThread(threadId, (t) => ({
        ...t,
        messages: t.messages.map((m) =>
          m.id === assistantMsgId ? { ...m, error: errMsg } : m
        ),
      }));
    } finally {
      setIsStreaming(false);
      abortControllerRef.current = null;
    }
  };

  const handleRunPromptChain = async () => {
    if (!activeThread || isStreaming || activeDocuments.length === 0) return;

    const threadId = activeThread.id;
    const now = new Date().toISOString();
    const userMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: "user",
      content: "Run 3-step prompt chain: Executive Summary → Key Facts → Open Questions",
      createdAt: now,
    };

    const initialSteps: ChainStep[] = [
      { step: 1, title: "Executive Summary", content: "", status: "pending" },
      { step: 2, title: "Key Facts & Figures", content: "", status: "pending" },
      {
        step: 3,
        title: "Open Questions & Follow-ups",
        content: "",
        status: "pending",
      },
    ];

    const assistantMsgId = crypto.randomUUID();
    const assistantMsg: ChatMessage = {
      id: assistantMsgId,
      role: "assistant",
      content: "",
      createdAt: now,
      isChain: true,
      chainSteps: initialSteps,
    };

    updateThread(threadId, (t) => ({
      ...t,
      title:
        t.messages.length === 0
          ? `Brief: ${activeDocuments[0]?.name ?? "Documents"}`
          : t.title,
      updatedAt: now,
      messages: [...t.messages, userMsg, assistantMsg],
    }));

    setIsStreaming(true);
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const res = await fetch("/api/chat/chain", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(sessionId ? { "X-Session-Id": sessionId } : {}),
        },
        body: JSON.stringify({
          threadId,
          responseStyle,
          thinkingLevel,
          documentIds: [...activeDocIds],
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(errData.error || `Chain request failed (${res.status})`);
      }

      await consumeSseStream(res, ({ event, data }) => {
        if (event === "meta") {
          const refs = Array.isArray(data.referencedDocs)
            ? (data.referencedDocs as string[])
            : [];
          updateThread(threadId, (t) => ({
            ...t,
            messages: t.messages.map((m) =>
              m.id === assistantMsgId ? { ...m, referencedDocs: refs } : m
            ),
          }));
        } else if (event === "chain_step_start") {
          const stepNum = Number(data.step);
          updateThread(threadId, (t) => ({
            ...t,
            messages: t.messages.map((m) =>
              m.id === assistantMsgId
                ? {
                    ...m,
                    chainSteps: m.chainSteps?.map((s) =>
                      s.step === stepNum ? { ...s, status: "streaming" } : s
                    ),
                  }
                : m
            ),
          }));
        } else if (
          event === "chain_step_delta" &&
          typeof data.text === "string"
        ) {
          const stepNum = Number(data.step);
          updateThread(threadId, (t) => ({
            ...t,
            messages: t.messages.map((m) =>
              m.id === assistantMsgId
                ? {
                    ...m,
                    chainSteps: m.chainSteps?.map((s) =>
                      s.step === stepNum
                        ? { ...s, content: s.content + data.text }
                        : s
                    ),
                  }
                : m
            ),
          }));
        } else if (event === "chain_step_done") {
          const stepNum = Number(data.step);
          updateThread(threadId, (t) => ({
            ...t,
            messages: t.messages.map((m) =>
              m.id === assistantMsgId
                ? {
                    ...m,
                    chainSteps: m.chainSteps?.map((s) =>
                      s.step === stepNum ? { ...s, status: "done" } : s
                    ),
                  }
                : m
            ),
          }));
        } else if (event === "done") {
          const turnCount =
            typeof data.turnCount === "number" ? data.turnCount : undefined;
          const durationMs =
            typeof data.durationMs === "number" ? data.durationMs : undefined;
          updateThread(threadId, (t) => ({
            ...t,
            turnCount: turnCount ?? t.turnCount,
            messages: t.messages.map((m) =>
              m.id === assistantMsgId
                ? { ...m, turnNumber: turnCount, durationMs }
                : m
            ),
          }));
        } else if (event === "error") {
          const errMsg =
            typeof data.error === "string" ? data.error : "Prompt chain failed.";
          updateThread(threadId, (t) => ({
            ...t,
            messages: t.messages.map((m) =>
              m.id === assistantMsgId ? { ...m, error: errMsg, isChain: false } : m
            ),
          }));
        }
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      const errMsg =
        err instanceof Error ? err.message : "Unable to run prompt chain.";
      updateThread(threadId, (t) => ({
        ...t,
        messages: t.messages.map((m) =>
          m.id === assistantMsgId ? { ...m, error: errMsg, isChain: false } : m
        ),
      }));
    } finally {
      setIsStreaming(false);
      abortControllerRef.current = null;
    }
  };

  const handleExportChat = () => {
    if (!activeThread || activeThread.messages.length === 0) return;
    const markdown = exportThreadToMarkdown(activeThread);
    const safeName = activeThread.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    triggerTextDownload(`${safeName || "conversation"}.md`, markdown);
    showNotice("Exported conversation as Markdown");
  };

  const handlePreviewDoc = (docId: string) => {
    setSelectedPreviewDocId(docId);
    setActiveView("documents");
  };

  const navItems: { id: AppView; label: string }[] = [
    { id: "chat", label: "Chat" },
    { id: "documents", label: "Documents" },
    { id: "deploy", label: "CI/CD" },
  ];

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#F4F6FB] text-[#0F172A]">
      {/* Strict 3-zone Top Bar Contract */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-8 border-b border-slate-200/90 bg-white px-4 sm:px-6">
        <div className="flex shrink-0 items-center gap-3">
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900 lg:hidden"
            aria-label="Open sidebar"
          >
            <Menu className="h-5 w-5" />
          </button>
          <a
            href="#chat"
            onClick={(e) => {
              e.preventDefault();
              setActiveView("chat");
            }}
            className="inline-flex shrink-0 items-center gap-2 font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap"
          >
            <svg
              viewBox="0 0 24 24"
              className="h-6 w-6 shrink-0"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id="dhoondoMark" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#4F46E5" />
                  <stop offset="100%" stopColor="#0D9488" />
                </linearGradient>
              </defs>
              <rect width="24" height="24" rx="6" fill="url(#dhoondoMark)" />
              <circle
                cx="11"
                cy="11"
                r="4.25"
                fill="none"
                stroke="#ffffff"
                strokeWidth="2"
              />
              <path
                d="M14.2 14.2L17.5 17.5"
                stroke="#ffffff"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
            Dhoondo Docs
          </a>
        </div>

        <nav className="flex items-center gap-6 text-sm font-medium">
          {navItems.map((item) => {
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveView(item.id)}
                className={`shrink-0 border-b-2 py-4 transition-colors whitespace-nowrap ${
                  isActive
                    ? "border-indigo-600 text-indigo-700"
                    : "border-transparent text-slate-500 hover:text-slate-900"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="flex shrink-0 items-center">
          <button
            type="button"
            onClick={handleExportChat}
            disabled={!activeThread || activeThread.messages.length === 0}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white shadow-sm transition-colors hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 disabled:shadow-none whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            Export
          </button>
        </div>
      </header>

      {/* Main Workspace */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <Sidebar
          isOpen={sidebarOpen}
          onCloseMobile={() => setSidebarOpen(false)}
          documents={documents}
          activeDocIds={activeDocIds}
          onToggleDocActive={handleToggleDocActive}
          onUploadFiles={handleUploadFiles}
          onDeleteDoc={handleDeleteDoc}
          onPreviewDoc={handlePreviewDoc}
          onOpenPasteModal={() => setPasteModalOpen(true)}
          isUploading={isUploading}
          uploadError={uploadError}
          threads={threads}
          activeThreadId={activeThread?.id ?? ""}
          onSelectThread={(id) => {
            setActiveThreadId(id);
            setActiveView("chat");
          }}
          onNewThread={handleNewThread}
          onDeleteThread={handleDeleteThread}
          responseStyle={responseStyle}
          onChangeResponseStyle={setResponseStyle}
          thinkingLevel={thinkingLevel}
          onChangeThinkingLevel={setThinkingLevel}
          onResetMemory={handleResetMemory}
          isStreaming={isStreaming}
        />

        <main className="relative min-w-0 flex-1 overflow-hidden">
          {activeView === "chat" && (
            <ChatView
              messages={activeThread?.messages ?? []}
              activeDocuments={activeDocuments}
              totalDocuments={documents.length}
              isStreaming={isStreaming}
              onSendMessage={handleSendMessage}
              onRunPromptChain={handleRunPromptChain}
              onStopStreaming={handleStopStreaming}
              onUploadFiles={handleUploadFiles}
              onOpenPasteModal={() => setPasteModalOpen(true)}
            />
          )}

          {activeView === "documents" && (
            <DocumentsView
              documents={documents}
              selectedDocId={selectedPreviewDocId}
              onSelectDoc={setSelectedPreviewDocId}
              previewUrls={previewUrls}
              onUploadFiles={handleUploadFiles}
              onDeleteDoc={handleDeleteDoc}
              onOpenPasteModal={() => setPasteModalOpen(true)}
              onAskAboutDoc={() => setActiveView("chat")}
            />
          )}

          {activeView === "deploy" && <DeployCicdView />}

          {notice && (
            <div
              role="status"
              className="pointer-events-none absolute right-6 top-4 z-30 rounded-lg bg-gradient-to-r from-[#0F172A] to-indigo-900 px-3.5 py-2 text-xs font-medium text-white shadow-lg"
            >
              {notice}
            </div>
          )}
        </main>
      </div>

      <PasteTextModal
        isOpen={pasteModalOpen}
        onClose={() => setPasteModalOpen(false)}
        onSubmit={handlePasteSubmit}
        isSubmitting={isPasting}
      />
    </div>
  );
}
