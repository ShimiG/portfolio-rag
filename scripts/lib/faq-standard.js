/**
 * The PROJECT_FAQ.md standard from the project brief (section 5), in one
 * place, so the FAQ checker and the indexer agree on it.
 *
 * The AI-usage texts are Shimi's own words. They are kept word for word,
 * except for the secrets sentence, whose wording Shimi changed on 2026-12-24
 * ("never paste ... into" instead of "never share ... with").
 */

/** Level-2 headings every PROJECT_FAQ.md has, exactly and in this order. */
export const FAQ_HEADINGS = [
  'Overview',
  'Status',
  'External services and integrations',
  'How AI was used in development',
  'Known limitations',
];

export const MIN_WORDS = 60;
export const MAX_WORDS = 250;

/**
 * Marks where Shimi will add one sentence about a decision made during
 * research or planning. FAQs keep it in an HTML comment, so it does not show on
 * GitHub, and the indexer removes it, so it never reaches the chatbot's visitors.
 */
export const PLACEHOLDER = '[PROJECT-SPECIFIC SENTENCE: to be written by Shimi]';

const SECRETS =
  'I never paste API keys, tokens or other secrets into any AI tool, and the code I work on with AI contains no credentials.';

/** Section 5.1: Music Manager only. */
export const MUSIC_MANAGER_AI_TEXT =
  'AI was used in two stages. In the first stage it was a learning tool: I wrote the code myself and used Gemini to ' +
  'explain concepts and techniques I did not yet know, explicitly asking it not to write the code for me. In the ' +
  'second stage, to speed up development, I moved to Claude Code and let it implement updates to the project. That ' +
  'work followed a roadmap and build phases I designed at the start of the project and updated along the way. ' +
  'Development was broken into small increments. I configured Claude Code to always explain the reasoning behind ' +
  'every change, and I review each change by reading its full explanation and then testing the result myself, in ' +
  `addition to the tests run after each update. ${SECRETS}`;

/**
 * One sentence per project about a decision made during research or planning,
 * by project id. Written by Shimi on 2026-12-25; only the grammar was edited.
 */
export const PROJECT_SENTENCES = {
  'is-it-real':
    'I first wanted a robust, free base that works regardless of internet access and model availability; I plan to ' +
    'add an optional AI model later for more accurate results, but the option without AI stays important for people ' +
    'who are wary of AI, which can include the older people this project aims to protect from scams.',
  'job-agents':
    'I chose a local model for reading email to save tokens: checking emails for keywords and keeping track of them ' +
    'does not need a high-level model, a smaller one that costs nothing handles it just as well, and processing time ' +
    'does not matter because it runs as a background service.',
  'linkedin-pipeline':
    'I chose GitHub issues for reviewing posts because they fit my need exactly and I already use GitHub every day; ' +
    'adding another app would have overcomplicated things, and it was a rather small adjustment from the n8n design.',
  'readme-autoupdate':
    'I chose to have every change arrive as a pull request so that I can review it, instead of letting the AI write ' +
    'whatever it wants.',
  'portfolio-rag':
    'Showing passages instead of generated answers is only the first stage of my plan, and generated answers are the ' +
    'next one.',
};

/**
 * Section 5.2: every other project.
 * @param {string} project the project's display name
 * @param {string} [sentence] the project-specific sentence, once it is written
 */
export function standardAiText(project, sentence) {
  return (
    `${project} was built with AI assistance at every stage, under my direction. I started with research, using AI ` +
    'to explore possible approaches and tools. Based on that research I chose the build path and designed a roadmap ' +
    `and phased build plan together with AI. ${sentence ? `${sentence} ` : ''}Development started only after I approved the plan. Claude Code then ` +
    'generated the code phase by phase, with each phase broken into many small parts so every change stayed small ' +
    'and reviewable. Throughout development I directed the work and tested each change manually. I configured ' +
    'Claude Code to always explain the reasoning behind every change, and I read its full explanation for each one. ' +
    SECRETS
  );
}

/**
 * The approved AI-usage text for a project.
 * @param {{id: string, name: string}} project
 */
export function approvedAiText(project) {
  return project.id === 'music-manager' ? MUSIC_MANAGER_AI_TEXT : standardAiText(project.name, PROJECT_SENTENCES[project.id]);
}
