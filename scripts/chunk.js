/**
 * Splits normalized documents into chunks for embedding.
 *
 * 1. Split on Markdown headings, which are the natural topic boundaries.
 * 2. Inside a section that is too long, pack blocks (paragraphs, lists,
 *    tables, code) into chunks up to the token limit. A block that is too long
 *    on its own is split by list items, then sentences, then lines and words.
 * 3. Consecutive chunks of one section share an overlap of about
 *    CHUNKING.overlap of the limit, so an idea that falls on a boundary
 *    appears whole in at least one chunk.
 * 4. Every chunk carries a contextual header, "{Project} - {Section}", that
 *    is embedded with its text, so a chunk keeps its context on its own.
 *
 * Size is measured with the model's own tokenizer on exactly the text that
 * gets embedded (header and text, with special tokens), and never exceeds
 * CHUNKING.maxTokens.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CHUNKING, MODEL } from '../config.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Older FAQ files use a shorter heading for the same section. */
const CANONICAL_SECTIONS = new Map([['How AI was used', 'How AI was used in development']]);

/** Label for text that comes before the first section heading. */
export const INTRO_SECTION = 'Introduction';

/**
 * Document types whose title only repeats the project name. For other
 * documents (decision records, eval reports, release notes) the title says
 * what the document is about, so it becomes part of the section name.
 */
const TITLE_IS_PROJECT = new Set(['readme', 'faq', 'overview']);

/**
 * Text before the first heading that is this short (a status line, a badge
 * row) is joined to the next section instead of becoming a chunk of its own.
 */
const MIN_INTRO_TOKENS = 40;

/**
 * GitHub's heading anchor: lower case, punctuation removed, spaces to hyphens.
 * @param {string} heading
 */
export function githubAnchor(heading) {
  return heading
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .trim()
    .replace(/\s/g, '-');
}

/** Removes inline Markdown from heading text (links, emphasis, code). */
function plainHeading(text) {
  return text
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[`*_]/g, '')
    .trim();
}

/**
 * Splits Markdown into sections at headings, ignoring "#" lines inside code
 * fences. The first level-1 heading is treated as the document title.
 * @param {string} markdown
 * @returns {{ title: string | null, sections: { path: string[], anchor: string | null, body: string }[] }}
 */
export function splitSections(markdown) {
  const sections = [];
  const stack = []; // [{ level, text }]
  let current = { path: [], anchor: null, lines: [] };
  let inFence = false;
  let title = null;
  const anchorCounts = new Map();

  const flush = () => {
    const body = current.lines.join('\n').trim();
    if (body) sections.push({ path: current.path, anchor: current.anchor, body });
  };

  for (const line of markdown.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    const m = !inFence && /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (!m) {
      current.lines.push(line);
      continue;
    }
    flush();
    const level = m[1].length;
    const text = plainHeading(m[2]);
    // GitHub numbers repeated anchors: name, name-1, name-2.
    const base = githubAnchor(text);
    const n = anchorCounts.get(base) ?? 0;
    anchorCounts.set(base, n + 1);
    const anchor = n === 0 ? base : `${base}-${n}`;

    if (level === 1 && title === null) {
      title = text;
      stack.length = 0;
      current = { path: [], anchor: null, lines: [] };
      continue;
    }
    while (stack.length > 0 && stack[stack.length - 1].level >= level) stack.pop();
    stack.push({ level, text });
    current = { path: stack.map((s) => s.text), anchor, lines: [] };
  }
  flush();
  return { title, sections };
}

/** Splits a section body into blocks: paragraphs, lists, tables, code fences. */
function splitBlocks(body) {
  const blocks = [];
  let buf = [];
  let inFence = false;
  for (const line of body.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    if (!inFence && line.trim() === '') {
      if (buf.length) blocks.push(buf.join('\n'));
      buf = [];
    } else {
      buf.push(line);
    }
  }
  if (buf.length) blocks.push(buf.join('\n'));
  return blocks;
}

/**
 * Breaks a piece of text that is too long into smaller pieces: by list items
 * and table rows, then by sentences, then by lines, then by words. Lines come
 * after sentences because documents wrap a sentence over several lines; code
 * has no sentences, so it goes by lines first. Each piece fits within `fits`.
 * @param {string} text
 * @param {(t: string) => boolean} fits
 * @returns {{ text: string, sep: string }[]} pieces with the separator that precedes them
 */
function breakDown(text, fits) {
  const lines = { split: (t) => t.split('\n'), sep: '\n' };
  const isCode = /^\s*(```|~~~)/.test(text);
  const strategies = [
    ...(isCode ? [lines] : []),
    { split: (t) => t.split(/\n(?=[^\S\n]*(?:[-*+]\s|\||\d+\.\s))/), sep: '\n' },
    { split: (t) => t.split(/(?<=[.!?][)"'*_\]]*)\s+/), sep: ' ' },
    lines,
    { split: (t) => t.split(/\s+/), sep: ' ' },
  ];
  for (const { split, sep } of strategies) {
    const parts = split(text).filter((p) => p.trim() !== '');
    if (parts.length < 2) continue;
    const out = [];
    for (const part of parts) {
      if (fits(part)) out.push({ text: part, sep });
      else out.push(...breakDown(part, fits).map((p, i) => (i === 0 ? { ...p, sep } : p)));
    }
    return out;
  }
  // A single word longer than the limit: cut by characters as a last resort.
  const out = [];
  let rest = text;
  while (rest.length > 0) {
    let n = rest.length;
    while (n > 1 && !fits(rest.slice(0, n))) n = Math.floor(n * 0.8);
    out.push({ text: rest.slice(0, n), sep: out.length === 0 ? ' ' : '' });
    rest = rest.slice(n);
  }
  return out;
}

const join = (units) => units.map((u, i) => (i === 0 ? u.text : u.sep + u.text)).join('');

/**
 * Where a repeated part may begin: at a sentence, list item or table row.
 * Half a sentence can say the opposite of the whole one: "rejects the edit if
 * it adds scripts" must never be repeated as just "adds scripts".
 */
const REPEAT_START = /(?<=[.!?][)"'*_\]]*\s+)\S|(?<=\n)[^\S\n]*(?:[-*+]\s|\||\d+\.\s)/g;

/**
 * Picks the end of the finished chunk to repeat at the start of the next one:
 * whole trailing units while they fit the overlap budget, or else the last
 * whole sentences or list items of the final unit. The budget shrinks when the next unit is large, so
 * the overlap never pushes a chunk past the limit.
 */
function overlapTail(previous, nextUnit, overlapTokens, tokenizer, fits) {
  const ok = (tail) => tokenizer.count(join(tail)) <= overlapTokens && fits(join([...tail, nextUnit]));
  const tail = [];
  for (let i = previous.length - 1; i >= 0; i--) {
    const candidate = [previous[i], ...tail];
    if (!ok(candidate)) break;
    tail.unshift(previous[i]);
  }
  if (tail.length > 0 || previous.length === 0) return tail;
  // The last unit is too long to repeat whole: take as many of its final
  // sentences as the budget allows, or nothing when even one does not fit.
  // Slices the original text, so line breaks inside the
  // repeated part (lists, tables) are kept as written.
  const last = previous[previous.length - 1];
  const starts = [...last.text.matchAll(REPEAT_START)].map((m) => m.index);
  let best = [];
  for (let w = starts.length - 1; w >= 0; w--) {
    const candidate = [{ text: last.text.slice(starts[w]), sep: last.sep }];
    if (!ok(candidate)) break;
    best = candidate;
  }
  return best;
}

/**
 * Packs one section into chunk texts within the token limit, with overlap.
 * @param {string} header contextual header
 * @param {string} body section text
 * @param {{ count: (t: string) => number }} tokenizer
 * @param {{ maxTokens: number, overlap: number }} settings
 * @returns {string[]}
 */
export function packSection(header, body, tokenizer, { maxTokens, overlap }) {
  const size = (text) => tokenizer.count(`${header}\n\n${text}`);
  const fits = (text) => size(text) <= maxTokens;
  if (fits(body)) return [body];

  // Units small enough to fit on their own, each with the separator before it.
  const units = [];
  for (const block of splitBlocks(body)) {
    if (fits(block)) units.push({ text: block, sep: '\n\n' });
    else units.push(...breakDown(block, fits).map((p, i) => (i === 0 ? { ...p, sep: '\n\n' } : p)));
  }

  const overlapTokens = Math.floor(maxTokens * overlap);
  const chunks = [];
  let current = [];
  let carried = 0; // number of leading units in `current` that are overlap
  const queue = [...units];
  while (queue.length > 0) {
    const unit = queue.shift();
    const candidate = [...current, unit];
    if (current.length === 0 || fits(join(candidate))) {
      current = candidate;
      continue;
    }
    // Avoid a near-empty chunk: if what is collected so far is small, split
    // the next unit further and keep filling the current chunk.
    if (size(join(current)) < maxTokens / 4) {
      const pieces = breakDown(unit.text, fits);
      if (pieces.length > 1) {
        pieces[0] = { ...pieces[0], sep: unit.sep };
        queue.unshift(...pieces);
        continue;
      }
    }
    chunks.push(join(current));
    current = [...overlapTail(current.slice(carried), unit, overlapTokens, tokenizer, fits), unit];
    carried = current.length - 1;
  }
  if (current.length > 0) chunks.push(join(current));
  return chunks;
}

/**
 * @param {object[]} documents output of normalize.js
 * @param {{ count: (t: string) => number }} tokenizer
 * @param {{ maxTokens: number, overlap: number }} [settings]
 * @returns {object[]} chunks
 */
export function chunkDocuments(documents, tokenizer, settings = CHUNKING) {
  const chunks = [];
  for (const doc of documents) {
    const { title, sections } = splitSections(doc.markdown);
    if (sections.length > 1 && sections[0].path.length === 0 && tokenizer.count(sections[0].body) < MIN_INTRO_TOKENS) {
      const [intro, next] = sections.splice(0, 2);
      sections.unshift({ ...next, body: `${intro.body}\n\n${next.body}` });
    }
    const prefix = title && !TITLE_IS_PROJECT.has(doc.type) ? [title] : [];
    sections.forEach((section, sectionIndex) => {
      const names = [...prefix, ...section.path.map((p) => CANONICAL_SECTIONS.get(p) ?? p)];
      const sectionName = names.length > 0 ? names.join(' > ') : INTRO_SECTION;
      const header = `${doc.projectName} - ${sectionName}`;
      const texts = packSection(header, section.body, tokenizer, settings);
      // Portfolio and overview URLs already carry their own anchor.
      const url = section.anchor && !doc.sourceUrl.includes('#') ? `${doc.sourceUrl}#${section.anchor}` : doc.sourceUrl;
      texts.forEach((text, part) => {
        chunks.push({
          id: `${doc.sourcePath}#${sectionIndex}.${part}`,
          projectId: doc.projectId,
          projectName: doc.projectName,
          type: doc.type,
          section: sectionName,
          sourcePath: doc.sourcePath,
          sourceUrl: url,
          header,
          text,
          tokens: tokenizer.count(`${header}\n\n${text}`),
        });
      });
    });
  }
  return chunks;
}

/** The exact string that is embedded for a chunk. */
export const embeddingText = (chunk) => `${chunk.header}\n\n${chunk.text}`;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { loadTokenizer } = await import('./lib/tokenizer.js');
  const documents = JSON.parse(await fs.readFile(path.join(REPO_ROOT, '.cache', 'documents.json'), 'utf8'));
  const tokenizer = await loadTokenizer(MODEL);
  const chunks = chunkDocuments(documents, tokenizer);
  await fs.writeFile(path.join(REPO_ROOT, '.cache', 'chunks.json'), `${JSON.stringify(chunks, null, 2)}\n`);
  const tokens = chunks.map((c) => c.tokens).sort((a, b) => a - b);
  const byProject = {};
  for (const c of chunks) byProject[c.projectId] = (byProject[c.projectId] ?? 0) + 1;
  console.log(`${chunks.length} chunks (limit ${CHUNKING.maxTokens} tokens, overlap ${CHUNKING.overlap * 100}%)`);
  console.log(`tokens: min ${tokens[0]}, median ${tokens[Math.floor(tokens.length / 2)]}, max ${tokens[tokens.length - 1]}`);
  for (const [id, n] of Object.entries(byProject)) console.log(`  ${id}: ${n}`);
}
