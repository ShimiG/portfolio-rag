/**
 * The language models the service may use. To change the model, change MAIN;
 * nothing else in the service or the chat depends on which one it is.
 *
 * All three run on Cloudflare Workers AI and fit the free allowance of 10,000
 * neurons a day. Estimated answers a day, at 2,500 tokens in and 200 out:
 * GLM 470, Gemma 350, gpt-oss 195. Prices checked on 2026-12-26.
 */
export const MODELS = {
  gemma: {
    id: '@cf/google/gemma-4-26b-a4b-it',
    // Reasoning before the answer costs tokens and time, and a summary of a
    // few passages does not need it.
    options: { chat_template_kwargs: { enable_thinking: false }, max_completion_tokens: 400 },
  },
  glm: {
    id: '@cf/zai-org/glm-4.7-flash',
    options: { chat_template_kwargs: { enable_thinking: false }, max_completion_tokens: 400 },
  },
  'gpt-oss': {
    id: '@cf/openai/gpt-oss-20b',
    // Always reasons a little, so it gets room for that on top of the answer.
    options: { reasoning_effort: 'low', max_completion_tokens: 900 },
  },
};

export const MAIN = 'gemma';
/** Used when the main model fails or is retired. */
export const BACKUP = 'glm';

/** Low, so the same question gets nearly the same answer. */
export const TEMPERATURE = 0.2;
/**
 * Per attempt. In the answer test the slowest usable reply took 4.1 s, and the
 * rest never came, so waiting longer only delays the backup. After two failed attempts the chat shows passages.
 */
export const MODEL_TIMEOUT_MS = 6_000;
