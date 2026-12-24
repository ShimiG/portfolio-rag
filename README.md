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
