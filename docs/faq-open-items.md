# Open PROJECT_FAQ items

This list tracks every placeholder and pending fix in the PROJECT_FAQ.md files across the project repositories, so none is forgotten.

Nothing is open as of 2026-12-25. Shimi wrote the five project-specific sentences, which are kept in `scripts/lib/faq-standard.js`. Music Manager uses its own AI-usage text, which has no project-specific sentence.

When a project is added:

1. Write its PROJECT_FAQ.md with the five standard sections.
2. In the AI section, put `<!-- [PROJECT-SPECIFIC SENTENCE: to be written by Shimi] -->` before "Development started" until Shimi writes the sentence, and list it here.
3. Run `npm run fetch && npm run check:faq`.
