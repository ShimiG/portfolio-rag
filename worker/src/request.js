/** Reads and checks what the browser sent. */
import { PROJECTS, RETRIEVAL, TOPICS } from '../../config.js';
import { isHebrew } from '../../src/language.js';
import { LIMITS } from './limits.js';
import { MODELS } from './models.js';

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
 * @returns {Promise<object | null>} the JSON in the body, or null when it is not usable
 */
async function readJson(request) {
  const body = await readBody(request);
  if (body === null) return null;
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
}

/**
 * @param {Request} request
 * @returns {Promise<string | null>} a question in Hebrew, or null
 */
export async function readHebrewQuestion(request) {
  const question = asQuestion((await readJson(request))?.question);
  return question !== null && isHebrew(question) ? question : null;
}

/** @returns {string | null} the trimmed question, or null when it is not one */
function asQuestion(value) {
  const question = typeof value === 'string' ? value.trim() : '';
  return question === '' || question.length > RETRIEVAL.maxQuestionLength ? null : question;
}

/**
 * @param {Request} request
 * @returns {Promise<{ question: string, english?: string, passages: string[], previous: string[], about: string[], model?: string, topic: string | null, test: boolean } | null>} null when anything is wrong with it
 */
export async function readQuestion(request) {
  const data = await readJson(request);
  const question = asQuestion(data?.question);
  if (question === null) return null;
  // The translation the browser searched with, for a question in Hebrew.
  const english = isHebrew(question) ? (asQuestion(data.english) ?? undefined) : undefined;
  const passages = data.passages;
  if (!Array.isArray(passages) || passages.length === 0 || passages.length > LIMITS.maxPassages) return null;
  // Keys go into an address, so nothing but a key may pass.
  if (!passages.every((k) => typeof k === 'string' && KEY.test(k))) return null;
  // Only the visitor's own questions, not the answers: those would come from
  // the browser, where they could have been changed.
  const previous = data.previous ?? [];
  if (!Array.isArray(previous) || previous.length > LIMITS.maxPrevious) return null;
  const earlier = previous.map(asQuestion);
  if (earlier.includes(null)) return null;
  // Projects the last answer was about. Unknown ones are ignored, so nothing
  // else can get into the prompt this way.
  const about = PROJECTS.map((p) => p.id).filter((id) => Array.isArray(data.about) && data.about.includes(id));
  // Used by the answer tests to compare models. Only listed ones are allowed.
  const model = data.model;
  if (model !== undefined && !(typeof model === 'string' && Object.hasOwn(MODELS, model))) return null;
  // Only for the statistics. An unknown topic, for example from a page that
  // was open during an update, is no reason to refuse the question.
  const topic = TOPICS.find((t) => t.id === data.topic)?.id ?? null;
  // `test` marks the answer tests, which the statistics leave out.
  return { question, english, passages: [...new Set(passages)], previous: earlier, about, model, topic, test: data.test === true };
}
