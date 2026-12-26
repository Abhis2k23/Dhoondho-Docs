# Dhoondo Docs — AI Document Assistant

A full-stack conversational document Q&A assistant that lets you upload PDFs, text files, or Markdown notes and query them in natural language with multi-turn conversation memory, real-time streaming answers, and a 3-step prompt chain (**Executive Summary → Key Facts & Figures → Open Questions**).

This repository includes **two implementations**:

1. **Web App (Root)** — `TypeScript`, `React 19`, `Vite`, `Tailwind CSS`, `Express`, and `Gemini API` (`@google/genai`), packaged with a multi-stage `Dockerfile` and automated **GitHub Actions → Cloud Run CI/CD**.
2. **Python App (`python-streamlit/`)** — `Python`, `LangChain`, `OpenAI API`, `FAISS`, `pypdf`, and `Streamlit`, matching the classic RAG + Streamlit architecture.

---

## Features (Web App)

- **Multi-format document ingestion:** Drag-and-drop PDF, TXT, or Markdown uploads (up to 5 files, 15 MB each) or paste raw notes directly.
- **Inline document preview:** Inspect uploaded PDFs and text files side-by-side inside the **Documents** tab.
- **Server-side conversation memory:** Maintains context across multi-turn follow-up questions with per-session isolation and a one-click reset button.
- **Single-pass 3-step prompt chaining:** Generates *Executive Summary*, *Key Facts & Figures*, and *Open Questions* in one streamed pass for low latency.
- **Response controls:** Switch output style (*Concise*, *Detailed*, *Bullets*, *Citations*) and reasoning depth (*Fast*, *Balanced*, *Deep*).
- **Markdown export:** Download any conversation thread as a formatted `.md` file.
- **Built-in CI/CD view:** In-app **CI/CD** tab with launch checklist, live `/api/health` test, and copyable deployment files.

---

## Project Structure

```text
.
├── .github/workflows/ci-cd.yml   # Automated typecheck, build & Cloud Run deploy
├── Dockerfile                    # Multi-stage production container (Node 22 Alpine)
├── .dockerignore
├── .env.example                  # Required environment variable names
├── server.ts                     # Express backend, upload validation & SSE streaming
├── src/
│   ├── App.tsx                   # App shell, session sync & chat state
│   ├── types.ts                  # Shared TypeScript interfaces
│   ├── components/
│   │   ├── Sidebar.tsx           # Documents, settings & conversation history
│   │   ├── ChatView.tsx          # Streaming Q&A & 3-step prompt chain cards
│   │   ├── DocumentsView.tsx     # Side-by-side PDF & text preview
│   │   ├── DeployCicdView.tsx    # Deployment checklist & workflow viewer
│   │   └── PasteTextModal.tsx    # Quick text/Markdown input modal
│   ├── lib/cicdTemplates.ts
│   └── utils/format.ts
└── python-streamlit/             # Companion Python + LangChain + OpenAI + Streamlit app
    ├── app.py
    ├── requirements.txt
    └── README.md
```

---

## Run Locally (Web App)

**Prerequisites:** Node.js 22+ and a Gemini API key.

```bash
npm install
cp .env.example .env
# Add your GEMINI_API_KEY in .env
npm run dev
```

The server runs on `http://localhost:3000`.

### Production build

```bash
npm run lint     # Typecheck (tsc --noEmit)
npm run build    # Build Vite client & esbuild server bundle into dist/
npm start        # Run production server (node dist/server.js)
```

---

## Run Locally (Python / LangChain / Streamlit)

See [`python-streamlit/README.md`](python-streamlit/README.md) for full instructions:

```bash
cd python-streamlit
python -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
export OPENAI_API_KEY="your-openai-api-key"
streamlit run app.py
```

---

## Deployment & CI/CD

### Docker

```bash
docker build -t dhoondo-docs .
docker run -p 3000:3000 -e GEMINI_API_KEY="your-gemini-api-key" dhoondo-docs
```

### GitHub Actions → Google Cloud Run

Every push to `main` runs `.github/workflows/ci-cd.yml`:
1. Installs dependencies (`npm ci`), typechecks (`npm run lint`), and builds client + server (`npm run build`).
2. Authenticates to Google Cloud via Workload Identity Federation.
3. Deploys the container to Cloud Run with `GEMINI_API_KEY` injected from Secret Manager.
4. Smoke-tests `GET /api/health` after rollout.

Required GitHub Actions secrets:
- `GCP_WORKLOAD_IDENTITY_PROVIDER`
- `GCP_SERVICE_ACCOUNT`

Required Google Cloud Secret Manager secret:
- `GEMINI_API_KEY`

---

## Security Highlights

- API keys (`GEMINI_API_KEY` / `OPENAI_API_KEY`) stay strictly on the server and are never bundled into browser code.
- File uploads enforce PDF magic-byte (`%PDF-`) checks, filename sanitization, MIME validation, and per-session size/count limits.
- Server-side conversation memory (`previous_interaction_id`) is scoped to server-issued session IDs.
- Assistant Markdown and links are sanitized with safe URL filtering and rendered without raw HTML injection.

---

## Author

**Abhishek Kumar Singh**  
- GitHub: [@Abhis2k23](https://github.com/Abhis2k23)  
- LinkedIn: [abhishek-kumar-singh](https://linkedin.com/in/abhishek-kumar-singh-3437573a2)
