/**
 * POST /ask  { "question": "...", "passages": ["<key>", ...] }
 *
 * The browser has already searched, and sends the keys of the best passages.
 * Their text is loaded from the published site, never taken from the request,
 * so the service only ever works on Shimi's own documents.
 *
 * Every reply is JSON with a `status`. The chat shows passages for any status
 * other than an answer, so a failure here never leaves a visitor with nothing.
 */
import { PROJECTS } from '../../config.js';
import { createProjectMatcher } from '../../src/project-focus.js';
import { readQuestion } from './request.js';

const findProjects = createProjectMatcher(PROJECTS);
const PASSAGE_TIMEOUT_MS = 3000;

/** @returns {Promise<object[]>} the passages that exist, in the order asked for */
async function loadPassages(keys, site, fetchFn) {
  const loaded = await Promise.all(
    keys.map(async (key) => {
      try {
        const res = await fetchFn(new URL(`passages/${key}.json`, site), { signal: AbortSignal.timeout(PASSAGE_TIMEOUT_MS) });
        return res.ok ? { key, ...(await res.json()) } : null;
      } catch {
        return null;
      }
    }),
  );
  return loaded.filter(Boolean);
}

/**
 * @param {Request} request
 * @param {{ ALLOWED_ORIGIN: string, SITE: string }} env
 * @param {object} services
 * @param {{ admit: (visitor: string) => Promise<string>, record: (entry: object) => Promise<void> }} services.usage
 * @param {(promise: Promise<unknown>) => void} services.waitUntil keeps work going after the reply
 * @param {typeof fetch} [services.fetchFn]
 */
export async function handle(request, env, { usage, waitUntil, fetchFn = fetch }) {
  const started = Date.now();
  const headers = { 'access-control-allow-origin': env.ALLOWED_ORIGIN, vary: 'origin' };
  const reply = (code, body) => Response.json(body, { status: code, headers: { ...headers, 'cache-control': 'no-store' } });

  if (new URL(request.url).pathname !== '/ask') return reply(404, { status: 'not-found' });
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
  // Without a model there is no answer yet; the next step adds it here.
  const outcome = passages.length === 0 ? 'no-passages' : 'no-model';
  const sources = passages.map(({ key, projectName, section, sourceUrl }) => ({ key, projectName, section, sourceUrl }));

  // A failed record must not cost the visitor the reply.
  const entry = { outcome, projects: findProjects(input.question), ms: Date.now() - started };
  waitUntil(usage.record(entry).catch((err) => console.error('usage not recorded', err)));
  return reply(200, { status: outcome, sources });
}
