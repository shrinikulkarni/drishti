# DocSearch — TypeScript Edition

Natural language document search CLI, built in **TypeScript** for VS Code.  
Powered by **Claude** for answers and **local embeddings** (no second API key needed).

```
  DocSearch  —  Natural Language Document Search
  ─────────────────────────────────────────────

You: What were the Q3 revenue figures from the finance report?

  ── Answer ────────────────────────────────────────────────────

  **Answer:** Based on Q3 Finance Report.xlsx, total revenue for Q3
  was $4.2M, a 12% increase over Q2. The breakdown shows...

  **Sources:**
  - Q3 Finance Report.xlsx: Contains Q3 revenue table by product line

  ── Sources ────────────────────────────────────────────────────
  Q3 Finance Report.xlsx  (Excel Spreadsheet)  ████████░░░░  0.891
  Executive Summary.pdf   (PDF)                ██████░░░░░░  0.634
```

---

## Supported File Types

| Format | Extensions |
|--------|-----------|
| PDF | `.pdf` |
| Word | `.docx`, `.doc` |
| Excel | `.xlsx`, `.xls` |
| CSV | `.csv` |
| Text / Markdown | `.txt`, `.md` |
| Images (OCR) | `.png`, `.jpg`, `.jpeg`, `.tiff`, `.bmp` |

---

## Prerequisites

- **Node.js 18+** — [nodejs.org](https://nodejs.org)
- **Anthropic API key** — [console.anthropic.com](https://console.anthropic.com)

---

## Setup

```bash
# 1. Install dependencies
npm install

# 2. Configure
cp .env.example .env
# Edit .env — set ANTHROPIC_API_KEY and DOCS_PATH

# 3. Create your documents folder and add files
mkdir my_documents
cp /path/to/your/files/* my_documents/

# 4. Run
npm run dev
```

> **First run:** The embedding model (~90MB) downloads automatically. One-time only.

---

## Running from VS Code

Open the **Run and Debug** panel (`Ctrl+Shift+D` / `⇧⌘D`) and choose:

| Launch Config | What it does |
|---|---|
| **DocSearch: Interactive Chat** | Start the chatbot (default) |
| **DocSearch: Re-index Documents** | Force re-scan all documents |
| **DocSearch: List Files** | Show indexed documents |
| **DocSearch: Single Query** | Run one query and exit |

---

## CLI Commands

```bash
npm run dev               # Interactive chat
npm run dev -- --reindex  # Force re-index
npm run dev -- --list     # List indexed files
npm run dev -- --query "your question here"  # Single query

# Build + run compiled JS
npm run build && npm start
```

### In-chat commands

| Command | Action |
|---------|--------|
| `/list` | Show indexed documents |
| `/reindex` | Re-scan documents folder |
| `/clear` | Reset conversation history |
| `/config` | Show current settings |
| `/help` | Show help |
| `/quit` | Exit |

---

## Project Structure

```
docsearch/
├── src/
│   ├── index.ts          ← Entry point / CLI loop
│   ├── config.ts         ← Config loading from .env
│   ├── types/
│   │   └── index.ts      ← Shared TypeScript types
│   ├── indexer/
│   │   ├── index.ts      ← Document scanning, chunking, storage
│   │   ├── parsers.ts    ← File-type specific parsers
│   │   └── embedder.ts   ← Local HuggingFace embeddings
│   ├── querier/
│   │   └── index.ts      ← RAG pipeline + Claude API calls
│   └── cli/
│       └── ui.ts         ← Terminal UI (chalk, cli-table3)
├── .vscode/
│   ├── launch.json       ← VS Code debug configs
│   ├── settings.json     ← Workspace settings
│   └── extensions.json   ← Recommended extensions
├── .env.example          ← Config template
├── tsconfig.json
└── package.json
```

---

## How It Works

```
Your question
     │
     ▼
[Embedder]  ← @xenova/transformers, runs locally
Converts question → vector (number[])
     │
     ▼
[Local Vector Store]  ← JSON file on disk (chroma_index/)
Cosine similarity search → top-K matching chunks
     │
     ▼
[Claude API]  ← only external network call
Reads chunks + question → streams answer
     │
     ▼
Answer + source attribution in terminal
```

**Privacy:** Embeddings and vectors are stored locally. Only the retrieved text *chunks* (not full documents) are sent to the Claude API.

---

## Configuration

| Variable | Default | Description |
|----------|---------|-------------|
| `ANTHROPIC_API_KEY` | *(required)* | Your Anthropic API key |
| `DOCS_PATH` | `./my_documents` | Folder to watch for documents |
| `INDEX_PATH` | `./chroma_index` | Where vectors are stored |
| `EMBED_MODEL` | `Xenova/all-MiniLM-L6-v2` | Local embedding model |
| `CLAUDE_MODEL` | `claude-sonnet-4-20250514` | Claude model for answers |
| `TOP_K` | `5` | Chunks retrieved per query |
| `CHUNK_SIZE` | `512` | Words per chunk |
| `CHUNK_OVERLAP` | `50` | Word overlap between chunks |

---

## Troubleshooting

**"No text extracted from PDF"** — The PDF may be image-based (scanned). Use `ocrmypdf` to add a text layer first.

**Poor answer quality** — Increase `TOP_K` in `.env` to provide more context to Claude.

**Slow first startup** — Embedding model downloads once (~90MB). Subsequent starts are fast (cached in `node_modules/.cache`).

**TypeScript errors in VS Code** — Run `npm install` to ensure all `@types/*` packages are present.
