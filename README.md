# Portfolio RAG chatbot

A retrieval-only chatbot for Shimi's portfolio site. A visitor asks a question about one of the projects, and the page shows the most relevant passages from the project documentation, each with the project name, the section and a link to the source. It does not generate answers.

Status: under construction. This README is filled in phase by phase; the full architecture, decisions, eval results and the v2 plan are added as each part is built.

## Requirements

- Node.js 22 or later
- git

## Commands

| Command | What it does |
| --- | --- |
| `npm test` | Runs the unit tests with Node's built-in test runner. |
| `npm run lint` | Runs ESLint. |
| `npm run fetch` | Downloads the documents listed in `config.js` from each source repository into `.cache/sources/`. |
| `npm run normalize` | Cleans the fetched documents, extracts one overview per project from the portfolio page, and writes `.cache/documents.json`. Run after `fetch`. |
| `npm run chunk` | Splits `.cache/documents.json` into chunks and writes `.cache/chunks.json`, printing chunk counts and token sizes. Downloads the model's tokenizer on first run. Run after `normalize`. |
| `npm run build` | Runs the whole pipeline (fetch, normalize, chunk, embed) and writes `dist/vectors.json`. `--no-fetch` reuses the fetched sources. |

## What goes into the index

Only documentation is indexed, never source code. Each project's include list in `config.js` names the files (README, PROJECT_FAQ.md, evaluation results, decision records, changelogs, release notes). A global exclusion list keeps out environment files, secret-like file names, internal planning material (planning chats, progress logs, `PLAN.md`, `CLAUDE.md`), agent definitions and security reports. Every fetched document is also scanned for known credential formats, and the build stops if one is found. Everything indexed is published in the static index, so anything that should not be public must stay off the include lists.

The portfolio page contributes only a short overview per project (description, pipeline and stack). Its design-choice bullets are left out because the READMEs already cover them, and indexing both would fill the results with the same fact twice.

Hand-written documents in `corpus/overview/` are indexed only after Shimi approves them, by adding the file name to `APPROVED_OVERVIEWS` in `config.js`. An unlisted file is reported and skipped.

Sources are fetched with shallow, sparse git clones of public repositories, so the build needs no access token.

## Chunking

1. Documents are split on Markdown headings first, because headings are where topics change. Every `PROJECT_FAQ.md` uses the same headings, so their sections give consistent chunk boundaries across projects. The older heading "How AI was used" is mapped to the standard "How AI was used in development".
2. A section longer than the limit is packed into chunks block by block (paragraphs, lists, tables, code). A block that is too long on its own is split by lines, then sentences, then words.
3. Consecutive chunks of one section repeat about 15% of the limit, so an idea on a boundary appears whole in at least one chunk. The overlap shrinks when the next block is large, so it never pushes a chunk past the limit.
4. Each chunk is embedded with a contextual header, "{Project} - {Section}", so it keeps its context even when the text says "it". For documents such as decision records and eval reports, the document title is part of the section name.
5. Size is measured in tokens with the embedding model's own tokenizer, on exactly the text that is embedded, including the special tokens the model adds. The limit is `CHUNKING.maxTokens` (320), safely below the model's 512-token input limit, past which text would be silently cut off.

Chunk size and overlap are set in `config.js` and will be tuned with the eval.

## Embeddings and the index

The same library, transformers.js, embeds documents at build time in Node and questions at query time in the browser, through one shared module (`src/embedder.js`). Documents and questions must be embedded by the same model and version: vectors from different models live in unrelated spaces, and comparing them returns meaningless scores with no error. The model is therefore pinned to a commit, and `vectors.json` records the model, version, dimension, pooling, chunk size, overlap and build time at the top, so the browser can refuse an index built differently.

Vectors are normalized to length 1, so cosine similarity is a plain dot product.

Two candidate models, both 384-dimensional, with values checked against their files on Hugging Face:

| | bge-small-en-v1.5 | all-MiniLM-L6-v2 |
| --- | --- | --- |
| Input limit | 512 tokens | 256 tokens (its sentence-transformers setting) |
| Pooling | CLS token | Mean of tokens |
| Query prefix | "Represent this sentence for searching relevant passages: " (recommended, optional in v1.5) | None |
| Quantized ONNX file | 34.0 MB | 23.0 MB |

The build currently uses bge-small-en-v1.5, because its 512-token limit fits whole FAQ sections. The final choice is made with the eval.

`vectors.json` stores all vectors as one base64 string of Float32 values. That keeps full precision at about 5.3 bytes per value, against 8 to 10 bytes for decimal numbers. Rounded decimals or 8-bit quantization would be smaller but lose precision; the eval can show whether that loss matters.

Current size: 472 chunks, 1,464 KB (826 KB gzipped, which is how GitHub Pages serves it).

## Layout

| Path | What it is |
| --- | --- |
| `config.js` | Model, chunking and retrieval settings, the project list, and what is included in or excluded from the corpus. |
| `scripts/` | Build-time scripts that run in Node and GitHub Actions. |
| `src/` | Code that runs in the visitor's browser. |
| `corpus/` | Documents written for the index that do not live in a project repository. |
| `eval/` | Retrieval evaluation questions and the eval runner. |
| `tests/` | Unit tests. |
| `docs/` | Working notes for this project, such as the list of open FAQ placeholders. |
