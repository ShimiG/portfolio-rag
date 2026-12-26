# Portfolio RAG chatbot: FAQ

## Overview

Portfolio RAG chatbot (GitHub repository ShimiG/portfolio-rag) is a retrieval-only search over Shimi's profile and the documentation of the projects, shown as an "Ask about me and my projects" panel on the portfolio site. A visitor types a question, and the page shows the three most relevant passages from the project READMEs, FAQs, decision records and release notes, each with the project name, the section and a link to the source on GitHub. It does not generate answers, so it cannot make up facts, and it needs no API key. Everything runs either in GitHub Actions at build time or in the visitor's browser at query time; there is no server. The stack is JavaScript on Node.js 22, transformers.js with the bge-small-en-v1.5 embedding model, node:test and ESLint, with GitHub Actions and GitHub Pages for building and hosting.

## Status

Portfolio RAG chatbot is live at https://shimig.github.io/portfolio-rag/ and is part of the portfolio page at https://shimig.github.io/portfolio-html/docs/. The repository has no release tags, no GitHub releases and no CHANGELOG; `package.json` gives version 0.1.0. A GitHub Actions workflow (`.github/workflows/build-rag-index.yml`) runs lint, unit tests and the retrieval eval, rebuilds the index and deploys the site on every push to `main`, every Monday at 12:00 UTC, and on demand. Pull requests run the same checks without deploying. The repository is public under the MIT license. Generated answers with citations are planned as a second version and are not built.

## External services and integrations

Portfolio RAG chatbot uses these services, all without an API key or secret.

- GitHub: shallow git clones of the public project repositories at build time, GitHub Actions to build, and GitHub Pages to host.
- GoatCounter: counts visits and chat use without cookies. The text of a question is never included.
- Hugging Face: the build downloads the bge-small-en-v1.5 model files, pinned to one commit. The site then serves its own copy.

In the visitor's browser, Portfolio RAG chatbot loads the widget code, the model, the ONNX runtime and the index from its own site only, with remote model loading switched off. The question is embedded on the visitor's device and is never sent anywhere. Portfolio RAG chatbot does not use a language model to write answers, a database, a server of its own or cookies. It does not connect to or expose any MCP servers.

## How AI was used in development

Portfolio RAG chatbot was built with AI assistance at every stage, under my direction. I started with research, using AI to explore possible approaches and tools. Based on that research I chose the build path and designed a roadmap and phased build plan together with AI. Showing passages instead of generated answers is only the first stage of my plan, and generated answers are the next one. Development started only after I approved the plan. Claude Code then generated the code phase by phase, with each phase broken into many small parts so every change stayed small and reviewable. Throughout development I directed the work and tested each change manually. I configured Claude Code to always explain the reasoning behind every change, and I read its full explanation for each one. I never paste API keys, tokens or other secrets into any AI tool, and the code I work on with AI contains no credentials.

## Known limitations

Portfolio RAG chatbot has these limitations, as measured or stated in its README.

- It shows passages, not answers. A question that the documentation does not cover gets a "not found" message.
- Retrieval quality was measured on a small eval of 48 questions. The right passage is in the top five for 88% of answerable questions (measured on 2026-12-25), and the "not found" threshold rests on only 6 unanswerable questions.
- The first time the panel opens, the browser downloads about 60 MB before compression: the model (33 MB), the ONNX runtime (26 MB) and the index. Later visits use the browser cache.
- The embedding model is English only.
- The index is rebuilt on a push or once a week, so documentation changes in other repositories can take up to a week to appear.
- Questions are limited to 300 characters.
- The standalone HTML copy of the portfolio shows the button, but search works only on the live site.
