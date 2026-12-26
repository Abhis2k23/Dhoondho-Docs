import { useRef } from "react";
import {
  ClipboardPaste,
  ExternalLink,
  FileCode2,
  FileText,
  FileType2,
  Trash2,
  Upload,
} from "lucide-react";
import type { UploadedDocument } from "../types";
import {
  formatBytes,
  formatDocKind,
  formatShortTime,
} from "../utils/format";

interface DocumentsViewProps {
  documents: UploadedDocument[];
  selectedDocId: string | null;
  onSelectDoc: (docId: string) => void;
  previewUrls: Record<string, string>;
  onUploadFiles: (files: FileList | File[]) => Promise<void>;
  onDeleteDoc: (docId: string) => Promise<void>;
  onOpenPasteModal: () => void;
  onAskAboutDoc: () => void;
}

function renderDocSquare(mimeType: UploadedDocument["mimeType"]) {
  if (mimeType === "application/pdf") {
    return (
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-rose-100 text-rose-700">
        <FileType2 className="h-4.5 w-4.5" />
      </span>
    );
  }
  if (mimeType === "text/markdown") {
    return (
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-indigo-100 text-indigo-700">
        <FileCode2 className="h-4.5 w-4.5" />
      </span>
    );
  }
  return (
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-teal-100 text-teal-700">
      <FileText className="h-4.5 w-4.5" />
    </span>
  );
}

export function DocumentsView({
  documents,
  selectedDocId,
  onSelectDoc,
  previewUrls,
  onUploadFiles,
  onDeleteDoc,
  onOpenPasteModal,
  onAskAboutDoc,
}: DocumentsViewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const selectedDoc =
    documents.find((d) => d.id === selectedDocId) ?? documents[0] ?? null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      await onUploadFiles(e.target.files);
      e.target.value = "";
    }
  };

  return (
    <div className="dhoondo-canvas-bg flex h-full flex-col">
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,.txt,.md,application/pdf,text/plain,text/markdown"
        multiple
        onChange={handleFileChange}
        className="hidden"
      />

      {documents.length === 0 ? (
        <div className="mx-auto flex max-w-xl flex-1 flex-col justify-center px-6 py-12 text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-teal-500 text-white shadow-sm">
            <FileText className="h-5 w-5" />
          </div>
          <h1 className="font-display text-2xl font-bold text-slate-900">
            No documents uploaded yet
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            Attach a PDF, TXT, or Markdown file to inspect its contents alongside
            your conversation in Dhoondo Docs.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-indigo-600 to-indigo-700 px-5 py-2.5 text-sm font-medium text-white shadow-sm transition-all hover:from-indigo-700 hover:to-teal-600 whitespace-nowrap"
            >
              <Upload className="h-4 w-4" />
              Upload document
            </button>
            <button
              type="button"
              onClick={onOpenPasteModal}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:border-teal-300 hover:bg-teal-50/60 hover:text-teal-900 whitespace-nowrap"
            >
              <ClipboardPaste className="h-4 w-4 text-teal-600" />
              Paste notes
            </button>
          </div>
        </div>
      ) : (
        <div className="grid h-full grid-cols-1 overflow-hidden md:grid-cols-[310px_1fr]">
          {/* Document list column */}
          <div className="flex flex-col border-b border-slate-200 bg-white md:border-b-0 md:border-r">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <h2 className="text-sm font-semibold text-slate-900">
                Uploaded files
              </h2>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="text-xs font-semibold text-indigo-700 hover:text-indigo-900 hover:underline whitespace-nowrap"
              >
                Add file
              </button>
            </div>
            <ul className="flex-1 divide-y divide-slate-100 overflow-y-auto">
              {documents.map((doc) => {
                const isActive = selectedDoc?.id === doc.id;
                return (
                  <li key={doc.id}>
                    <button
                      type="button"
                      onClick={() => onSelectDoc(doc.id)}
                      className={`flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors ${
                        isActive ? "bg-indigo-50/80" : "hover:bg-slate-50"
                      }`}
                    >
                      {renderDocSquare(doc.mimeType)}
                      <div className="min-w-0 flex-1">
                        <p
                          className={`truncate text-sm ${
                            isActive
                              ? "font-semibold text-indigo-900"
                              : "font-medium text-slate-800"
                          }`}
                        >
                          {doc.name}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                          {formatDocKind(doc.mimeType)} · {formatBytes(doc.size)} ·{" "}
                          {formatShortTime(doc.uploadedAt)}
                        </p>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Preview pane */}
          {selectedDoc && (
            <div className="flex h-full flex-col overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-6 py-3.5">
                <div className="flex min-w-0 items-center gap-3">
                  {renderDocSquare(selectedDoc.mimeType)}
                  <div className="min-w-0">
                    <h3 className="truncate font-display text-base font-semibold text-slate-900">
                      {selectedDoc.name}
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                      {formatDocKind(selectedDoc.mimeType)} ·{" "}
                      {formatBytes(selectedDoc.size)} ·{" "}
                      {selectedDoc.source === "paste" ? "Pasted text" : "Uploaded"}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={onAskAboutDoc}
                    className="rounded-lg bg-gradient-to-r from-indigo-600 to-indigo-700 px-3.5 py-2 text-xs font-medium text-white shadow-sm transition-all hover:from-indigo-700 hover:to-teal-600 whitespace-nowrap"
                  >
                    Ask questions
                  </button>
                  {selectedDoc.mimeType === "application/pdf" &&
                    previewUrls[selectedDoc.id] && (
                      <a
                        href={previewUrls[selectedDoc.id]}
                        download={selectedDoc.name}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Download
                      </a>
                    )}
                  <button
                    type="button"
                    onClick={() => onDeleteDoc(selectedDoc.id)}
                    className="rounded-lg border border-slate-200 bg-white p-2 text-slate-500 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                    aria-label={`Remove ${selectedDoc.name}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-auto p-6">
                {selectedDoc.mimeType === "application/pdf" ? (
                  previewUrls[selectedDoc.id] ? (
                    <object
                      data={previewUrls[selectedDoc.id]}
                      type="application/pdf"
                      className="h-full min-h-[520px] w-full rounded-2xl border border-slate-200 bg-white shadow-sm"
                      aria-label={selectedDoc.name}
                    >
                      <div className="flex h-full min-h-[320px] flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white p-8 text-center">
                        <FileText className="mb-3 h-8 w-8 text-indigo-400" />
                        <p className="text-sm font-medium text-slate-900">
                          Inline PDF preview is unavailable in this browser view.
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          The PDF is indexed and ready for Q&amp;A in the Chat tab.
                        </p>
                        <a
                          href={previewUrls[selectedDoc.id]}
                          download={selectedDoc.name}
                          className="mt-4 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-700"
                        >
                          Download PDF
                        </a>
                      </div>
                    </object>
                  ) : (
                    <div className="flex h-full min-h-[280px] flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
                      <FileText className="mb-3 h-8 w-8 text-indigo-400" />
                      <p className="text-sm font-medium text-slate-900">
                        PDF attached in active server session
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        Re-upload the file to inspect pages inline after a browser refresh.
                      </p>
                    </div>
                  )
                ) : (
                  <pre className="mx-auto max-w-4xl whitespace-pre-wrap break-words rounded-2xl border border-slate-200 bg-white p-6 font-mono text-xs leading-relaxed text-slate-800 shadow-sm">
                    {selectedDoc.textPreview || "(Empty text document)"}
                  </pre>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
