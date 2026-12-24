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

## What goes into the index

Only documentation is indexed, never source code. Each project's include list in `config.js` names the files (README, PROJECT_FAQ.md, evaluation results, decision records, changelogs, release notes). A global exclusion list keeps out environment files, secret-like file names, internal planning material (planning chats, progress logs, `PLAN.md`, `CLAUDE.md`), agent definitions and security reports. Every fetched document is also scanned for known credential formats, and the build stops if one is found. Everything indexed is published in the static index, so anything that should not be public must stay off the include lists.

The portfolio page contributes only a short overview per project (description, pipeline and stack). Its design-choice bullets are left out because the READMEs already cover them, and indexing both would fill the results with the same fact twice.

Hand-written documents in `corpus/overview/` are indexed only after Shimi approves them, by adding the file name to `APPROVED_OVERVIEWS` in `config.js`. An unlisted file is reported and skipped.

Sources are fetched with shallow, sparse git clones of public repositories, so the build needs no access token.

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
