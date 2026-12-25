# Open PROJECT_FAQ items

This list tracks every placeholder and pending fix in the PROJECT_FAQ.md files across the project repositories, so none is forgotten before the chatbot goes live. Remove a line when it is done.

## Project-specific sentences to write

Each project that uses the shared AI-usage text gets one sentence about a decision Shimi made during research or planning. Only Shimi writes these. In each FAQ the spot is marked `[PROJECT-SPECIFIC SENTENCE: to be written by Shimi]`, inside an HTML comment so it does not show on GitHub.

| Project | Repository | Placeholder added | Sentence written |
| --- | --- | --- | --- |
| Is It Real? | ShimiG/is-it-real | Yes | No |
| Job Agents | ShimiG/job-search-agent-wf | Yes | No |
| LinkedIn post pipeline | ShimiG/linkedin-post-pipeline | Yes | No |
| readme-autoupdate | ShimiG/readme-autoupdate | Yes | No |
| Portfolio RAG chatbot | ShimiG/portfolio-rag | Yes | No |

Music Manager uses its own AI-usage text, which has no project-specific sentence.

## Fixes in existing FAQ files

None open. On 2026-12-25 one pull request per repository gave the five older FAQs the standard heading, the approved AI text and the "never paste" wording, and brought Job Agents' Status and section lengths up to date. Run `npm run fetch && npm run check:faq` after merging them to confirm.
