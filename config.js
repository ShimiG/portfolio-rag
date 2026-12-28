/**
 * Single source of configuration for the build, the eval and the browser
 * retriever. Everything that a later phase tunes (model, chunk size, overlap,
 * k, threshold) lives here so experiments change one file.
 */

/** Owner of every source repository. */
export const OWNER = 'ShimiG';

/** Branch read from every source repository. */
export const SOURCE_BRANCH = 'HEAD';

/**
 * Candidate embedding models, with values checked against each model's own
 * files on Hugging Face (config, tokenizer, sentence-transformers settings)
 * on 2026-12-24. Both give 384-dimensional vectors.
 *
 * - bge-small-en-v1.5: CLS pooling, 512-token input, a recommended prefix
 *   for retrieval queries, 34.0 MB quantized ONNX file.
 * - all-MiniLM-L6-v2: mean pooling, used at 256 tokens (its
 *   sentence-transformers setting; text past that is cut off), no prefix,
 *   23.0 MB quantized ONNX file.
 */
export const MODELS = {
  'bge-small': {
    id: 'Xenova/bge-small-en-v1.5',
    // Pinned commit of the model repository on Hugging Face, so the build and
    // the browser always load identical files.
    revision: 'ea104dacec62c0de699686887e3f920caeb4f3e3',
    dimension: 384,
    pooling: 'cls',
    // 8-bit quantized weights (onnx/model_quantized.onnx).
    dtype: 'q8',
    // Prefix the model card recommends for retrieval queries. Passages get none.
    queryPrefix: 'Represent this sentence for searching relevant passages: ',
    passagePrefix: '',
    maxInputTokens: 512,
  },
  'minilm': {
    id: 'Xenova/all-MiniLM-L6-v2',
    revision: '751bff37182d3f1213fa05d7196b954e230abad9',
    dimension: 384,
    pooling: 'mean',
    dtype: 'q8',
    queryPrefix: '',
    passagePrefix: '',
    maxInputTokens: 256,
  },
};

/**
 * The model used by the build and the browser, chosen with the eval on
 * 2026-12-24 (see the README for the numbers).
 */
export const MODEL = MODELS['bge-small'];

export const CHUNKING = {
  // Upper bound in model tokens, kept safely below MODEL.maxInputTokens.
  // 400 fits a whole 250-word FAQ section in one chunk.
  maxTokens: 400,
  // Share of maxTokens repeated between consecutive chunks of one section.
  overlap: 0.2,
};

export const RETRIEVAL = {
  topK: 5,
  // Passages sent to the language model. More than are shown, because the
  // model can pick the right one out of 8: the eval finds an expected passage
  // for 95% of the questions in the top 8, against 88% in the top 5.
  answerK: 8,
  displayK: 3,
  // Calibrated with the eval: midway between the lowest best score of an
  // answerable question (0.674) and the highest of an unanswerable one (0.657).
  threshold: 0.67,
  maxQuestionLength: 300,
  // When a question names a project: 'filter' keeps only that project's
  // chunks (and general ones), 'boost' ranks them higher by focusBoost,
  // 'none' ignores the name. Chosen with the eval.
  projectFocus: 'filter',
  focusBoost: 0.05,
};

/**
 * AI answers. `service` is the address of the answer service (worker/). It is
 * public, not a secret. Empty turns the AI off: the chat then shows passages,
 * and questions stay in the browser.
 */
export const ANSWERS = {
  service: 'https://portfolio-rag.shimig998.workers.dev',
};

/**
 * Usage statistics (src/stats/). `siteCode` is the part of the GoatCounter
 * dashboard address before ".goatcounter.com". It is public, not a secret.
 * Empty means nothing is counted anywhere.
 */
export const STATS = {
  siteCode: 'shimi-g',
};

/**
 * Paths that never enter the corpus, whatever a project's include list says.
 * Matched against the path inside the source repository.
 */
export const GLOBAL_EXCLUDE = [
  '**/.env',
  '**/.env.*',
  '**/*secret*',
  '**/*credential*',
  '**/*.pem',
  '**/*.key',
  '**/node_modules/**',
  '**/.git/**',
  // Internal planning and agent material, not relevant to visitors.
  '**/CLAUDE.md',
  '**/PLAN.md',
  '**/.claude/**',
  '**/docs/history/**',
  '**/*-progress.md',
  '**/reports/security/**',
];

/** File types allowed into the corpus. Source code is never indexed. */
export const ALLOWED_EXTENSIONS = ['.md', '.html'];

/**
 * Projects in the corpus.
 * - id: stable identifier, matches the article id on the portfolio page.
 * - repo: source repository, or null when the documents live in this repo.
 * - include: paths (globs) to index from that repository.
 * - aliases: other names visitors may use, for project focus at query time.
 */
export const PROJECTS = [
  {
    id: 'is-it-real',
    name: 'Is It Real?',
    repo: 'is-it-real',
    aliases: ['is it real', 'isitreal', 'is-it-real'],
    include: [
      'README.md',
      'PROJECT_FAQ.md',
      'EVAL.md',
      'docs/decisions/*.md',
      'docs/eval/*-results.md',
      'apps/extension/README.md',
      'plugin/README.md',
    ],
  },
  {
    id: 'music-manager',
    name: 'Music Manager',
    repo: 'music-manager',
    aliases: ['music manager', 'music-manager', 'youtube-music', 'youtube music'],
    include: ['README.md', 'PROJECT_FAQ.md', 'CHANGELOG.md', 'docs/releases/*.md'],
  },
  {
    id: 'job-agents',
    name: 'Job Agents',
    repo: 'job-search-agent-wf',
    aliases: ['job agents', 'job agent', 'job-search-agent-wf', 'job search agent'],
    include: ['README.md', 'PROJECT_FAQ.md', 'evals/README.md'],
  },
  {
    id: 'linkedin-pipeline',
    name: 'LinkedIn post pipeline',
    repo: 'linkedin-post-pipeline',
    aliases: ['linkedin post pipeline', 'linkedin-post-pipeline', 'linkedin pipeline', 'linkedin'],
    include: ['README.md', 'PROJECT_FAQ.md'],
  },
  {
    id: 'readme-autoupdate',
    name: 'readme-autoupdate',
    repo: 'readme-autoupdate',
    aliases: ['readme-autoupdate', 'readme autoupdate', 'readme auto-update', 'readme auto update'],
    include: ['README.md', 'PROJECT_FAQ.md'],
  },
  {
    id: 'portfolio-rag',
    name: 'Portfolio RAG chatbot',
    repo: null,
    aliases: ['portfolio rag', 'portfolio-rag', 'rag chatbot', 'this chatbot', 'the chatbot'],
    include: ['README.md', 'PROJECT_FAQ.md'],
  },
];

/**
 * Pseudo-project for documents about Shimi's work in general rather than one
 * project, such as corpus/overview/ai-workflow.md.
 */
export const GENERAL = { id: 'general', name: 'About Shimi' };

/**
 * Hand-written documents in corpus/overview/ that Shimi has approved for
 * publication. A file there that is not listed is left out of the index.
 */
export const APPROVED_OVERVIEWS = [
  // Approved by Shimi on 2026-12-24.
  'ai-workflow.md',
  // From Shimi's CV and project docs. Approved by Shimi on 2026-12-25.
  'about-me.md',
];

/** The portfolio page supplies one short overview chunk per project. */
export const PORTFOLIO = {
  repo: 'portfolio-html',
  page: 'docs/index.html',
  siteUrl: 'https://shimig.github.io/portfolio-html/',
};

/** Projects that must have a PROJECT_FAQ.md. A missing one is reported. */
export const FAQ_FILE = 'PROJECT_FAQ.md';
