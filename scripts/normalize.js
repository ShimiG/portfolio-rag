/**
 * Turns fetched sources into a flat list of Markdown documents, each tagged
 * with its project, type and source URL, ready for chunking.
 *
 * - Project documents are cleaned (HTML comments, images and raw HTML tags
 *   removed) but otherwise kept as written.
 * - The portfolio page contributes one short overview per project: the
 *   description, the pipeline and the stack. The design-choice bullets are
 *   left out because the READMEs already cover them, and indexing both would
 *   fill the top results with the same fact twice.
 * - Hand-written documents in corpus/overview/ are added as type overview.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'node-html-parser';
import { OWNER, PROJECTS, PORTFOLIO, FAQ_FILE, GENERAL, APPROVED_OVERVIEWS } from '../config.js';
import { PLACEHOLDER } from './lib/faq-standard.js';

const PLACEHOLDER_PATTERN = new RegExp(` ?${PLACEHOLDER.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'g');

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Collapses whitespace inside text taken from HTML. */
const clean = (text) => text.replace(/\s+/g, ' ').trim();

/**
 * Removes Markdown noise that carries no meaning for retrieval.
 * @param {string} markdown
 */
export function cleanMarkdown(markdown) {
  return (
    markdown
      .replace(/\r\n?/g, '\n')
      .replace(/<!--[\s\S]*?-->/g, '')
      // An unwritten FAQ sentence is a note for Shimi, not something to show visitors.
      .replace(PLACEHOLDER_PATTERN, '')
      // Linked badges first ([![alt](img)](link)), then plain images.
      .replace(/\[!\[[^\]]*\]\([^)]*\)\]\([^)]*\)/g, '')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      // Raw HTML tags; their text content stays.
      .replace(/<\/?[a-zA-Z][^>\n]*>/g, '')
      .replace(/[ \t]+$/gm, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim() + '\n'
  );
}

/**
 * Extracts one overview per project article on the portfolio page.
 * @param {string} html the portfolio page
 * @returns {Map<string, string>} article id -> Markdown overview
 */
export function extractOverviews(html) {
  const root = parse(html);
  const overviews = new Map();
  for (const article of root.querySelectorAll('article.project')) {
    const id = article.getAttribute('id');
    const name = clean(article.querySelector('.what h2')?.text ?? id);
    const label = clean(article.querySelector('.what .label')?.text ?? '');
    const paragraphs = article
      .querySelectorAll('.what > p')
      .filter((p) => !p.classList.contains('label') && !p.classList.contains('links'))
      .map((p) => clean(p.text));
    const pipelines = article
      .querySelectorAll('ol.pipe')
      .map((ol) => ol.querySelectorAll('li').map((li) => clean(li.text)).join(' -> '));
    const pipeNote = clean(article.querySelector('.pipe-note')?.text ?? '');
    const stack = clean(article.querySelector('.stack')?.text ?? '');

    const lines = [`# ${name}`, '', '## Portfolio overview', ''];
    // Name the project in the first sentence so the passage stands on its own.
    if (paragraphs.length > 0) paragraphs[0] = `${name}: ${paragraphs[0]}`;
    lines.push(paragraphs.join('\n\n'));
    if (label) lines.push('', `Published as: ${label}.`);
    for (const pipe of pipelines) lines.push('', `How ${name} works: ${pipe}.`);
    if (pipeNote) lines.push('', pipeNote);
    if (stack) lines.push('', `${name} stack: ${stack.split(' · ').join(', ')}.`);
    overviews.set(id, `${lines.join('\n')}\n`);
  }
  return overviews;
}

/** Classifies a project file for the chunk metadata. */
export function documentType(filePath) {
  if (filePath === FAQ_FILE) return 'faq';
  if (filePath === 'README.md') return 'readme';
  return 'doc';
}

/**
 * @param {object} [options]
 * @param {string} [options.sourcesDir] output of fetch-sources.js
 * @param {string} [options.corpusDir] hand-written overview documents
 * @param {object[]} [options.projects]
 * @param {string[]} [options.approvedOverviews] corpus files approved for indexing
 * @param {(file: string) => void} [options.onUnapproved] called for each unapproved file
 * @returns {Promise<object[]>} documents
 */
export async function normalize({
  sourcesDir = path.join(REPO_ROOT, '.cache', 'sources'),
  corpusDir = path.join(REPO_ROOT, 'corpus', 'overview'),
  projects = PROJECTS,
  approvedOverviews = APPROVED_OVERVIEWS,
  onUnapproved = (f) => console.warn(`Not indexed until approved in config.js: corpus/overview/${f}`),
} = {}) {
  const manifest = JSON.parse(await fs.readFile(path.join(sourcesDir, 'manifest.json'), 'utf8'));
  const byId = new Map(projects.map((p) => [p.id, p]));
  const documents = [];

  for (const entry of manifest.projects) {
    const project = byId.get(entry.id);
    if (!project) throw new Error(`Fetched project "${entry.id}" is not in config.js`);
    for (const file of entry.files) {
      const raw = await fs.readFile(path.join(sourcesDir, entry.id, file.path), 'utf8');
      documents.push({
        projectId: project.id,
        projectName: project.name,
        type: documentType(file.path),
        sourcePath: `${entry.repo}/${file.path}`,
        sourceUrl: file.sourceUrl,
        markdown: cleanMarkdown(raw),
      });
    }
  }

  if (manifest.portfolio) {
    const page = manifest.portfolio.files[0];
    const html = await fs.readFile(path.join(sourcesDir, '_portfolio', page.path), 'utf8');
    for (const [id, markdown] of extractOverviews(html)) {
      const project = byId.get(id);
      if (!project) throw new Error(`Portfolio article "${id}" has no matching project in config.js`);
      documents.push({
        projectId: project.id,
        projectName: project.name,
        type: 'overview',
        sourcePath: `${manifest.portfolio.repo}/${page.path}#${id}`,
        sourceUrl: `${PORTFOLIO.siteUrl}#${id}`,
        markdown,
      });
    }
  }

  let corpusFiles = [];
  try {
    corpusFiles = (await fs.readdir(corpusDir)).filter((f) => f.endsWith('.md')).sort();
  } catch {
    // No hand-written overviews yet.
  }
  for (const f of corpusFiles) {
    if (!approvedOverviews.includes(f)) {
      onUnapproved(f);
      continue;
    }
    const raw = await fs.readFile(path.join(corpusDir, f), 'utf8');
    documents.push({
      projectId: GENERAL.id,
      projectName: GENERAL.name,
      type: 'overview',
      sourcePath: `portfolio-rag/corpus/overview/${f}`,
      sourceUrl: `https://github.com/${OWNER}/portfolio-rag/blob/main/corpus/overview/${f}`,
      markdown: cleanMarkdown(raw),
    });
  }
  return documents;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = path.join(REPO_ROOT, '.cache', 'documents.json');
  normalize()
    .then(async (docs) => {
      await fs.writeFile(out, `${JSON.stringify(docs, null, 2)}\n`);
      const counts = {};
      for (const d of docs) counts[`${d.projectId} ${d.type}`] = (counts[`${d.projectId} ${d.type}`] ?? 0) + 1;
      for (const [k, v] of Object.entries(counts)) console.log(`${k}: ${v}`);
      console.log(`${docs.length} documents written to ${path.relative(REPO_ROOT, out)}`);
    })
    .catch((err) => {
      console.error(err.message);
      process.exit(1);
    });
}
