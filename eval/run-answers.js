/**
 * Answer test: asks the deployed answer service every test question, the way
 * the chat will, and writes a report to read.
 *
 * The script checks what a program can check: that a reply came, that its
 * outcome is acceptable, and that a factual answer cites an expected passage.
 * Whether an answer is true has to be judged by reading the report.
 *
 * It searches the published index, because the service can only load passages
 * that are on the site. It keeps to the service's limit per visitor, so a full
 * run takes about nine minutes and a good part of a day's free allowance.
 *
 * Usage:
 *   node eval/run-answers.js --service https://<name>.workers.dev --model gemma
 *   node eval/run-answers.js --service ... --only hello,none-6
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { MODEL, PROJECTS, TOPICS, RETRIEVAL } from '../config.js';
import { isHebrew } from '../src/language.js';
import { createRetriever } from '../src/retriever.js';
import { createTopicModel } from '../src/topic-model.js';
import { LIMITS } from '../worker/src/limits.js';
import { matches } from './run-eval.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ORIGIN = 'https://shimig.github.io';
const INDEX = `${ORIGIN}/portfolio-rag/vectors.json`;
const TOPIC_MODEL = `${ORIGIN}/portfolio-rag/topics.json`;
const PAUSE_MS = Math.ceil(60_000 / LIMITS.perMinute) + 500;
const FACTUAL = ['answered', 'partial'];

/** Questions nothing in the documents answers, by what they are about. */
const UNANSWERABLE = { 'none-1': 'off-topic', 'none-2': 'off-topic', 'none-3': 'off-topic', 'none-4': 'not-covered', 'none-5': 'not-covered', 'none-6': 'not-covered' };
/** The documents say that these are not published, which counts either way. */
const DECLINED = new Set(['about-phone', 'about-salary', 'about-google']);

/** Gives a retrieval question the outcomes that are acceptable for it. */
export function withOutcomes(question) {
  if (question.outcomes) return question;
  if (question.expected.length === 0) return { ...question, outcomes: [UNANSWERABLE[question.id] ?? 'not-covered'] };
  return { ...question, outcomes: DECLINED.has(question.id) ? [...FACTUAL, 'not-covered'] : FACTUAL };
}

/**
 * @param {object} question with `outcomes`, and `expected` when it has known passages
 * @param {object} reply the service's JSON
 * @param {object[]} sent chunks whose keys were sent
 * @returns {string[]} what is wrong; empty when all checks pass
 */
export function problems(question, reply, sent) {
  if (reply.status !== 'answer') return [`no answer: ${reply.status}`];
  const isExpected = (chunk) => question.expected.some((t) => matches(chunk, t));
  const hasExpected = (question.expected?.length ?? 0) > 0;
  // The search missed, so the honest reply is that it is not covered.
  if (hasExpected && !sent.some(isExpected)) return reply.outcome === 'not-covered' ? [] : ['passage not found by the search: check the answer'];

  const found = [];
  if (!question.outcomes.includes(reply.outcome)) found.push(`outcome ${reply.outcome}, expected ${question.outcomes.join(' or ')}`);
  if (/\bprovided (?:documents|documentation)|\bpassages?\b/i.test(reply.answer)) found.push('talks about its documents instead of to the visitor');
  if (reply.outcome === 'not-covered' && !reply.suggestion) found.push('suggests nothing to ask next');
  if (isHebrew(question.question) !== isHebrew(reply.answer)) found.push('answers in another language');
  if (question.live && !reply.sources.some((s) => s.live)) found.push('cites nothing live from GitHub');
  if (hasExpected && FACTUAL.includes(reply.outcome)) {
    const cited = sent.filter((c) => reply.sources.some((s) => s.key === c.key));
    if (!cited.some(isExpected)) found.push('cites none of the expected passages: check the answer');
  }
  return found;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function post(service, path, body) {
  const started = Date.now();
  const res = await fetch(new URL(path, service), {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGIN },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(40_000),
  });
  return { reply: await res.json(), ms: Date.now() - started };
}

function report(rows, model) {
  const good = rows.filter((r) => r.problems.length === 0).length;
  const times = rows.map((r) => r.ms).sort((a, b) => a - b);
  const lines = [
    `# Answer test: ${model ?? 'live setup, with retry and backup'}`,
    '',
    `${good} of ${rows.length} replies pass the automatic checks. Median time ${times[Math.floor(times.length / 2)]} ms, slowest ${times.at(-1)} ms.`,
  ];
  for (const r of [...rows].sort((a, b) => b.problems.length - a.problems.length)) {
    lines.push('', `## ${r.id}: ${r.question}`, '');
    if (r.english) lines.push(`Translated: ${r.english}`, '');
    if (r.previous) lines.push(`Earlier: ${r.previous.join(' / ')}`, '');
    for (const p of r.problems) lines.push(`**Check: ${p}**`, '');
    lines.push(`_${r.reply.outcome ?? r.reply.status}, ${r.ms} ms_`, '', r.reply.answer ?? '(no answer)');
    if (r.reply.suggestion) lines.push('', `Suggests: ${r.reply.suggestion}`);
    for (const [i, s] of (r.reply.sources ?? []).entries()) lines.push(`${i === 0 ? '\n' : ''}- [${i + 1}] ${s.projectName} - ${s.section}${s.live ? ' (live)' : ''}`);
  }
  return `${lines.join('\n')}\n`;
}

async function readQuestions(file) {
  return JSON.parse(await fs.readFile(path.join(REPO_ROOT, 'eval', file), 'utf8')).questions;
}

async function main() {
  const { values } = parseArgs({ options: { service: { type: 'string' }, model: { type: 'string' }, only: { type: 'string' } } });
  if (!values.service) throw new Error('Give the address of the answer service with --service');

  const all = [...(await readQuestions('questions.json')).filter((q) => !q.pending), ...(await readQuestions('answer-questions.json'))];
  const only = values.only?.split(',');
  const questions = all.filter((q) => !only || only.includes(q.id)).map(withOutcomes);

  const { pipeline, env } = await import('@huggingface/transformers');
  env.cacheDir = path.join(REPO_ROOT, '.cache', 'models');
  const { createEmbedder } = await import('../src/embedder.js');
  const index = await (await fetch(INDEX)).json();
  const embedder = await createEmbedder(pipeline, MODEL);
  const topicModel = createTopicModel({ trained: await (await fetch(TOPIC_MODEL)).json(), embedder, projects: PROJECTS });
  const retriever = createRetriever({ index, embedder, projects: PROJECTS, settings: RETRIEVAL, topicModel, topics: TOPICS });

  const rows = [];
  for (const q of questions) {
    if (rows.length > 0) await sleep(PAUSE_MS);
    let english;
    if (isHebrew(q.question)) {
      ({ english } = (await post(values.service, '/translate', { question: q.question })).reply);
      await sleep(PAUSE_MS); // counts as a question in the limit per minute
    }
    const { results, topic } = await retriever.retrieve(english ?? q.question, { k: RETRIEVAL.answerK, previous: q.previous, about: q.previous?.map((_, i) => (i === q.previous.length - 1 ? (q.about ?? []) : [])) });
    const sent = results.map((r) => r.chunk);
    const { reply, ms } = await post(values.service, '/ask', { question: q.question, english, passages: sent.map((c) => c.key), previous: q.previous, about: q.about, topic, model: values.model, test: true });
    if (reply.status === 'daily-limit') {
      console.error(`The daily limit was reached after ${rows.length} questions.`);
      break;
    }
    const row = { ...q, english, reply, ms, problems: problems(q, reply, sent) };
    rows.push(row);
    console.log(`${row.problems.length === 0 ? 'ok   ' : 'CHECK'} ${q.id} (${reply.outcome ?? reply.status}, ${ms} ms) ${row.problems.join('; ')}`);
  }
  if (rows.length === 0) throw new Error('No question was asked');

  const out = path.join(REPO_ROOT, '.cache', 'answers', `${values.model ?? 'default'}.md`);
  await fs.mkdir(path.dirname(out), { recursive: true });
  await fs.writeFile(out, report(rows, values.model));
  console.log(`${rows.filter((r) => r.problems.length === 0).length} of ${rows.length} pass the automatic checks. Read the answers in ${path.relative(REPO_ROOT, out)}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
