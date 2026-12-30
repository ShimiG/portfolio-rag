# Portfolio RAG chatbot: FAQ

## Overview

Portfolio RAG chatbot (GitHub repository ShimiG/portfolio-rag) answers questions about Shimi and the projects, in an "Ask about me and my projects" panel on the portfolio site. The visitor's browser searches Shimi's profile and the project READMEs, FAQs, decision records and release notes. A small machine learning model, trained in this repository, recognises the topic of a question and helps the search. Questions about recent work also get live data from GitHub, through its MCP server. An AI model then writes a short answer from the best passages, with links to the sources on GitHub. Answers without a valid source are thrown away, and when there is no usable answer the panel shows the three closest passages instead. The index is built in GitHub Actions, the search runs in the browser, and a small Cloudflare Worker asks the AI model. The stack is JavaScript on Node.js 22, transformers.js with the bge-small-en-v1.5 embedding model, Cloudflare Workers AI with Gemma 4 26B, node:test and ESLint, with GitHub Actions and GitHub Pages for building and hosting.

## Status

Portfolio RAG chatbot is live at https://shimig.github.io/portfolio-rag/ and is part of the portfolio page at https://shimig.github.io/portfolio-html/. The repository has no release tags, no GitHub releases and no CHANGELOG; `package.json` gives version 0.1.0. A GitHub Actions workflow (`.github/workflows/build-rag-index.yml`) runs lint, unit tests and the retrieval eval, rebuilds the index and deploys the site on every push to `main`, every Monday at 12:00 UTC, and on demand. Pull requests run the same checks without deploying. The repository is public under the MIT license. The first version showed passages only; AI answers with links to their sources, a topic model and live data from GitHub were added in December 2026. Cloudflare deploys the Worker on each push to `main`.

## External services and integrations

Portfolio RAG chatbot uses these services. No API key or secret is in the repository.

- GitHub: shallow git clones of the public project repositories at build time, GitHub Actions to build, and GitHub Pages to host.
- GitHub's MCP server: for a question about recent work, the Worker reads the projects' newest commits and releases, with two read-only tools. The question itself is not sent to GitHub.
- GoatCounter: counts visits and chat use without cookies. The text of a question is never included.
- Cloudflare Workers AI: writes the answers with Gemma 4 26B, on the free plan. GLM 4.7 Flash is the backup model.
- Hugging Face: the build downloads the bge-small-en-v1.5 model files, pinned to one commit.

In the visitor's browser, Portfolio RAG chatbot loads the widget code, the model, the ONNX runtime and the index from its own site only. The search runs on the visitor's device. The question, its likely topic, up to two earlier questions, the last answer's projects and the keys of the passages found are then sent to a Cloudflare Worker, which has the AI model write the answer. Cloudflare does not use them for training. The Worker's database stores the outcome and topic of each question; the text is stored only when the documents do not cover the question, and is deleted after 30 days. IP addresses are not stored and no cookies are used. Portfolio RAG chatbot does not expose an MCP server of its own.

## How AI was used in development

Portfolio RAG chatbot was built with AI assistance at every stage, under my direction. I started with research, using AI to explore possible approaches and tools. Based on that research I chose the build path and designed a roadmap and phased build plan together with AI. I planned it in two stages: first the chat showed passages from the documents, and then I added generated answers. Development started only after I approved the plan. Claude Code then generated the code phase by phase, with each phase broken into many small parts so every change stayed small and reviewable. Throughout development I directed the work and tested each change manually. I configured Claude Code to always explain the reasoning behind every change, and I read its full explanation for each one. I never paste API keys, tokens or other secrets into any AI tool, and the code I work on with AI contains no credentials.

## Known limitations

Portfolio RAG chatbot has these limitations, as measured or stated in its README.

- The AI model can be wrong. Every factual answer links to its sources so it can be checked.
- The free plan allows 250 questions a day for all visitors together. After that the chat shows passages until midnight UTC.
- Search quality was measured on 60 answerable questions. The right passage is among the eight sent to the AI model for 93% of them (measured on 2026-12-30).
- The topic model learned from only 220 example questions and is sometimes wrong, so it only nudges the search.
- The first time the panel opens, the browser downloads about 60 MB before compression: the model (33 MB), the ONNX runtime (26 MB) and the index. Later visits use the browser cache.
- The documents are in English. Questions in Hebrew are translated by the AI model first, so they take longer and need the AI to be available. Other languages are not supported.
- The index is rebuilt on a push or once a week, so documentation changes in other repositories can take up to a week to appear. Recent commits are read live.
- Questions are limited to 300 characters.
- The standalone HTML copy of the portfolio shows the button, but search works only on the live site.
