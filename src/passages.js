/**
 * One small public file per passage, passages/<key>.json, for the answer
 * service in worker/. It loads the few passages it needs by key instead of
 * the whole index, which would use too much of its processing time.
 */

/** What the answer service needs of a chunk. */
const FIELDS = ['projectId', 'projectName', 'section', 'sourceUrl', 'text'];

/** @param {object} chunk */
export const passageOf = (chunk) => Object.fromEntries(FIELDS.map((k) => [k, chunk[k]]));

/**
 * The key is a hash of the content, so a key always means exactly one text.
 * After a rebuild, a page that is still open either finds the same passage or
 * none, never a different one under the same name.
 * @param {object} chunk
 * @returns {Promise<string>}
 */
export async function passageKey(chunk) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(passageOf(chunk))));
  return Array.from(new Uint8Array(hash).slice(0, 8), (b) => b.toString(16).padStart(2, '0')).join('');
}
