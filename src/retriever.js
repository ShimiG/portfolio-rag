/**
 * Query-time retrieval, in the visitor's browser:
 * question -> embed -> score every chunk -> topic nudge -> project focus ->
 * collapse duplicates -> top k -> threshold.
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

/** Words that point back to something said before: "And does it use MCP?" */
const REFERS_BACK = /\b(?:it|its|this|that|they|their|them|the (?:project|app|tool))\b/i;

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
 * @param {{ classify: (q: string) => Promise<{ topic: string, probability: number }[]> } | null} [options.topicModel]
 *   see topic-model.js; without it the search works on similarity alone
 * @param {{ id: string, sections: string[] }[]} [options.topics] TOPICS in config.js
 */
export function createRetriever({ index, embedder, projects, settings, topicModel = null, topics = [] }) {
  assertCompatible(index, embedder.model);
  const vectors = decodeVectors(index.vectors, index.count, index.dimension);
  const findProjects = createProjectMatcher(projects);
  const nameOf = new Map(projects.map((p) => [p.id, p.name]));
  // Topic -> positions of the chunks in its sections.
  const chunksOf = new Map(topics.map((t) => [t.id, [...index.chunks.keys()].filter((i) => t.sections.includes(index.chunks[i].section))]));

  /** The project a follow-up question refers to: the last one the visitor named, or the answer was about. */
  function projectReferredTo(question, previous, about) {
    if (!REFERS_BACK.test(question)) return [];
    return previous.map((q, i) => (findProjects(q).length > 0 ? findProjects(q) : (about[i] ?? []))).findLast((found) => found.length > 0) ?? [];
  }

  /**
   * @param {string} question
   * @param {{ k?: number, previous?: string[], about?: string[][] }} [options] `previous`: the
   *   visitor's earlier questions, oldest first, to understand a follow-up;
   *   `about`: for each of them, the projects its answer was about
   * @returns {Promise<{ status: 'ok' | 'not-found' | 'empty' | 'too-long', focus: string[], topic: string | null, results: { chunk: object, score: number }[] }>}
   *   results are ordered best first; show them only when status is 'ok'.
   *   `topic` is the most likely one, `score` the plain similarity
   */
  async function retrieve(question, { k = settings.topK, previous = [], about = [] } = {}) {
    const q = question.trim();
    if (q === '') return { status: 'empty', focus: [], topic: null, results: [] };
    if (q.length > settings.maxQuestionLength) return { status: 'too-long', focus: [], topic: null, results: [] };

    const named = findProjects(q);
    const focus = named.length > 0 ? named : projectReferredTo(q, previous, about);
    // With a project named, "you" usually means "one" ("how do you install
    // Music Manager?"), so only questions without one are rewritten.
    let query = q;
    if (focus.length === 0) query = namePerson(q);
    // The search model cannot know what "it" is, so it is told.
    else if (named.length === 0) query = `${focus.map((id) => nameOf.get(id)).join(', ')}: ${q}`;
    const scores = scoreAll(await embedder.embedQuery(query), vectors, index.dimension);
    const inFocus = (i) => focus.includes(index.chunks[i].projectId) || ALWAYS_IN_FOCUS.has(index.chunks[i].projectId);
    const ranking = Float32Array.from(scores);
    // A nudge in proportion to how sure the model is, never a filter: a wrong
    // topic then costs a place or two, not the answer.
    const likely = topicModel ? await topicModel.classify(q) : [];
    for (const { topic, probability } of likely) {
      for (const i of chunksOf.get(topic) ?? []) ranking[i] += (settings.topicBoost ?? 0) * probability;
    }
    if (focus.length > 0 && settings.projectFocus === 'boost') {
      for (const i of ranking.keys()) if (inFocus(i)) ranking[i] += settings.focusBoost;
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
    return { status: best >= settings.threshold ? 'ok' : 'not-found', focus, topic: likely[0]?.topic ?? null, results };
  }

  return { retrieve };
}
