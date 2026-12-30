/**
 * Asks the answer service (worker/) for a written answer, and prepares the
 * answer for display. Without a usable reply the chat shows passages instead.
 */

/**
 * Longer than the service's own limits: three tries of 5 seconds (7 for Hebrew),
 * after up to 6 seconds for loading the passages.
 */
const TIMEOUT_MS = 28_000;
/** Two tries of 5 seconds. */
const TRANSLATE_TIMEOUT_MS = 11_000;

/** The only address outside the project sites that an answer may link to. */
const LINKEDIN = 'https://www.linkedin.com/in/shimi-goldshlak/';

/**
 * @param {string} service address of the answer service
 * @param {string} question in Hebrew
 * @param {typeof fetch} [fetchFn]
 * @returns {Promise<{ status: string, english?: string }>} `status` is "ok", or says why there is no translation. Never throws.
 */
export async function translateQuestion(service, question, fetchFn = fetch) {
  try {
    const res = await fetchFn(new URL('/translate', service), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ question }),
      signal: AbortSignal.timeout(TRANSLATE_TIMEOUT_MS),
    });
    const { status, english } = await res.json();
    if (status === 'ok' && typeof english === 'string') return { status, english };
    return { status: typeof status === 'string' && status !== 'ok' ? status : 'unreachable' };
  } catch {
    return { status: 'unreachable' };
  }
}

/**
 * @param {string} service address of the answer service
 * @param {{ question: string, english?: string, chunks: { key: string }[], previous: string[], about?: string[], topic?: string | null }} input
 * @param {typeof fetch} [fetchFn]
 * @returns {Promise<{ status: string, outcome?: string, answer?: string, sources?: object[], suggestion?: string }>}
 *   the service's reply; `status` is "answer", or says why there is none. Never throws.
 */
export async function askService(service, { question, english, chunks, previous, about = [], topic }, fetchFn = fetch) {
  try {
    const res = await fetchFn(new URL('/ask', service), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ question, english, passages: chunks.map((c) => c.key), previous, about, topic }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const reply = await res.json();
    if (typeof reply?.status !== 'string') return { status: 'unreachable' };
    if (reply.status === 'answer' && !(typeof reply.answer === 'string' && Array.isArray(reply.sources))) return { status: 'unreachable' };
    return reply;
  } catch {
    // Offline, blocked, too slow, or not JSON.
    return { status: 'unreachable' };
  }
}

/**
 * Splits an answer into text, source marks and the LinkedIn link. Any other
 * address stays plain text, so an answer cannot send a visitor elsewhere.
 *
 * @param {string} answer
 * @param {number} sourceCount
 * @returns {({ text: string } | { source: number } | { link: string })[]} `source` counts from 1
 */
export function answerParts(answer, sourceCount) {
  const parts = [];
  for (const piece of answer.split(/(\s*\[\d+\]|https:\/\/www\.linkedin\.com\/in\/shimi-goldshlak\/?)/)) {
    const mark = /^\s*\[(\d+)\]$/.exec(piece);
    if (mark) {
      const n = Number(mark[1]);
      if (n >= 1 && n <= sourceCount) parts.push({ source: n });
    } else if (LINKEDIN.startsWith(piece) && piece.startsWith('https://')) parts.push({ link: LINKEDIN });
    else if (piece !== '') parts.push({ text: piece });
  }
  return parts;
}
