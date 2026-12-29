/**
 * GET /stats: the private statistics page. Only somebody who knows the
 * STATS_PASSWORD secret can open it. The password is set in the Cloudflare
 * dashboard and is never in this repository.
 */
import { renderStats } from './stats-page.js';

/** A long random password cannot be guessed, so attempts need no limit. */
const MIN_PASSWORD = 20;
export const RANGES = [7, 30, 90];
const DEFAULT_RANGE = 30;

const HEADERS = {
  'cache-control': 'no-store',
  'x-robots-tag': 'noindex',
  'referrer-policy': 'no-referrer',
  // No scripts at all: the page shows text that strangers typed.
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};

const text = (status, message, headers = {}) => new Response(message, { status, headers: { ...HEADERS, 'content-type': 'text/plain; charset=utf-8', ...headers } });

async function digest(value) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(hash)).join();
}

/** The password of a Basic login. The user name is not checked. */
function sentPassword(request) {
  const [, encoded] = /^Basic ([A-Za-z0-9+/=]+)$/i.exec(request.headers.get('authorization') ?? '') ?? [];
  if (!encoded) return null;
  try {
    const login = new TextDecoder().decode(Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0)));
    return login.includes(':') ? login.slice(login.indexOf(':') + 1) : null;
  } catch {
    return null;
  }
}

/**
 * @param {Request} request
 * @param {{ STATS_PASSWORD?: string }} env
 * @param {{ stats: (days: number) => Promise<object> }} usage
 */
export async function handleStats(request, env, usage) {
  if (request.method !== 'GET') return text(405, 'Method not allowed');
  const password = env.STATS_PASSWORD ?? '';
  // Closed until a good password is set, never open by accident.
  if (password.length < MIN_PASSWORD) return text(503, `The statistics page is off. Set the secret STATS_PASSWORD to at least ${MIN_PASSWORD} characters.`);

  const sent = sentPassword(request);
  // Digests are compared, so the time taken says nothing about the password.
  if (sent === null || (await digest(sent)) !== (await digest(password))) {
    return text(401, 'Password needed', { 'www-authenticate': 'Basic realm="Chatbot statistics", charset="UTF-8"' });
  }

  const asked = Number(new URL(request.url).searchParams.get('days'));
  const days = RANGES.includes(asked) ? asked : DEFAULT_RANGE;
  return new Response(renderStats(await usage.stats(days), RANGES), { headers: { ...HEADERS, 'content-type': 'text/html; charset=utf-8' } });
}
