# Open PROJECT_FAQ items

This list tracks every placeholder and pending fix in the PROJECT_FAQ.md files across the project repositories, so none is forgotten before the chatbot goes live. Remove a line when it is done.

## Project-specific sentences to write

Each project that uses the shared AI-usage text gets one sentence about a decision Shimi made during research or planning. Only Shimi writes these. In each FAQ the spot is marked `[PROJECT-SPECIFIC SENTENCE: to be written by Shimi]`.

| Project | Repository | Placeholder added | Sentence written |
| --- | --- | --- | --- |
| Is It Real? | ShimiG/is-it-real | No | No |
| Job Agents | ShimiG/job-search-agent-wf | No | No |
| LinkedIn post pipeline | ShimiG/linkedin-post-pipeline | No | No |
| readme-autoupdate | ShimiG/readme-autoupdate | No | No |
| Portfolio RAG chatbot | ShimiG/portfolio-rag | Yes | No |

Music Manager uses its own AI-usage text, which has no project-specific sentence.

## Fixes needed in existing FAQ files

| Repository | Fix |
| --- | --- |
| The five other FAQs | Rename `## How AI was used` to `## How AI was used in development`. |
| The five other FAQs | Replace the AI section with the approved text, word for word. The current sections add claims that are not in it. |
| The five other FAQs | Use the approved secrets wording: "I never paste API keys, tokens or other secrets into any AI tool". |
| ShimiG/job-search-agent-wf | Shorten two sections to 250 words or fewer: External services and integrations (254) and Known limitations (257). |

Checked on 2026-12-25 with `npm run check:faq`, which lists what is still open. All six projects now have a FAQ. This repository's own passes, apart from its placeholder.
