# Dhoondo Docs (Python · LangChain · OpenAI API · Streamlit)

This folder contains the **Python, LangChain, OpenAI API, and Streamlit** version matching the tech stack on your resume:

- Multi-PDF upload & page-level extraction (`pypdf`)
- Chunking & semantic retrieval (`RecursiveCharacterTextSplitter` + `FAISS` + `OpenAIEmbeddings`)
- Multi-turn conversation memory (`st.session_state` + LangChain `MessagesPlaceholder`)
- Prompt chaining (history-aware query rewrite → retrieval → grounded answer generation, plus a 3-step summary brief)

## Run locally

```bash
cd python-streamlit
python -m venv .venv
source .venv/bin/activate  # Windows: .venv\Scripts\activate
pip install -r requirements.txt
export OPENAI_API_KEY="your-openai-api-key"
streamlit run app.py
```

## Deploy to Streamlit Community Cloud

1. Push this folder (or copy it into its own GitHub repo).
2. Open [share.streamlit.io](https://share.streamlit.io) and connect your GitHub repo.
3. Set **Main file path** to `app.py` (or `python-streamlit/app.py`).
4. Under **Advanced settings → Secrets**, add:

```toml
OPENAI_API_KEY = "your-openai-api-key"
```

5. Click **Deploy** — pushes to `main` automatically redeploy the live app.
