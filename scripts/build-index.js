/**
 * Builds the search index: fetch -> normalize -> chunk -> embed -> vectors.json.
 *
 * vectors.json is public (anyone can download it from the site), so before
 * writing, every chunk is checked once more against the corpus rules and
 * scanned for credentials. A chunk that fails stops the build.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { MODEL, CHUNKING, PROJECTS, PORTFOLIO, GENERAL, APPROVED_OVERVIEWS } from '../config.js';
import { fetchSources } from './fetch-sources.js';
import { normalize } from './normalize.js';
import { chunkDocuments, embeddingText } from './chunk.js';
import { checkPath, findSecrets } from './lib/corpus-filter.js';
import { createEmbedder } from '../src/embedder.js';
import { encodeVectors, INDEX_FORMAT } from '../src/index-format.js';
import { passageKey, passageOf } from '../src/passages.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Fields of each chunk that are published. Build-only fields are dropped. */
const PUBLISHED_FIELDS = ['id', 'key', 'projectId', 'projectName', 'type', 'section', 'sourcePath', 'sourceUrl', 'text'];

/**
 * Throws if any chunk comes from a path the corpus rules do not allow, or
 * contains something that looks like a credential.
 * @param {object[]} chunks
 * @param {object} [rules]
 */
export function assertPublishable(chunks, { projects = PROJECTS, portfolio = PORTFOLIO, approvedOverviews = APPROVED_OVERVIEWS } = {}) {
  const byId = new Map(projects.map((p) => [p.id, p]));
  for (const c of chunks) {
    const where = `${c.id} (${c.sourcePath})`;
    if (c.projectId === GENERAL.id) {
      const file = c.sourcePath.replace(/^portfolio-rag\/corpus\/overview\//, '');
      if (file === c.sourcePath || !approvedOverviews.includes(file)) throw new Error(`${where}: not an approved overview`);
    } else if (c.sourcePath.startsWith(`${portfolio.repo}/${portfolio.page}#`)) {
      if (c.type !== 'overview') throw new Error(`${where}: portfolio content must be an overview`);
    } else {
      const project = byId.get(c.projectId);
      if (!project) throw new Error(`${where}: unknown project`);
      const repo = project.repo ?? 'portfolio-rag';
      const inRepo = c.sourcePath.startsWith(`${repo}/`) ? c.sourcePath.slice(repo.length + 1) : null;
      if (inRepo === null || !checkPath(inRepo, project.include).allowed) throw new Error(`${where}: path not allowed`);
    }
    const secrets = findSecrets(c.text);
    if (secrets.length > 0) throw new Error(`${where}: looks like it contains a credential (${secrets.join(', ')})`);
  }
}

/** Adds each chunk's passage key (see src/passages.js). */
export const withKeys = (chunks) => Promise.all(chunks.map(async (c) => ({ ...c, key: await passageKey(c) })));

/** Writes one file per passage, replacing those of an earlier build. */
export async function writePassages(chunks, dir) {
  await fs.rm(dir, { recursive: true, force: true });
  await fs.mkdir(dir, { recursive: true });
  await Promise.all(chunks.map((c) => fs.writeFile(path.join(dir, `${c.key}.json`), JSON.stringify(passageOf(c)))));
}

/**
 * @param {object[]} chunks
 * @param {Float32Array[]} vectors
 * @param {object} model
 * @param {object} chunking
 */
export function createIndex(chunks, vectors, model, chunking) {
  if (chunks.length !== vectors.length) throw new Error('Every chunk needs exactly one vector');
  return {
    model: model.id,
    modelVersion: model.revision,
    dimension: model.dimension,
    pooling: model.pooling,
    dtype: model.dtype,
    queryPrefix: model.queryPrefix,
    chunkSize: chunking.maxTokens,
    overlap: chunking.overlap,
    builtAt: new Date().toISOString(),
    count: chunks.length,
    format: INDEX_FORMAT,
    chunks: chunks.map((c) => Object.fromEntries(PUBLISHED_FIELDS.map((k) => [k, c[k]]))),
    vectors: encodeVectors(vectors),
  };
}

/**
 * @param {object} [options]
 * @param {boolean} [options.fetch] fetch sources first (false reuses .cache/sources)
 * @param {object} [options.model]
 * @param {object} [options.chunking]
 * @param {string} [options.out] output file
 */
export async function buildIndex({
  fetch = true,
  model = MODEL,
  chunking = CHUNKING,
  out = path.join(REPO_ROOT, 'dist', 'vectors.json'),
} = {}) {
  if (chunking.maxTokens >= model.maxInputTokens) {
    throw new Error(`Chunk size ${chunking.maxTokens} must stay below ${model.id}'s ${model.maxInputTokens}-token input limit`);
  }
  const { env, pipeline } = await import('@huggingface/transformers');
  env.cacheDir = path.join(REPO_ROOT, '.cache', 'models');
  const { loadTokenizer } = await import('./lib/tokenizer.js');

  if (fetch) await fetchSources();
  const documents = await normalize();
  const chunks = await withKeys(chunkDocuments(documents, await loadTokenizer(model), chunking));
  assertPublishable(chunks);

  const embedder = await createEmbedder(pipeline, model);
  const vectors = await embedder.embedPassages(chunks.map(embeddingText));
  const index = createIndex(chunks, vectors, model, chunking);

  const json = JSON.stringify(index);
  await fs.mkdir(path.dirname(out), { recursive: true });
  await fs.writeFile(out, json);
  await writePassages(chunks, path.join(path.dirname(out), 'passages'));
  return { index, bytes: Buffer.byteLength(json), gzipBytes: gzipSync(json).length, out };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const started = Date.now();
  buildIndex({ fetch: !process.argv.includes('--no-fetch') })
    .then(({ index, bytes, gzipBytes, out }) => {
      const kb = (n) => `${(n / 1024).toFixed(0)} KB`;
      console.log(`${index.count} chunks embedded with ${index.model}@${index.modelVersion.slice(0, 7)}`);
      console.log(`${path.relative(REPO_ROOT, out)}: ${kb(bytes)} (${kb(gzipBytes)} gzipped) in ${((Date.now() - started) / 1000).toFixed(0)} s`);
    })
    .catch((err) => {
      console.error(err.message);
      process.exit(1);
    });
}
