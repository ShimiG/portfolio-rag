/**
 * POST /ask  { "question": "...", "passages": ["<key>", ...], "previous": ["..."], "about": ["<project id>", ...] }
 *
 * The browser has already searched, and sends the keys of the best passages.
 * Their text is loaded from the published site, never taken from the request,
 * so the service only ever works on Shimi's own documents. A question about
 * recent activity also gets live data from GitHub (see live-activity.js).
 *
 * Every reply is JSON with a `status`; "answer" carries an answer. The chat shows passages for any status
 * other than an answer, so a failure here never leaves a visitor with nothing.
 *
 * POST /translate  { "question": "<Hebrew>" } gives the question in English, for
 * the browser to search with. It counts as a question in the limits, because it
 * uses the AI too.
 *
 * GET /stats is Shimi's private statistics page (see stats.js).
 */
import { PROJECTS } from '../../config.js';
import { createProjectMatcher } from '../../src/project-focus.js';
import { namePerson } from '../../src/person.js';
import { answer } from './answer.js';
import { BASICS } from './basics.js';
import { LIVE_TOPIC, recentActivity } from './live-activity.js';
import { readHebrewQuestion, readQuestion } from './request.js';
import { handleStats } from './stats.js';
import { translate } from './translate.js';

const findProjects = createProjectMatcher(PROJECTS);
const PASSAGE_TIMEOUT_MS = 3000;

const words = (text) => namePerson(text).toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];

/** True when every word of the suggestion is in one earlier question: the visitor just asked that. */
function alreadyAsked(suggestion, questions) {
  return questions.some((q) => words(suggestion).every((w) => words(q).includes(w)));
}

/** @returns {Promise<object[]>} the passages that exist, in the order asked for */
async function loadPassages(keys, site, fetchFn) {
  const loaded = await Promise.all(
    keys.map(async (key) => {
      // Twice, because the site sometimes fails for a moment.
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const res = await fetchFn(new URL(`passages/${key}.json`, site), { signal: AbortSignal.timeout(PASSAGE_TIMEOUT_MS) });
          if (res.ok) return { key, ...(await res.json()) };
          console.warn(`passage ${key}: ${res.status}`);
        } catch (err) {
          console.warn(`passage ${key}: ${err.message}`);
        }
      }
      return null;
    }),
  );
  return loaded.filter(Boolean);
}

/**
 * @param {Request} request
 * @param {{ ALLOWED_ORIGIN: string, SITE: string, STATS_PASSWORD?: string, GITHUB_MCP_TOKEN?: string }} env
 * @param {object} services
 * @param {{ admit: (visitor: string) => Promise<string>, record: (entry: object) => Promise<void>, stats: (days: number) => Promise<object>, recentLive: Function, keepLive: Function }} services.usage
 * @param {{ run: Function }} services.ai the Workers AI binding
 * @param {(promise: Promise<unknown>) => void} services.waitUntil keeps work going after the reply
 * @param {typeof fetch} [services.fetchFn]
 */
export async function handle(request, env, { usage, ai, waitUntil, fetchFn = fetch }) {
  const started = Date.now();
  const headers = { 'access-control-allow-origin': env.ALLOWED_ORIGIN, vary: 'origin' };
  const reply = (code, body) => Response.json(body, { status: code, headers: { ...headers, 'cache-control': 'no-store' } });

  const { pathname } = new URL(request.url);
  if (pathname === '/stats') return handleStats(request, env, usage);
  if (pathname !== '/ask' && pathname !== '/translate') return reply(404, { status: 'not-found' });
  // Stops other websites. A script can fake this header, which is why the
  // limits below exist.
  if (request.headers.get('origin') !== env.ALLOWED_ORIGIN) return reply(403, { status: 'forbidden' });
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: { ...headers, 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' },
    });
  }
  if (request.method !== 'POST') return reply(405, { status: 'bad-request' });

  const visitor = request.headers.get('cf-connecting-ip') ?? 'unknown';
  if (pathname === '/translate') {
    const question = await readHebrewQuestion(request);
    if (!question) return reply(400, { status: 'bad-request' });
    const allowed = await usage.admit(visitor);
    if (allowed !== 'ok') return reply(429, { status: allowed });
    const english = await translate(question, ai);
    return reply(200, english ? { status: 'ok', english } : { status: 'model-failed' });
  }

  const input = await readQuestion(request);
  if (!input) return reply(400, { status: 'bad-request' });

  const decision = await usage.admit(visitor);
  if (decision !== 'ok') return reply(429, { status: decision });

  const projects = findProjects(`${input.question} ${input.english ?? ''}`);
  const live = async () => {
    if (input.topic !== LIVE_TOPIC) return { status: null, passages: [] };
    // "And what changed lately?" is about the project of an earlier question.
    const about = [projects, input.about, ...input.previous.toReversed().map(findProjects)].find((ids) => ids.length > 0) ?? [];
    return recentActivity(about, { token: env.GITHUB_MCP_TOKEN, usage, fetchFn });
  };
  const [documents, activity] = await Promise.all([loadPassages(input.passages, env.SITE, fetchFn), live()]);
  // Live data first; the documents stay, and carry the answer without it.
  const found = [...activity.passages, ...documents];
  const passages = [...found, ...BASICS];
  const about = PROJECTS.filter((p) => input.about.includes(p.id)).map((p) => p.name);
  const { reply: result, ...cost } = found.length > 0 ? await answer({ ...input, passages, about, liveMissing: ['failed', 'off'].includes(activity.status) }, ai) : { reply: null };
  const outcome = result?.outcome ?? (found.length > 0 ? 'model-failed' : 'no-passages');

  // A failed record must not cost the visitor the reply.
  const entry = { outcome, projects, topic: input.topic, live: activity.status, ms: Date.now() - started, test: input.test, ...cost };
  // The only case in which a question's text is kept (see unansweredDays).
  if (outcome === 'not-covered' && !input.test) entry.question = input.question;
  waitUntil(usage.record(entry).catch((err) => console.error('usage not recorded', err)));

  if (!result) return reply(200, { status: outcome });
  const sources = result.used.map((i) => {
    const { key, projectName, section, sourceUrl, live: isLive } = passages[i];
    return { key, projectName, section, sourceUrl, ...(isLive && { live: true }) };
  });
  const offer = result.suggestion && !alreadyAsked(result.suggestion, [input.question, ...input.previous]);
  return reply(200, { status: 'answer', outcome, answer: result.answer, sources, ...(offer && { suggestion: result.suggestion }) });
}
