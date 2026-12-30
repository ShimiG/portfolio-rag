/**
 * Retrieval evaluation.
 *
 * For every question in eval/questions.json, embeds the question, ranks all
 * chunks, and checks where the first expected chunk lands. Expected chunks
 * are named by project and section rather than chunk id, so the questions
 * survive re-chunking.
 *
 * Metrics:
 * - recall@k: share of answerable questions with at least one expected chunk
 *   in the top k results.
 * - MRR: mean of 1 / rank of the first expected chunk (0 if not in the top 10).
 * - Threshold behaviour: a false "not found" is an answerable question whose
 *   best score is below the threshold; a false match is a question nothing
 *   answers whose best score reaches it.
 *
 * Usage:
 *   node eval/run-eval.js                      current config.js settings
 *   node eval/run-eval.js --model minilm --chunk 200 --overlap 0.1
 *   node eval/run-eval.js --sweep              compare models, sizes, overlaps
 *   node eval/run-eval.js --focus none         project focus: filter, boost or none
 *   node eval/run-eval.js --topic-boost 0      without the topic model
 *   node eval/run-eval.js --min-recall 0.8     exit 1 if recall@5 drops below
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { MODEL, MODELS, CHUNKING, RETRIEVAL, PROJECTS, TOPICS } from '../config.js';
import { createRetriever } from '../src/retriever.js';
import { createTopicModel } from '../src/topic-model.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MRR_DEPTH = 10;
const KS = [1, 3, 5, RETRIEVAL.answerK];

/**
 * True when a chunk matches one expected target. Every field the target
 * names must match; a section matches itself and its subsections.
 */
export function matches(chunk, target) {
  if (target.projectId && chunk.projectId !== target.projectId) return false;
  if (target.type && chunk.type !== target.type) return false;
  if (target.sourcePathPrefix && !chunk.sourcePath.startsWith(target.sourcePathPrefix)) return false;
  if (target.section && chunk.section !== target.section && !chunk.section.startsWith(`${target.section} > `)) {
    return false;
  }
  return true;
}

/**
 * Scores one retriever result list against a question.
 * @param {object} question
 * @param {{ chunk: object, score: number }[]} results best first
 * @returns {{ rank: number | null, best: number }} rank of the first expected chunk (1-based), best score
 */
export function judge(question, results) {
  const best = results.length > 0 ? results[0].score : -1;
  const pos = results.findIndex((r) => question.expected.some((t) => matches(r.chunk, t)));
  return { rank: pos === -1 ? null : pos + 1, best };
}

/**
 * Aggregates per-question results into the report metrics.
 * @param {{ question: object, rank: number | null, best: number }[]} results
 * @param {number} threshold
 */
export function summarize(results, threshold) {
  const answerable = results.filter((r) => r.question.expected.length > 0);
  const negatives = results.filter((r) => r.question.expected.length === 0);
  const recall = Object.fromEntries(
    KS.map((k) => [k, answerable.filter((r) => r.rank !== null && r.rank <= k).length / (answerable.length || 1)]),
  );
  const mrr = answerable.reduce((s, r) => s + (r.rank ? 1 / r.rank : 0), 0) / (answerable.length || 1);
  const falseNotFound = answerable.filter((r) => r.best < threshold);
  const falseMatch = negatives.filter((r) => r.best >= threshold);
  return { answerable: answerable.length, negatives: negatives.length, recall, mrr, falseNotFound, falseMatch };
}

/** Picks the threshold that makes the fewest wrong found / not-found calls. */
export function bestThreshold(results) {
  let best = null;
  for (let t = 0.3; t <= 0.9001; t += 0.01) {
    const s = summarize(results, t);
    const errors = s.falseNotFound.length + s.falseMatch.length;
    // On a tie, prefer the higher threshold: showing "not found" is safer
    // than showing an unrelated passage as if it answered the question.
    if (!best || errors <= best.errors) best = { threshold: Number(t.toFixed(2)), errors };
  }
  return best;
}

async function loadQuestions() {
  const { questions } = JSON.parse(await fs.readFile(path.join(REPO_ROOT, 'eval', 'questions.json'), 'utf8'));
  return questions;
}

const embedders = new Map();
async function embedderFor(model) {
  if (!embedders.has(model.id)) {
    const { pipeline, env } = await import('@huggingface/transformers');
    env.cacheDir = path.join(REPO_ROOT, '.cache', 'models');
    const { createEmbedder } = await import('../src/embedder.js');
    embedders.set(model.id, await createEmbedder(pipeline, model));
  }
  return embedders.get(model.id);
}

/**
 * Builds the index for one setting from the fetched sources. Always rebuilt,
 * so results never come from an index of older documents.
 */
async function indexFor(modelKey, chunking) {
  const model = MODELS[modelKey];
  const out = path.join(REPO_ROOT, '.cache', 'eval', `${modelKey}-${chunking.maxTokens}-${chunking.overlap}.json`);
  const { buildIndex } = await import('../scripts/build-index.js');
  const { index } = await buildIndex({ fetch: false, model, chunking, out });
  return { model, index };
}

/** The model from `npm run train:topics`. It only fits the embedding model it was trained with. */
async function topicModelFor(embedder) {
  if (embedder.model !== MODEL) return null;
  const file = path.join(REPO_ROOT, 'dist', 'topics.json');
  const json = await fs.readFile(file, 'utf8').catch(() => {
    throw new Error('dist/topics.json is missing. Run npm run train:topics first.');
  });
  return createTopicModel({ trained: JSON.parse(json), embedder, projects: PROJECTS });
}

/**
 * Runs every scored question through the same retriever the browser uses,
 * so project focus and duplicate collapsing are part of what is measured.
 */
export async function evaluate(modelKey, chunking, questions, settings = RETRIEVAL) {
  return evaluateIndex(await indexFor(modelKey, chunking), questions, settings);
}

/** The same for an index that is already built, to compare search settings. */
async function evaluateIndex({ model, index }, questions, settings) {
  const embedder = await embedderFor(model);
  const retriever = createRetriever({ index, embedder, projects: PROJECTS, settings, topicModel: await topicModelFor(embedder), topics: TOPICS });
  const results = [];
  for (const question of questions.filter((q) => !q.pending)) {
    const { results: ranked } = await retriever.retrieve(question.question, { k: MRR_DEPTH });
    results.push({ question, ...judge(question, ranked), top: ranked[0]?.chunk });
  }
  return { results, chunks: index.count, bytes: JSON.stringify(index).length };
}

const pct = (x) => `${(x * 100).toFixed(0)}%`;

function printReport(label, { results, chunks }, threshold, questions) {
  const s = summarize(results, threshold);
  console.log(`\n${label}: ${chunks} chunks`);
  console.log(`  recall@1 ${pct(s.recall[1])}  recall@3 ${pct(s.recall[3])}  recall@5 ${pct(s.recall[5])}  recall@${RETRIEVAL.answerK} ${pct(s.recall[RETRIEVAL.answerK])}  MRR ${s.mrr.toFixed(3)}  (${s.answerable} answerable questions)`);
  console.log(`  threshold ${threshold}: ${s.falseNotFound.length} false "not found", ${s.falseMatch.length} false matches (of ${s.negatives} unanswerable)`);
  const best = bestThreshold(results);
  console.log(`  best threshold for this setting: ${best.threshold} (${best.errors} wrong calls)`);

  const projects = [...new Set(results.map((r) => r.question.project).filter(Boolean))];
  for (const p of [...projects, null]) {
    const subset = results.filter((r) => r.question.project === p && r.question.expected.length > 0);
    if (subset.length === 0) continue;
    const ps = summarize(subset, threshold);
    console.log(`    ${(p ?? 'general').padEnd(18)} recall@5 ${pct(ps.recall[5]).padStart(4)}  MRR ${ps.mrr.toFixed(2)}  (${subset.length})`);
  }
  const misses = results.filter((r) => r.question.expected.length > 0 && (r.rank === null || r.rank > 5));
  for (const m of misses) console.log(`  miss: ${m.question.id} -> got "${m.top.projectName} - ${m.top.section}" (${m.best.toFixed(3)})`);
  for (const m of s.falseMatch) console.log(`  false match: ${m.question.id} (${m.best.toFixed(3)}) -> "${m.top.projectName} - ${m.top.section}"`);
  for (const m of s.falseNotFound) console.log(`  false not found: ${m.question.id} (${m.best.toFixed(3)})`);
  const pending = questions.filter((q) => q.pending);
  if (pending.length) console.log(`  not scored (pending): ${pending.map((q) => q.id).join(', ')}`);
  return s;
}

async function main() {
  const { values } = parseArgs({
    options: {
      model: { type: 'string' },
      chunk: { type: 'string' },
      overlap: { type: 'string' },
      threshold: { type: 'string' },
      sweep: { type: 'boolean' },
      'min-recall': { type: 'string' },
      focus: { type: 'string' },
      'topic-boost': { type: 'string' },
    },
  });
  const questions = await loadQuestions();
  const defaultKey = Object.keys(MODELS).find((k) => MODELS[k] === MODEL);

  if (values.sweep) {
    const grid = [
      ['bge-small', [200, 320, 400], [0.1, 0.2]],
      ['minilm', [128, 200, 240], [0.1, 0.2]],
    ];
    const rows = [];
    for (const [key, sizes, overlaps] of grid) {
      for (const maxTokens of sizes) {
        for (const overlap of overlaps) {
          const run = await evaluate(key, { maxTokens, overlap }, questions);
          const best = bestThreshold(run.results);
          const s = summarize(run.results, best.threshold);
          rows.push({ key, maxTokens, overlap, chunks: run.chunks, kb: Math.round(run.bytes / 1024), ...s, best });
          console.error(`done ${key} ${maxTokens} ${overlap}`);
        }
      }
    }
    console.log('| Model | Chunk size | Overlap | Chunks | Index KB | recall@1 | recall@3 | recall@5 | MRR | Best threshold | Wrong calls at it |');
    console.log('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
    for (const r of rows) {
      console.log(`| ${r.key} | ${r.maxTokens} | ${r.overlap} | ${r.chunks} | ${r.kb} | ${pct(r.recall[1])} | ${pct(r.recall[3])} | ${pct(r.recall[5])} | ${r.mrr.toFixed(3)} | ${r.best.threshold} | ${r.best.errors} |`);
    }
    return;
  }

  const key = values.model ?? defaultKey;
  const chunking = {
    maxTokens: values.chunk ? Number(values.chunk) : CHUNKING.maxTokens,
    overlap: values.overlap ? Number(values.overlap) : CHUNKING.overlap,
  };
  const threshold = values.threshold ? Number(values.threshold) : RETRIEVAL.threshold;
  const settings = { ...RETRIEVAL, threshold, projectFocus: values.focus ?? RETRIEVAL.projectFocus, topicBoost: Number(values['topic-boost'] ?? RETRIEVAL.topicBoost) };
  const built = await indexFor(key, chunking);
  const run = await evaluateIndex(built, questions, settings);
  const s = printReport(`${key}, chunk ${chunking.maxTokens}, overlap ${chunking.overlap}, focus ${settings.projectFocus}`, run, threshold, questions);
  if (settings.topicBoost > 0) {
    // Shows on every build whether the topic model still helps.
    const without = summarize((await evaluateIndex(built, questions, { ...settings, topicBoost: 0 })).results, threshold);
    console.log(`  without the topic model: ${KS.map((k) => `recall@${k} ${pct(without.recall[k])}`).join('  ')}  MRR ${without.mrr.toFixed(3)}`);
  }
  if (values['min-recall'] && s.recall[5] < Number(values['min-recall'])) {
    console.error(`recall@5 ${pct(s.recall[5])} is below the agreed minimum ${pct(Number(values['min-recall']))}`);
    process.exit(1);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
