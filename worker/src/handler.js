/**
 * POST /ask  { "question": "...", "passages": ["<key>", ...], "previous": ["..."] }
 *
 * The browser has already searched, and sends the keys of the best passages.
 * Their text is loaded from the published site, never taken from the request,
 * so the service only ever works on Shimi's own documents.
 *
 * Every reply is JSON with a `status`; "answer" carries an answer. The chat shows passages for any status
 * other than an answer, so a failure here never leaves a visitor with nothing.
 *
 * GET /stats is Shimi's private statistics page (see stats.js).
 */
import { PROJECTS } from '../../config.js';
import { createProjectMatcher } from '../../src/project-focus.js';
import { answer } from './answer.js';
import { readQuestion } from './request.js';
import { handleStats } from './stats.js';

const findProjects = createProjectMatcher(PROJECTS);
const PASSAGE_TIMEOUT_MS = 3000;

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
 * @param {{ ALLOWED_ORIGIN: string, SITE: string, STATS_PASSWORD?: string }} env
 * @param {object} services
 * @param {{ admit: (visitor: string) => Promise<string>, record: (entry: object) => Promise<void>, stats: (days: number) => Promise<object> }} services.usage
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
  if (pathname !== '/ask') return reply(404, { status: 'not-found' });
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

  const input = await readQuestion(request);
  if (!input) return reply(400, { status: 'bad-request' });

  const decision = await usage.admit(request.headers.get('cf-connecting-ip') ?? 'unknown');
  if (decision !== 'ok') return reply(429, { status: decision });

  const passages = await loadPassages(input.passages, env.SITE, fetchFn);
  const { reply: result, ...cost } = passages.length > 0 ? await answer({ ...input, passages }, ai) : { reply: null };
  const outcome = result?.outcome ?? (passages.length > 0 ? 'model-failed' : 'no-passages');

  // A failed record must not cost the visitor the reply.
  const entry = { outcome, projects: findProjects(input.question), topic: input.topic, ms: Date.now() - started, test: input.test, ...cost };
  // The only case in which a question's text is kept (see unansweredDays).
  if (outcome === 'not-covered' && !input.test) entry.question = input.question;
  waitUntil(usage.record(entry).catch((err) => console.error('usage not recorded', err)));

  if (!result) return reply(200, { status: outcome });
  const sources = result.used.map((i) => {
    const { key, projectName, section, sourceUrl } = passages[i];
    return { key, projectName, section, sourceUrl };
  });
  return reply(200, { status: 'answer', outcome, answer: result.answer, sources });
}
