"""
Dhoondo Docs — Python, LangChain, OpenAI API & Streamlit implementation.

Run locally:
    pip install -r requirements.txt
    export OPENAI_API_KEY="your-openai-api-key"
    streamlit run app.py
"""

from __future__ import annotations

import hashlib
import os
from io import BytesIO
from pathlib import Path

import streamlit as st
from dotenv import load_dotenv
from langchain_community.vectorstores import FAISS
from langchain_core.messages import AIMessage, HumanMessage
from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate, MessagesPlaceholder
from langchain_openai import ChatOpenAI, OpenAIEmbeddings
from langchain_text_splitters import RecursiveCharacterTextSplitter
from pypdf import PdfReader

load_dotenv()

MAX_FILE_SIZE_MB = 15
MAX_FILES = 5
CHUNK_SIZE = 1000
CHUNK_OVERLAP = 150
DEFAULT_MODEL = "gpt-4o-mini"


def get_openai_api_key() -> str | None:
    """Read OPENAI_API_KEY from environment or Streamlit secrets."""
    key = os.getenv("OPENAI_API_KEY")
    if key:
        return key
    try:
        return st.secrets.get("OPENAI_API_KEY")
    except Exception:
        return None


def extract_pdf_documents(uploaded_files: list) -> tuple[list[str], list[dict]]:
    """Extract text page-by-page from uploaded PDF files."""
    texts: list[str] = []
    metadatas: list[dict] = []

    for uploaded in uploaded_files:
        safe_name = Path(uploaded.name).name
        raw_bytes = uploaded.getvalue()
        if not raw_bytes.startswith(b"%PDF-"):
            raise ValueError(f"{safe_name} is not a valid PDF file.")

        reader = PdfReader(BytesIO(raw_bytes))
        for page_idx, page in enumerate(reader.pages, start=1):
            page_text = (page.extract_text() or "").strip()
            if page_text:
                texts.append(page_text)
                metadatas.append({"source": safe_name, "page": page_idx})

    return texts, metadatas


def build_vector_store(
    texts: list[str], metadatas: list[dict], api_key: str
) -> FAISS:
    """Split extracted pages into chunks and index them in FAISS."""
    splitter = RecursiveCharacterTextSplitter(
        chunk_size=CHUNK_SIZE,
        chunk_overlap=CHUNK_OVERLAP,
    )
    docs = splitter.create_documents(texts, metadatas=metadatas)
    embeddings = OpenAIEmbeddings(api_key=api_key)
    return FAISS.from_documents(docs, embeddings)


def format_docs(docs: list) -> str:
    """Format retrieved chunks with filename and page citations."""
    parts = []
    for doc in docs:
        source = doc.metadata.get("source", "document")
        page = doc.metadata.get("page", "?")
        parts.append(f"[{source} · p.{page}]\n{doc.page_content}")
    return "\n\n---\n\n".join(parts)


def run_conversational_qa(
    question: str,
    chat_history: list,
    vector_store: FAISS,
    llm: ChatOpenAI,
    response_style: str,
) -> tuple[str, list[str]]:
    """
    Two-step LangChain prompt chain with conversation memory:
      1. Rephrase follow-up question into a standalone search query using chat history.
      2. Retrieve top relevant PDF chunks and generate a grounded answer.
    """
    # Step 1: History-aware query rewriting chain
    condense_prompt = ChatPromptTemplate.from_messages(
        [
            (
                "system",
                "Given the conversation history and the latest user question, "
                "rewrite the question into a standalone search query for document retrieval. "
                "If it is already standalone, return it unchanged.",
            ),
            MessagesPlaceholder("chat_history"),
            ("human", "{question}"),
        ]
    )
    standalone_query = (
        condense_prompt | llm | StrOutputParser()
    ).invoke({"chat_history": chat_history[-10:], "question": question})

    # Step 2: Retrieve relevant document chunks
    retriever = vector_store.as_retriever(search_kwargs={"k": 4})
    retrieved_docs = retriever.invoke(standalone_query)
    context = format_docs(retrieved_docs)
    sources = sorted(
        {
            f"{d.metadata.get('source', 'doc')} p.{d.metadata.get('page', '?')}"
            for d in retrieved_docs
        }
    )

    style_guidance = {
        "Concise": "Answer concisely in 2–4 clear sentences.",
        "Detailed": "Provide a structured, thorough answer with Markdown headings.",
        "Bullet Brief": "Present findings as concise, scannable bullet points.",
        "Strict Citations": "Quote brief verbatim excerpts and cite [filename · p.#] for every claim.",
    }.get(response_style, "Answer concisely and clearly.")

    # Step 3: Grounded Q&A answer generation chain
    qa_prompt = ChatPromptTemplate.from_messages(
        [
            (
                "system",
                "You are Dhoondo Docs, an accurate AI Document Assistant. "
                "Answer strictly from the provided document context and chat history. "
                "If the answer is not in the documents, say so clearly instead of guessing.\n\n"
                f"Style: {style_guidance}\n\n"
                "Document context:\n{context}",
            ),
            MessagesPlaceholder("chat_history"),
            ("human", "{question}"),
        ]
    )
    answer = (qa_prompt | llm | StrOutputParser()).invoke(
        {
            "context": context,
            "chat_history": chat_history[-10:],
            "question": question,
        }
    )
    return answer, sources


def run_summary_chain(vector_store: FAISS, llm: ChatOpenAI) -> str:
    """Prompt chain generating Summary, Key Facts, and Open Questions."""
    retriever = vector_store.as_retriever(search_kwargs={"k": 8})
    docs = retriever.invoke("main purpose, key facts, metrics, dates, and conclusions")
    context = format_docs(docs)

    summary_prompt = ChatPromptTemplate.from_messages(
        [
            (
                "system",
                "You are Dhoondo Docs. Produce a clean brief from the document context.\n\n"
                "Context:\n{context}",
            ),
            (
                "human",
                "Write:\n"
                "### 1. Executive Summary\nOne concise paragraph.\n\n"
                "### 2. Key Facts & Figures\n5–8 bullet points with citations.\n\n"
                "### 3. Open Questions & Follow-ups\n3–4 smart next questions.",
            ),
        ]
    )
    return (summary_prompt | llm | StrOutputParser()).invoke({"context": context})


def main() -> None:
    st.set_page_config(
        page_title="Dhoondo Docs — AI Document Assistant",
        page_icon="🔍",
        layout="wide",
    )

    if "messages" not in st.session_state:
        st.session_state.messages = []
    if "lc_history" not in st.session_state:
        st.session_state.lc_history = []
    if "vector_store" not in st.session_state:
        st.session_state.vector_store = None
    if "doc_signature" not in st.session_state:
        st.session_state.doc_signature = ""

    api_key = get_openai_api_key()

    with st.sidebar:
        st.title("Dhoondo Docs")
        st.caption("Python · LangChain · OpenAI · Streamlit")

        uploaded_files = st.file_uploader(
            "Upload PDF documents",
            type=["pdf"],
            accept_multiple_files=True,
            help=f"Up to {MAX_FILES} PDFs, {MAX_FILE_SIZE_MB} MB each.",
        )

        response_style = st.selectbox(
            "Response style",
            ["Concise", "Detailed", "Bullet Brief", "Strict Citations"],
        )

        if st.button("Reset conversation memory", use_container_width=True):
            st.session_state.messages = []
            st.session_state.lc_history = []
            st.rerun()

        if uploaded_files:
            if len(uploaded_files) > MAX_FILES:
                st.error(f"Please upload at most {MAX_FILES} PDFs at a time.")
            else:
                oversized = [
                    f.name
                    for f in uploaded_files
                    if len(f.getvalue()) > MAX_FILE_SIZE_MB * 1024 * 1024
                ]
                if oversized:
                    st.error(
                        f"File too large (max {MAX_FILE_SIZE_MB} MB): {', '.join(oversized)}"
                    )
                elif not api_key:
                    st.warning(
                        "Set OPENAI_API_KEY in your environment or Streamlit secrets to index PDFs."
                    )
                else:
                    sig_hash = hashlib.sha256()
                    for f in sorted(uploaded_files, key=lambda x: x.name):
                        sig_hash.update(f.name.encode("utf-8"))
                        sig_hash.update(f.getvalue())
                    new_sig = sig_hash.hexdigest()

                    if new_sig != st.session_state.doc_signature:
                        with st.spinner("Indexing PDFs with LangChain & FAISS..."):
                            try:
                                texts, metadatas = extract_pdf_documents(uploaded_files)
                                if not texts:
                                    st.error(
                                        "No selectable text found in the uploaded PDF(s)."
                                    )
                                else:
                                    st.session_state.vector_store = build_vector_store(
                                        texts, metadatas, api_key
                                    )
                                    st.session_state.doc_signature = new_sig
                                    st.success(
                                        f"Indexed {len(uploaded_files)} file(s) ({len(texts)} page(s))."
                                    )
                            except Exception as exc:
                                st.error(f"Indexing failed: {exc}")

        if st.session_state.vector_store and api_key:
            if st.button("Generate 3-step summary", type="primary", use_container_width=True):
                llm = ChatOpenAI(model=DEFAULT_MODEL, api_key=api_key, temperature=0.2)
                st.session_state.messages.append(
                    {"role": "user", "content": "Generate a 3-step summary brief."}
                )
                with st.spinner("Generating summary chain..."):
                    try:
                        summary = run_summary_chain(st.session_state.vector_store, llm)
                        st.session_state.messages.append(
                            {"role": "assistant", "content": summary}
                        )
                        st.session_state.lc_history.extend(
                            [
                                HumanMessage(content="Generate a 3-step summary brief."),
                                AIMessage(content=summary),
                            ]
                        )
                    except Exception as exc:
                        st.error(f"Summary failed: {exc}")

    st.header("Chat with your documents")

    if not st.session_state.messages:
        st.info("Upload one or more PDFs in the sidebar to start asking questions.")

    for msg in st.session_state.messages:
        with st.chat_message(msg["role"]):
            st.markdown(msg["content"])
            if msg.get("sources"):
                st.caption("Sources: " + " · ".join(msg["sources"]))

    prompt = st.chat_input("Ask a question about your uploaded PDFs...")
    if prompt:
        if not api_key:
            st.error("Set OPENAI_API_KEY in your environment or Streamlit secrets first.")
            return
        if not st.session_state.vector_store:
            st.warning("Upload and index at least one PDF in the sidebar first.")
            return

        st.session_state.messages.append({"role": "user", "content": prompt})
        with st.chat_message("user"):
            st.markdown(prompt)

        with st.chat_message("assistant"):
            with st.spinner("Searching documents and generating answer..."):
                try:
                    llm = ChatOpenAI(model=DEFAULT_MODEL, api_key=api_key, temperature=0.2)
                    answer, sources = run_conversational_qa(
                        question=prompt,
                        chat_history=st.session_state.lc_history,
                        vector_store=st.session_state.vector_store,
                        llm=llm,
                        response_style=response_style,
                    )
                    st.markdown(answer)
                    if sources:
                        st.caption("Sources: " + " · ".join(sources))

                    st.session_state.messages.append(
                        {"role": "assistant", "content": answer, "sources": sources}
                    )
                    st.session_state.lc_history.extend(
                        [HumanMessage(content=prompt), AIMessage(content=answer)]
                    )
                except Exception as exc:
                    st.error(f"Error generating answer: {exc}")


if __name__ == "__main__":
    main()
