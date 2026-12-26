import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GoogleGenAI } from "@google/genai";
import dotenv from "dotenv";
import express, { type Request, type Response } from "express";
import multer from "multer";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const MODEL_NAME = "gemini-helium";
const MAX_FILE_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB per file
const MAX_FILES_PER_SESSION = 5;
const MAX_SESSION_BYTES = 40 * 1024 * 1024; // 40 MB total per session
const MAX_ACTIVE_SESSIONS = 150;
const SESSION_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
const MAX_MESSAGE_CHARS = 12_000;

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { "User-Agent": "aistudio-build" } },
});

type ResponseStyle = "concise" | "detailed" | "bullets" | "citations";
type ThinkingLevel = "minimal" | "medium" | "high";

interface StoredDocument {
  id: string;
  name: string;
  mimeType: "application/pdf" | "text/plain" | "text/markdown";
  size: number;
  base64Data: string;
  textPreview: string;
  uploadedAt: string;
  source: "upload" | "paste";
}

interface StoredTurn {
  role: "user" | "assistant";
  text: string;
}

interface ThreadMemory {
  previousInteractionId?: string;
  docFingerprint: string;
  turns: StoredTurn[];
  turnCount: number;
  updatedAt: number;
}

interface SessionState {
  id: string;
  documents: Map<string, StoredDocument>;
  threads: Map<string, ThreadMemory>;
  lastAccessedAt: number;
}

const sessions = new Map<string, SessionState>();

function pruneSessions(): void {
  const now = Date.now();
  for (const [id, session] of sessions.entries()) {
    if (now - session.lastAccessedAt > SESSION_TTL_MS) {
      sessions.delete(id);
    }
  }
  if (sessions.size > MAX_ACTIVE_SESSIONS) {
    const sorted = [...sessions.values()].sort(
      (a, b) => a.lastAccessedAt - b.lastAccessedAt
    );
    const excess = sessions.size - MAX_ACTIVE_SESSIONS;
    for (let i = 0; i < excess; i++) {
      sessions.delete(sorted[i].id);
    }
  }
}

setInterval(pruneSessions, 15 * 60 * 1000).unref();

function getOrCreateSession(rawSessionId?: string | null): SessionState {
  pruneSessions();
  if (rawSessionId && typeof rawSessionId === "string" && rawSessionId.length <= 128) {
    const existing = sessions.get(rawSessionId);
    if (existing) {
      existing.lastAccessedAt = Date.now();
      return existing;
    }
  }
  const id = randomUUID();
  const created: SessionState = {
    id,
    documents: new Map(),
    threads: new Map(),
    lastAccessedAt: Date.now(),
  };
  sessions.set(id, created);
  return created;
}

function getSessionFromHeader(req: Request): SessionState | null {
  const headerId = req.header("x-session-id");
  if (!headerId || headerId.length > 128) return null;
  const session = sessions.get(headerId);
  if (!session) return null;
  session.lastAccessedAt = Date.now();
  return session;
}

function sanitizeFileName(raw: string): string {
  const base = path.basename(raw || "document");
  const cleaned = base.replace(/[^\w.\- ()]/g, "_").trim().slice(0, 120);
  return cleaned || "document";
}

function detectDocumentMime(
  fileName: string,
  mimeType: string,
  buffer: Buffer
): "application/pdf" | "text/plain" | "text/markdown" | null {
  const ext = path.extname(fileName).toLowerCase();
  const isPdfMagic =
    buffer.length >= 5 && buffer.subarray(0, 5).toString("ascii") === "%PDF-";

  if (ext === ".pdf" || mimeType === "application/pdf") {
    return isPdfMagic ? "application/pdf" : null;
  }
  if (ext === ".md" || ext === ".markdown" || mimeType === "text/markdown") {
    return "text/markdown";
  }
  if (ext === ".txt" || mimeType === "text/plain") {
    return "text/plain";
  }
  return null;
}

function buildSystemInstruction(
  responseStyle: ResponseStyle,
  docNames: string[]
): string {
  const docsClause =
    docNames.length > 0
      ? `The user has attached the following document(s) in this session: ${docNames.join(", ")}. Ground every factual claim strictly in these documents and previous conversation turns. If an answer cannot be found in the attached documents, state that clearly instead of guessing.`
      : "No document is currently attached. Politely remind the user they can upload a PDF or paste notes in the sidebar for grounded Q&A, while still answering general questions helpfully.";

  const styleMap: Record<ResponseStyle, string> = {
    concise:
      "Style: Concise and direct. Lead with the answer in 1–3 crisp sentences, followed by only essential supporting details.",
    detailed:
      "Style: Thorough and well-structured. Use clear Markdown headings, explanations, and relevant context from the document.",
    bullets:
      "Style: Executive bullet brief. Present findings as scannable bullet points grouped under short headings, bolding key terms and figures.",
    citations:
      "Style: Strict source citations. Quote short verbatim excerpts where useful and explicitly cite the document name and page/section number for every claim.",
  };

  return [
    "You are Dhoondo Docs, an accurate, calm AI Document Assistant.",
    docsClause,
    styleMap[responseStyle] || styleMap.concise,
    "Maintain full awareness of prior turns in the conversation to answer follow-up questions seamlessly.",
  ].join("\n\n");
}

function normalizeResponseStyle(raw: unknown): ResponseStyle {
  if (
    raw === "concise" ||
    raw === "detailed" ||
    raw === "bullets" ||
    raw === "citations"
  ) {
    return raw;
  }
  return "concise";
}

function normalizeThinkingLevel(raw: unknown): ThinkingLevel {
  if (raw === "minimal" || raw === "medium" || raw === "high") {
    return raw;
  }
  return "minimal";
}

function formatApiError(err: unknown): { status: number; message: string } {
  const message =
    err instanceof Error ? err.message : "An unexpected server error occurred.";
  const lower = message.toLowerCase();

  if (!process.env.GEMINI_API_KEY) {
    return {
      status: 500,
      message:
        "GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets.",
    };
  }
  if (
    lower.includes("api_key_invalid") ||
    lower.includes("permission_denied") ||
    lower.includes("403")
  ) {
    return {
      status: 403,
      message:
        "The configured Gemini API key was rejected. Check your key in Settings > Secrets.",
    };
  }
  if (lower.includes("resource_exhausted") || lower.includes("429")) {
    return {
      status: 429,
      message:
        "Rate limit or quota reached for the Gemini API key. Wait a moment and try again.",
    };
  }
  return { status: 500, message };
}

function isExpiredInteractionError(err: unknown): boolean {
  const message = err instanceof Error ? err.message.toLowerCase() : "";
  return (
    message.includes("not found") ||
    message.includes("expired") ||
    message.includes("404") ||
    (message.includes("previous_interaction_id") && message.includes("invalid"))
  );
}

type DocumentContentBlock =
  | { type: "document"; mime_type: string; data: string }
  | { type: "text"; text: string };

function buildDocumentBlocks(docs: StoredDocument[]): DocumentContentBlock[] {
  const blocks: DocumentContentBlock[] = [];
  for (const doc of docs) {
    if (doc.mimeType === "application/pdf") {
      blocks.push({
        type: "text",
        text: `[Attached PDF document: ${doc.name}]`,
      });
      blocks.push({
        type: "document",
        mime_type: "application/pdf",
        data: doc.base64Data,
      });
    } else {
      const content = Buffer.from(doc.base64Data, "base64").toString("utf8");
      blocks.push({
        type: "text",
        text: `[Attached text document: ${doc.name}]\n\n${content}`,
      });
    }
  }
  return blocks;
}

function initSseHeaders(res: Response): void {
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();
}

function sendSse(res: Response, event: string, data: Record<string, unknown>): void {
  if (res.writableEnded) return;
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function toPublicDocument(doc: StoredDocument) {
  return {
    id: doc.id,
    name: doc.name,
    mimeType: doc.mimeType,
    size: doc.size,
    uploadedAt: doc.uploadedAt,
    source: doc.source,
    textPreview: doc.mimeType === "application/pdf" ? undefined : doc.textPreview,
  };
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE_BYTES, files: MAX_FILES_PER_SESSION },
});

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "1mb" }));

// Health check for Cloud Run & CI/CD smoke tests
app.get("/api/health", (_req, res) => {
  res.json({
    status: "ok",
    timestamp: new Date().toISOString(),
    hasApiKey: Boolean(process.env.GEMINI_API_KEY),
  });
});

// Create or validate an opaque server-side session
app.post("/api/session", (req, res) => {
  const existingId = req.header("x-session-id");
  const session = getOrCreateSession(existingId);
  res.json({
    sessionId: session.id,
    documents: [...session.documents.values()].map(toPublicDocument),
  });
});

// Upload PDF, TXT, or MD files
app.post("/api/documents", (req, res) => {
  upload.array("files", MAX_FILES_PER_SESSION)(req, res, (multerErr: unknown) => {
    if (multerErr) {
      const msg =
        multerErr instanceof multer.MulterError
          ? multerErr.code === "LIMIT_FILE_SIZE"
            ? "Each file must be 15 MB or smaller."
            : multerErr.code === "LIMIT_FILE_COUNT"
              ? `You can upload up to ${MAX_FILES_PER_SESSION} files at a time.`
              : multerErr.message
          : "File upload failed.";
      res.status(400).json({ error: msg });
      return;
    }

    const session = getOrCreateSession(req.header("x-session-id"));
    const files = (req.files as Express.Multer.File[]) || [];
    if (files.length === 0) {
      res.status(400).json({ error: "No files were uploaded." });
      return;
    }

    let currentBytes = 0;
    for (const d of session.documents.values()) {
      currentBytes += d.size;
    }

    if (session.documents.size + files.length > MAX_FILES_PER_SESSION) {
      res.status(400).json({
        error: `A maximum of ${MAX_FILES_PER_SESSION} documents can be attached at once. Remove a document first.`,
      });
      return;
    }

    const added: StoredDocument[] = [];
    for (const file of files) {
      const cleanName = sanitizeFileName(file.originalname);
      const mimeType = detectDocumentMime(cleanName, file.mimetype, file.buffer);
      if (!mimeType) {
        res.status(400).json({
          error: `"${cleanName}" is not a valid PDF, TXT, or Markdown file.`,
        });
        return;
      }
      if (currentBytes + file.size > MAX_SESSION_BYTES) {
        res.status(400).json({
          error: "Total attached document size exceeds the 40 MB session limit.",
        });
        return;
      }
      currentBytes += file.size;

      const textPreview =
        mimeType === "application/pdf"
          ? ""
          : file.buffer.toString("utf8").slice(0, 60_000);

      const doc: StoredDocument = {
        id: randomUUID(),
        name: cleanName,
        mimeType,
        size: file.size,
        base64Data: file.buffer.toString("base64"),
        textPreview,
        uploadedAt: new Date().toISOString(),
        source: "upload",
      };
      added.push(doc);
    }

    for (const doc of added) {
      session.documents.set(doc.id, doc);
    }

    res.status(201).json({
      sessionId: session.id,
      documents: added.map(toPublicDocument),
      allDocuments: [...session.documents.values()].map(toPublicDocument),
    });
  });
});

// Paste raw text or Markdown as a document
app.post("/api/documents/text", (req, res) => {
  const session = getOrCreateSession(req.header("x-session-id"));
  const { title, content } = req.body ?? {};

  if (typeof content !== "string" || content.trim().length === 0) {
    res.status(400).json({ error: "Please enter some text content." });
    return;
  }
  if (content.length > 500_000) {
    res.status(400).json({ error: "Pasted text must be under 500,000 characters." });
    return;
  }
  if (session.documents.size >= MAX_FILES_PER_SESSION) {
    res.status(400).json({
      error: `A maximum of ${MAX_FILES_PER_SESSION} documents can be attached at once. Remove a document first.`,
    });
    return;
  }

  const rawTitle =
    typeof title === "string" && title.trim() ? title.trim() : "Pasted Notes";
  const fileName = sanitizeFileName(
    rawTitle.endsWith(".md") || rawTitle.endsWith(".txt")
      ? rawTitle
      : `${rawTitle}.md`
  );
  const buffer = Buffer.from(content, "utf8");

  const doc: StoredDocument = {
    id: randomUUID(),
    name: fileName,
    mimeType: fileName.endsWith(".txt") ? "text/plain" : "text/markdown",
    size: buffer.length,
    base64Data: buffer.toString("base64"),
    textPreview: content.slice(0, 60_000),
    uploadedAt: new Date().toISOString(),
    source: "paste",
  };

  session.documents.set(doc.id, doc);
  res.status(201).json({
    sessionId: session.id,
    document: toPublicDocument(doc),
    allDocuments: [...session.documents.values()].map(toPublicDocument),
  });
});

// Delete a document belonging to the caller's session
app.delete("/api/documents/:id", (req, res) => {
  const session = getSessionFromHeader(req);
  if (!session) {
    res.status(404).json({ error: "Session not found." });
    return;
  }
  const removed = session.documents.delete(req.params.id);
  if (!removed) {
    res.status(404).json({ error: "Document not found." });
    return;
  }
  res.json({
    deletedId: req.params.id,
    allDocuments: [...session.documents.values()].map(toPublicDocument),
  });
});

// Reset server-side conversation memory for a thread
app.post("/api/memory/reset", (req, res) => {
  const session = getSessionFromHeader(req);
  const threadId = typeof req.body?.threadId === "string" ? req.body.threadId : "";
  if (session && threadId) {
    session.threads.delete(threadId);
  }
  res.json({ ok: true });
});

// Streaming multi-turn Q&A with document context & server-side conversation memory
app.post("/api/chat/stream", async (req, res) => {
  const startedAt = Date.now();
  const session = getOrCreateSession(req.header("x-session-id"));
  const { threadId, message, responseStyle, thinkingLevel, documentIds } =
    req.body ?? {};

  if (typeof threadId !== "string" || !threadId.trim() || threadId.length > 100) {
    res.status(400).json({ error: "A valid threadId is required." });
    return;
  }
  if (typeof message !== "string" || !message.trim()) {
    res.status(400).json({ error: "Message cannot be empty." });
    return;
  }
  if (message.length > MAX_MESSAGE_CHARS) {
    res.status(400).json({
      error: `Message must be under ${MAX_MESSAGE_CHARS.toLocaleString()} characters.`,
    });
    return;
  }

  const style = normalizeResponseStyle(responseStyle);
  const thinking = normalizeThinkingLevel(thinkingLevel);

  const selectedIds = Array.isArray(documentIds)
    ? new Set(documentIds.filter((id): id is string => typeof id === "string"))
    : null;

  const docs = [...session.documents.values()].filter((d) =>
    selectedIds ? selectedIds.has(d.id) : true
  );
  const docFingerprint = docs.map((d) => d.id).sort().join(",");
  const systemInstruction = buildSystemInstruction(
    style,
    docs.map((d) => d.name)
  );

  let thread = session.threads.get(threadId);
  if (!thread) {
    thread = {
      docFingerprint: "",
      turns: [],
      turnCount: 0,
      updatedAt: Date.now(),
    };
    session.threads.set(threadId, thread);
  }
  thread.updatedAt = Date.now();

  const docsChanged = thread.docFingerprint !== docFingerprint;
  const shouldAttachDocs = docs.length > 0 && (!thread.previousInteractionId || docsChanged);

  initSseHeaders(res);
  sendSse(res, "meta", {
    sessionId: session.id,
    referencedDocs: docs.map((d) => d.name),
    attachedFreshDocs: shouldAttachDocs,
  });

  const userPrompt = message.trim();

  try {
    let assistantText = "";
    let nextInteractionId = thread.previousInteractionId;

    const runStatefulAttempt = async (usePreviousId: boolean) => {
      const contentBlocks: DocumentContentBlock[] = [];
      if (shouldAttachDocs || !usePreviousId) {
        contentBlocks.push(...buildDocumentBlocks(docs));
      }
      contentBlocks.push({ type: "text", text: userPrompt });

      const requestInput =
        usePreviousId && thread!.previousInteractionId && !docsChanged
          ? userPrompt
          : docs.length > 0 && (shouldAttachDocs || !usePreviousId)
            ? contentBlocks
            : userPrompt;

      const stream = await ai.interactions.create({
        model: MODEL_NAME,
        input: requestInput as Parameters<typeof ai.interactions.create>[0]["input"],
        ...(usePreviousId && thread!.previousInteractionId && !docsChanged
          ? { previous_interaction_id: thread!.previousInteractionId }
          : {}),
        system_instruction: systemInstruction,
        generation_config: { thinking_level: thinking },
        stream: true,
      });

      for await (const event of stream) {
        if (
          event.event_type === "interaction.created" ||
          event.event_type === "interaction.completed"
        ) {
          if (event.interaction?.id) {
            nextInteractionId = event.interaction.id;
          }
        } else if (
          event.event_type === "step.delta" &&
          event.delta.type === "text" &&
          event.delta.text
        ) {
          assistantText += event.delta.text;
          sendSse(res, "delta", { text: event.delta.text });
        }
      }
    };

    try {
      // If documents changed mid-conversation, rebuild context with history + new docs
      if (docsChanged && thread.turns.length > 0) {
        const historyTranscript = thread.turns
          .slice(-8)
          .map((t) => `${t.role === "user" ? "User" : "Assistant"}: ${t.text}`)
          .join("\n\n");
        const replayBlocks: DocumentContentBlock[] = [
          ...buildDocumentBlocks(docs),
          {
            type: "text",
            text: `Earlier conversation context:\n${historyTranscript}\n\nLatest user question:\n${userPrompt}`,
          },
        ];
        const stream = await ai.interactions.create({
          model: MODEL_NAME,
          input: replayBlocks as Parameters<typeof ai.interactions.create>[0]["input"],
          system_instruction: systemInstruction,
          generation_config: { thinking_level: thinking },
          stream: true,
        });
        for await (const event of stream) {
          if (
            event.event_type === "interaction.created" ||
            event.event_type === "interaction.completed"
          ) {
            if (event.interaction?.id) nextInteractionId = event.interaction.id;
          } else if (
            event.event_type === "step.delta" &&
            event.delta.type === "text" &&
            event.delta.text
          ) {
            assistantText += event.delta.text;
            sendSse(res, "delta", { text: event.delta.text });
          }
        }
      } else {
        await runStatefulAttempt(Boolean(thread.previousInteractionId));
      }
    } catch (firstErr) {
      // Fallback to stateless replay if previous_interaction_id expired server-side
      if (thread.previousInteractionId && isExpiredInteractionError(firstErr)) {
        assistantText = "";
        const replayHistory: DocumentContentBlock[] = [
          ...buildDocumentBlocks(docs),
          {
            type: "text",
            text: [
              ...thread.turns.slice(-10).map(
                (t) => `${t.role === "user" ? "User" : "Assistant"}: ${t.text}`
              ),
              `User: ${userPrompt}`,
            ].join("\n\n"),
          },
        ];
        const stream = await ai.interactions.create({
          model: MODEL_NAME,
          input: replayHistory as Parameters<typeof ai.interactions.create>[0]["input"],
          system_instruction: systemInstruction,
          generation_config: { thinking_level: thinking },
          stream: true,
        });
        for await (const event of stream) {
          if (
            event.event_type === "interaction.created" ||
            event.event_type === "interaction.completed"
          ) {
            if (event.interaction?.id) nextInteractionId = event.interaction.id;
          } else if (
            event.event_type === "step.delta" &&
            event.delta.type === "text" &&
            event.delta.text
          ) {
            assistantText += event.delta.text;
            sendSse(res, "delta", { text: event.delta.text });
          }
        }
      } else {
        throw firstErr;
      }
    }

    thread.previousInteractionId = nextInteractionId;
    thread.docFingerprint = docFingerprint;
    thread.turnCount += 1;
    thread.turns.push({ role: "user", text: userPrompt });
    thread.turns.push({ role: "assistant", text: assistantText });
    if (thread.turns.length > 24) {
      thread.turns = thread.turns.slice(-24);
    }

    sendSse(res, "done", {
      sessionId: session.id,
      turnCount: thread.turnCount,
      referencedDocs: docs.map((d) => d.name),
      durationMs: Date.now() - startedAt,
    });
  } catch (err) {
    const formatted = formatApiError(err);
    sendSse(res, "error", { error: formatted.message });
  } finally {
    res.end();
  }
});

// Single-pass streamed prompt chain: generates Executive Summary, Key Facts, and
// Open Questions in one low-latency Gemini interaction instead of 3 sequential calls.
app.post("/api/chat/chain", async (req, res) => {
  const startedAt = Date.now();
  const session = getOrCreateSession(req.header("x-session-id"));
  const { threadId, responseStyle, thinkingLevel, documentIds } = req.body ?? {};

  if (typeof threadId !== "string" || !threadId.trim()) {
    res.status(400).json({ error: "A valid threadId is required." });
    return;
  }

  const selectedIds = Array.isArray(documentIds)
    ? new Set(documentIds.filter((id): id is string => typeof id === "string"))
    : null;
  const docs = [...session.documents.values()].filter((d) =>
    selectedIds ? selectedIds.has(d.id) : true
  );

  if (docs.length === 0) {
    res.status(400).json({
      error: "Attach at least one PDF or text document before running a prompt chain.",
    });
    return;
  }

  const style = normalizeResponseStyle(responseStyle);
  // Use requested thinking level; default is "minimal" for fast streaming summaries.
  const thinking = normalizeThinkingLevel(thinkingLevel);
  const docFingerprint = docs.map((d) => d.id).sort().join(",");
  const systemInstruction = buildSystemInstruction(
    style,
    docs.map((d) => d.name)
  );

  const stepMeta: Record<number, string> = {
    1: "Executive Summary",
    2: "Key Facts & Figures",
    3: "Open Questions & Follow-ups",
  };

  const singlePassPrompt = [
    "Produce a structured 3-step brief of the attached document(s) in a single pass.",
    "Use these exact standalone marker lines before each section (with no preamble before [[STEP_1]]):",
    "",
    "[[STEP_1]]",
    "Executive Summary: In 1 crisp paragraph (under 90 words), state the core purpose, scope, and main conclusion.",
    "",
    "[[STEP_2]]",
    "Key Facts & Figures: List the 5–8 most important facts, metrics, dates, or decisions as concise bullet points with section/page references where available.",
    "",
    "[[STEP_3]]",
    "Open Questions & Follow-ups: List 3–4 concrete gaps, risks, or follow-up questions worth exploring next.",
  ].join("\n");

  const existingThread = session.threads.get(threadId);
  const canReuseContext =
    Boolean(existingThread?.previousInteractionId) &&
    existingThread?.docFingerprint === docFingerprint;

  initSseHeaders(res);
  sendSse(res, "meta", {
    sessionId: session.id,
    referencedDocs: docs.map((d) => d.name),
    totalSteps: 3,
  });

  const stepOutputs: Record<number, string> = { 1: "", 2: "", 3: "" };
  let activeStep = 0;
  let pendingBuffer = "";
  let chainInteractionId = existingThread?.previousInteractionId;

  const ensureStepStarted = (stepNum: number) => {
    if (activeStep === stepNum) return;
    if (activeStep > 0) {
      sendSse(res, "chain_step_done", { step: activeStep });
    }
    activeStep = stepNum;
    sendSse(res, "chain_step_start", {
      step: stepNum,
      title: stepMeta[stepNum] ?? `Step ${stepNum}`,
    });
  };

  const emitToActiveStep = (text: string) => {
    if (!text) return;
    if (activeStep === 0) ensureStepStarted(1);
    stepOutputs[activeStep] = (stepOutputs[activeStep] ?? "") + text;
    sendSse(res, "chain_step_delta", { step: activeStep, text });
  };

  const processStreamBuffer = (flushAll = false) => {
    const markerRegex = /\[\[STEP_([123])\]\]/;

    while (pendingBuffer.length > 0) {
      const match = markerRegex.exec(pendingBuffer);
      if (match && match.index !== undefined) {
        const before = pendingBuffer.slice(0, match.index);
        if (activeStep > 0 && before) {
          emitToActiveStep(before);
        } else if (activeStep === 0 && before.trim()) {
          emitToActiveStep(before);
        }
        const nextStep = Number(match[1]);
        ensureStepStarted(nextStep);
        pendingBuffer = pendingBuffer
          .slice(match.index + match[0].length)
          .replace(/^\s*\n/, "");
        continue;
      }

      if (flushAll) {
        if (pendingBuffer) emitToActiveStep(pendingBuffer);
        pendingBuffer = "";
        break;
      }

      // Hold back only a trailing partial marker prefix like "[[ST" to prevent leaks
      const lastOpen = pendingBuffer.lastIndexOf("[");
      if (lastOpen !== -1 && pendingBuffer.length - lastOpen <= 10) {
        const tail = pendingBuffer.slice(lastOpen);
        if ("[[STEP_1]]".startsWith(tail) || "[[STEP_2]]".startsWith(tail) || "[[STEP_3]]".startsWith(tail)) {
          const safePrefix = pendingBuffer.slice(0, lastOpen);
          if (safePrefix) emitToActiveStep(safePrefix);
          pendingBuffer = tail;
          break;
        }
      }

      emitToActiveStep(pendingBuffer);
      pendingBuffer = "";
    }
  };

  const runChainRequest = async (reuseId: boolean) => {
    const inputPayload = reuseId
      ? singlePassPrompt
      : [...buildDocumentBlocks(docs), { type: "text", text: singlePassPrompt }];

    const stream = await ai.interactions.create({
      model: MODEL_NAME,
      input: inputPayload as Parameters<typeof ai.interactions.create>[0]["input"],
      ...(reuseId && existingThread?.previousInteractionId
        ? { previous_interaction_id: existingThread.previousInteractionId }
        : {}),
      system_instruction: systemInstruction,
      generation_config: { thinking_level: thinking },
      stream: true,
    });

    for await (const event of stream) {
      if (
        event.event_type === "interaction.created" ||
        event.event_type === "interaction.completed"
      ) {
        if (event.interaction?.id) {
          chainInteractionId = event.interaction.id;
        }
      } else if (
        event.event_type === "step.delta" &&
        event.delta.type === "text" &&
        event.delta.text
      ) {
        pendingBuffer += event.delta.text;
        processStreamBuffer(false);
      }
    }
  };

  try {
    try {
      await runChainRequest(canReuseContext);
    } catch (firstErr) {
      if (canReuseContext && isExpiredInteractionError(firstErr)) {
        pendingBuffer = "";
        activeStep = 0;
        await runChainRequest(false);
      } else {
        throw firstErr;
      }
    }

    processStreamBuffer(true);
    if (activeStep > 0) {
      sendSse(res, "chain_step_done", { step: activeStep });
    }
    // Mark any remaining untouched steps as done cleanly
    for (const s of [1, 2, 3]) {
      if (s > activeStep) {
        sendSse(res, "chain_step_done", { step: s });
      }
    }

    const combinedParts = [1, 2, 3]
      .filter((s) => stepOutputs[s]?.trim())
      .map((s) => `### ${s}. ${stepMeta[s]}\n\n${stepOutputs[s].trim()}`);

    const updatedThread = existingThread ?? {
      docFingerprint,
      turns: [],
      turnCount: 0,
      updatedAt: Date.now(),
    };
    updatedThread.previousInteractionId = chainInteractionId;
    updatedThread.docFingerprint = docFingerprint;
    updatedThread.turnCount += 1;
    updatedThread.updatedAt = Date.now();
    updatedThread.turns.push({
      role: "user",
      text: "Run 3-step prompt chain (Summary, Key Facts, Open Questions).",
    });
    updatedThread.turns.push({
      role: "assistant",
      text: combinedParts.join("\n\n"),
    });
    if (updatedThread.turns.length > 24) {
      updatedThread.turns = updatedThread.turns.slice(-24);
    }
    session.threads.set(threadId, updatedThread);

    sendSse(res, "done", {
      sessionId: session.id,
      turnCount: updatedThread.turnCount,
      referencedDocs: docs.map((d) => d.name),
      durationMs: Date.now() - startedAt,
    });
  } catch (err) {
    const formatted = formatApiError(err);
    sendSse(res, "error", { error: formatted.message });
  } finally {
    res.end();
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname);
    const indexHtmlPath = path.join(distDir, "index.html");
    app.use(express.static(distDir));
    app.get("*", (req, res) => {
      if (req.path.startsWith("/api/")) {
        res.status(404).json({ error: "API route not found." });
        return;
      }
      if (fs.existsSync(indexHtmlPath)) {
        res.sendFile(indexHtmlPath);
      } else {
        res.status(404).send("Build artifacts not found. Run npm run build first.");
      }
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Dhoondo Docs server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
