/** Reads and checks what the browser sent. */
import { RETRIEVAL } from '../../config.js';
import { LIMITS } from './limits.js';

/** Name of a passage file: the start of a SHA-256 hash (see src/passages.js). */
const KEY = /^[0-9a-f]{16}$/;

/**
 * Reads the body but gives up as soon as it is too large. The declared length
 * is not trusted, because a client can leave it out.
 * @param {Request} request
 * @returns {Promise<string | null>}
 */
async function readBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request.body ?? []) {
    size += chunk.byteLength;
    if (size > LIMITS.maxBody) return null;
    chunks.push(chunk);
  }
  return new Blob(chunks).text();
}

/**
 * @param {Request} request
 * @returns {Promise<{ question: string, passages: string[] } | null>} null when anything is wrong with it
 */
export async function readQuestion(request) {
  const body = await readBody(request);
  if (body === null) return null;
  let data;
  try {
    data = JSON.parse(body);
  } catch {
    return null;
  }
  const question = typeof data?.question === 'string' ? data.question.trim() : '';
  if (question === '' || question.length > RETRIEVAL.maxQuestionLength) return null;
  const passages = data.passages;
  if (!Array.isArray(passages) || passages.length === 0 || passages.length > LIMITS.maxPassages) return null;
  // Keys go into an address, so nothing but a key may pass.
  if (!passages.every((k) => typeof k === 'string' && KEY.test(k))) return null;
  return { question, passages: [...new Set(passages)] };
}
