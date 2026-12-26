import { useEffect, useState } from "react";
import { Check, Copy, Download, RefreshCw } from "lucide-react";
import {
  DOCKERFILE_CONTENT,
  ENV_EXAMPLE_CONTENT,
  GITHUB_WORKFLOW_YAML,
} from "../lib/cicdTemplates";
import { triggerTextDownload } from "../utils/format";

const CHECKLIST_KEY = "folio_deploy_checklist_v1";

interface ChecklistItem {
  id: string;
  label: string;
  detail: string;
}

const CHECKLIST_ITEMS: ChecklistItem[] = [
  {
    id: "github",
    label: "Push repository to GitHub",
    detail:
      "Sync this project using the GitHub panel so main branch contains Dhoondo Docs, Dockerfile, and .github/workflows/ci-cd.yml.",
  },
  {
    id: "secrets",
    label: "Add deployment secrets in GitHub",
    detail:
      "In Repository Settings > Secrets and variables > Actions, add GCP_WORKLOAD_IDENTITY_PROVIDER and GCP_SERVICE_ACCOUNT.",
  },
  {
    id: "cloudrun-secret",
    label: "Store GEMINI_API_KEY in Secret Manager",
    detail:
      "Create a GEMINI_API_KEY secret in Google Cloud Secret Manager so Cloud Run injects it server-side at runtime.",
  },
  {
    id: "verify-push",
    label: "Verify automated pipeline run",
    detail:
      "Push a commit to main. GitHub Actions runs typecheck, builds client + server bundles, deploys to Cloud Run, and checks /api/health.",
  },
];

type FileTab = "workflow" | "dockerfile" | "env";

export function DeployCicdView() {
  const [activeTab, setActiveTab] = useState<FileTab>("workflow");
  const [copiedTab, setCopiedTab] = useState<FileTab | null>(null);
  const [checkedIds, setCheckedIds] = useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem(CHECKLIST_KEY);
      return saved ? (JSON.parse(saved) as Record<string, boolean>) : {};
    } catch {
      return {};
    }
  });
  const [healthResult, setHealthResult] = useState<{
    status: "idle" | "checking" | "ok" | "error";
    detail?: string;
  }>({ status: "idle" });

  useEffect(() => {
    try {
      localStorage.setItem(CHECKLIST_KEY, JSON.stringify(checkedIds));
    } catch {
      // Ignore storage errors
    }
  }, [checkedIds]);

  const files: Record<FileTab, { path: string; downloadName: string; content: string }> = {
    workflow: {
      path: ".github/workflows/ci-cd.yml",
      downloadName: "ci-cd.yml",
      content: GITHUB_WORKFLOW_YAML,
    },
    dockerfile: {
      path: "Dockerfile",
      downloadName: "Dockerfile",
      content: DOCKERFILE_CONTENT,
    },
    env: {
      path: ".env.example",
      downloadName: ".env.example",
      content: ENV_EXAMPLE_CONTENT,
    },
  };

  const currentFile = files[activeTab];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(currentFile.content);
      setCopiedTab(activeTab);
      setTimeout(() => setCopiedTab(null), 1600);
    } catch {
      // Ignore clipboard failure
    }
  };

  const checkHealth = async () => {
    setHealthResult({ status: "checking" });
    try {
      const res = await fetch("/api/health");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { status: string; timestamp: string };
      setHealthResult({
        status: "ok",
        detail: `Healthy (${data.status}) · Checked ${new Date(data.timestamp).toLocaleTimeString()}`,
      });
    } catch (err) {
      setHealthResult({
        status: "error",
        detail: err instanceof Error ? err.message : "Health check failed",
      });
    }
  };

  const completedCount = CHECKLIST_ITEMS.filter((item) => checkedIds[item.id]).length;
  const progressPct = Math.round((completedCount / CHECKLIST_ITEMS.length) * 100);

  return (
    <div className="dhoondo-canvas-bg h-full overflow-y-auto px-4 py-8 sm:px-8">
      <div className="mx-auto max-w-4xl space-y-8">
        {/* Midnight Indigo Gradient Banner */}
        <header className="rounded-2xl bg-gradient-to-br from-[#0F172A] via-[#1E293B] to-[#312E81] px-6 py-7 text-white shadow-lg shadow-slate-900/10 sm:px-8">
          <div className="flex flex-wrap items-end justify-between gap-5">
            <div className="max-w-2xl">
              <h1 className="font-display text-2xl font-bold tracking-tight text-white">
                Cloud deployment &amp; CI/CD
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-slate-300">
                Dhoondo Docs ships with a production Dockerfile and a GitHub
                Actions pipeline that typechecks, builds, deploys to Cloud Run,
                and smoke-tests the health endpoint on every push to main.
              </p>
            </div>
            <div className="flex flex-col items-start gap-1.5 sm:items-end">
              <button
                type="button"
                onClick={checkHealth}
                disabled={healthResult.status === "checking"}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-500 px-4 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-teal-400 whitespace-nowrap"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${healthResult.status === "checking" ? "animate-spin" : ""}`}
                />
                Test /api/health
              </button>
              {healthResult.detail && (
                <span
                  className={`text-xs tabular-nums ${
                    healthResult.status === "ok"
                      ? "text-teal-300"
                      : "text-rose-300"
                  }`}
                >
                  {healthResult.detail}
                </span>
              )}
            </div>
          </div>
        </header>

        {/* Deployment Checklist with emerald progress bar */}
        <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm">
          <div className="border-b border-slate-100 px-6 py-4">
            <div className="flex items-baseline justify-between">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Launch checklist
              </h2>
              <span className="text-xs font-medium text-teal-700 tabular-nums">
                {completedCount} of {CHECKLIST_ITEMS.length} complete
              </span>
            </div>
            <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-gradient-to-r from-indigo-600 to-teal-500 transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
          <ul className="divide-y divide-slate-100">
            {CHECKLIST_ITEMS.map((item) => {
              const checked = Boolean(checkedIds[item.id]);
              return (
                <li key={item.id}>
                  <label className="flex cursor-pointer items-start gap-3.5 px-6 py-4 transition-colors hover:bg-indigo-50/40">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setCheckedIds((prev) => ({
                          ...prev,
                          [item.id]: !prev[item.id],
                        }))
                      }
                      className="mt-1 h-4 w-4 shrink-0 rounded border-slate-300 accent-indigo-600"
                    />
                    <div className="min-w-0 flex-1">
                      <p
                        className={`text-sm font-medium ${
                          checked
                            ? "text-slate-400 line-through"
                            : "text-slate-900"
                        }`}
                      >
                        {item.label}
                      </p>
                      <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
                        {item.detail}
                      </p>
                    </div>
                  </label>
                </li>
              );
            })}
          </ul>
        </section>

        {/* Pipeline & Container File Inspector */}
        <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 sm:px-6">
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
              {(
                [
                  { id: "workflow", label: "GitHub Actions" },
                  { id: "dockerfile", label: "Dockerfile" },
                  { id: "env", label: ".env.example" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    activeTab === tab.id
                      ? "bg-indigo-600 text-white shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <span className="hidden font-mono text-xs text-slate-500 sm:inline">
                {currentFile.path}
              </span>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-indigo-300 hover:text-indigo-700 whitespace-nowrap"
              >
                {copiedTab === activeTab ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-teal-600" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() =>
                  triggerTextDownload(
                    currentFile.downloadName,
                    currentFile.content,
                    "text/plain;charset=utf-8"
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-indigo-300 hover:text-indigo-700 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                Download
              </button>
            </div>
          </div>

          <pre className="overflow-x-auto bg-[#0F172A] p-5 font-mono text-xs leading-relaxed text-slate-200">
            <code>{currentFile.content}</code>
          </pre>
        </section>
      </div>
    </div>
  );
}
