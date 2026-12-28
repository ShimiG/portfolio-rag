/**
 * The language models the service may use. To change the model, change ATTEMPTS;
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

/**
 * Models to ask, in order, until one gives a usable answer. Gemma comes twice:
 * in the answer test about 1 in 20 of its replies never came, for different
 * questions in each run, so asking again usually works. GLM is the last
 * resort, because it stated more things the documents do not say.
 */
export const ATTEMPTS = ['gemma', 'gemma', 'glm'];

/** Low, so the same question gets nearly the same answer. */
export const TEMPERATURE = 0.2;
/** Per attempt. The slowest usable reply in the answer test took 4.1 s. */
export const MODEL_TIMEOUT_MS = 5_000;
