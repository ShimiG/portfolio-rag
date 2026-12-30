/** Asks the models in turn for an answer that passes the check. */
import { MODELS, ATTEMPTS, MODEL_TIMEOUT_MS, TEMPERATURE } from './models.js';
import { buildMessages, readReply } from './prompt.js';

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no reply within ${ms} ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * @param {object} input
 * @param {string} input.question
 * @param {object[]} input.passages
 * @param {string[]} input.previous
 * @param {boolean} [input.liveMissing] live data was needed and could not be loaded
 * @param {string[]} [input.about] names of the projects the last answer was about
 * @param {string} [input.model] key of MODELS, to test one model without a backup
 * @param {{ run: (id: string, input: object) => Promise<object> }} ai the Workers AI binding
 * @param {number} [timeout]
 * @returns {Promise<{ reply: ReturnType<typeof readReply>, model?: string, tokensIn: number, tokensOut: number }>}
 *   `reply` is null when no model gave a usable answer; tokens cover every attempt
 */
export async function answer({ question, passages, previous, model, liveMissing, about }, ai, timeout = MODEL_TIMEOUT_MS) {
  const messages = buildMessages(question, passages, previous, { liveMissing, about });
  let tokensIn = 0;
  let tokensOut = 0;
  for (const name of model ? [model] : ATTEMPTS) {
    const { id, options } = MODELS[name];
    try {
      const result = await withTimeout(ai.run(id, { messages, temperature: TEMPERATURE, ...options }), timeout);
      tokensIn += result.usage?.prompt_tokens ?? 0;
      tokensOut += result.usage?.completion_tokens ?? 0;
      const choice = result.choices?.[0];
      // An answer cut off at the length limit may have lost its caveat.
      const reply = choice?.finish_reason === 'length' ? null : readReply(choice?.message?.content, passages.length);
      if (reply) return { reply, model: name, tokensIn, tokensOut };
      console.warn(`${name}: unusable reply (${choice?.finish_reason ?? 'no choice'})`);
    } catch (err) {
      console.warn(`${name}: ${err.message}`);
    }
  }
  return { reply: null, tokensIn, tokensOut };
}
