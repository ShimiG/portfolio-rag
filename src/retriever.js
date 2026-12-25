/**
 * Query-time retrieval, in the visitor's browser:
 * question -> embed -> score every chunk -> project focus -> collapse
 * duplicates -> top k -> threshold.
 *
 * `retrieve(question)` is the only thing the UI calls. A later version can
 * add an `answer(question, chunks)` step on top of it without changing it.
 */
import { decodeVectors } from './index-format.js';
import { scoreAll, topK } from './similarity.js';
import { createProjectMatcher } from './project-focus.js';
import { namePerson } from './person.js';

/** Projects whose chunks stay in a focused search: general work, such as how Shimi uses AI. */
const ALWAYS_IN_FOCUS = new Set(['general']);

/**
 * Throws unless the index was built with exactly the configured model.
 * Vectors from a different model, version or pooling live in a different
 * space: comparing them gives meaningless scores and no error, so this
 * check fails loudly instead.
 */
export function assertCompatible(index, model) {
  const expected = {
    model: model.id,
    modelVersion: model.revision,
    dimension: model.dimension,
    pooling: model.pooling,
    queryPrefix: model.queryPrefix,
  };
  const wrong = Object.entries(expected).filter(([k, v]) => index[k] !== v);
  if (wrong.length > 0) {
    const detail = wrong.map(([k, v]) => `${k}: index has ${JSON.stringify(index[k])}, retriever expects ${JSON.stringify(v)}`);
    throw new Error(`The search index does not match the configured model (${detail.join('; ')})`);
  }
}

/**
 * True when two results are the same passage twice: same project and
 * section, and one starts with text the other contains (neighbouring chunks
 * of one section share their overlap).
 */
export function isNearDuplicate(a, b) {
  if (a.projectId !== b.projectId || a.section !== b.section) return false;
  const probe = (x) => x.text.slice(0, 40);
  return a.text.includes(probe(b)) || b.text.includes(probe(a));
}

/**
 * @param {object} options
 * @param {object} options.index parsed vectors.json
 * @param {{ embedQuery: (q: string) => Promise<Float32Array>, model: object }} options.embedder
 * @param {object[]} options.projects entries of PROJECTS in config.js
 * @param {object} options.settings RETRIEVAL in config.js
 */
export function createRetriever({ index, embedder, projects, settings }) {
  assertCompatible(index, embedder.model);
  const vectors = decodeVectors(index.vectors, index.count, index.dimension);
  const findProjects = createProjectMatcher(projects);

  /**
   * @param {string} question
   * @param {{ k?: number }} [options]
   * @returns {Promise<{ status: 'ok' | 'not-found' | 'empty' | 'too-long', focus: string[], results: { chunk: object, score: number }[] }>}
   *   results are ordered best first; show them only when status is 'ok'
   */
  async function retrieve(question, { k = settings.topK } = {}) {
    const q = question.trim();
    if (q === '') return { status: 'empty', focus: [], results: [] };
    if (q.length > settings.maxQuestionLength) return { status: 'too-long', focus: [], results: [] };

    const focus = findProjects(q);
    // With a project named, "you" usually means "one" ("how do you install
    // Music Manager?"), so only questions without one are rewritten.
    const query = focus.length > 0 ? q : namePerson(q);
    const scores = scoreAll(await embedder.embedQuery(query), vectors, index.dimension);
    const inFocus = (i) => focus.includes(index.chunks[i].projectId) || ALWAYS_IN_FOCUS.has(index.chunks[i].projectId);
    let ranking = scores;
    if (focus.length > 0 && settings.projectFocus === 'boost') {
      ranking = scores.map((s, i) => (inFocus(i) ? s + settings.focusBoost : s));
    }
    let candidates = topK(ranking, index.count);
    if (focus.length > 0 && settings.projectFocus === 'filter') candidates = candidates.filter(inFocus);

    const results = [];
    for (const i of candidates) {
      const chunk = index.chunks[i];
      if (results.some((r) => isNearDuplicate(r.chunk, chunk))) continue;
      results.push({ chunk, score: scores[i] });
      if (results.length === k) break;
    }

    // The honest "I don't know": when even the best passage is not close
    // enough, the UI shows a not-found message instead of the results.
    // Results are still returned, for the eval and for debugging.
    const best = results.length > 0 ? Math.max(...results.map((r) => r.score)) : -1;
    return { status: best >= settings.threshold ? 'ok' : 'not-found', focus, results };
  }

  return { retrieve };
}
