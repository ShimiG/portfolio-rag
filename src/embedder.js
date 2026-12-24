/**
 * Turns text into normalized embedding vectors. The same module runs in the
 * Node build and in the visitor's browser, so documents and questions are
 * embedded identically. The caller passes transformers.js's `pipeline`
 * function, because Node and the browser load the library differently.
 */

/** Texts embedded per model call, to keep memory use flat. */
const BATCH_SIZE = 16;

/**
 * Scales a vector to length 1 in place, so cosine similarity is a dot product.
 * @param {Float32Array} v
 */
export function normalize(v) {
  let sum = 0;
  for (let i = 0; i < v.length; i++) sum += v[i] * v[i];
  const norm = Math.sqrt(sum);
  if (norm === 0) throw new Error('Cannot normalize a zero vector');
  for (let i = 0; i < v.length; i++) v[i] /= norm;
  return v;
}

/**
 * @param {Function} pipeline transformers.js `pipeline`
 * @param {object} model an entry of MODELS in config.js
 * @param {object} [options] extra options for `pipeline`, such as a progress callback
 */
export async function createEmbedder(pipeline, model, options = {}) {
  const extractor = await pipeline('feature-extraction', model.id, {
    revision: model.revision,
    dtype: model.dtype,
    ...options,
  });

  /** @returns {Promise<Float32Array[]>} */
  async function embed(texts) {
    const vectors = [];
    for (let start = 0; start < texts.length; start += BATCH_SIZE) {
      const batch = texts.slice(start, start + BATCH_SIZE);
      const output = await extractor(batch, { pooling: model.pooling, normalize: true });
      const [rows, dim] = output.dims;
      if (dim !== model.dimension) {
        throw new Error(`${model.id} returned ${dim} dimensions, config says ${model.dimension}`);
      }
      for (let r = 0; r < rows; r++) {
        // Copy out of the shared buffer, and normalize again so the guarantee
        // does not depend on the library's option alone.
        vectors.push(normalize(Float32Array.from(output.data.subarray(r * dim, (r + 1) * dim))));
      }
    }
    return vectors;
  }

  return {
    model,
    embedPassages: (texts) => embed(texts.map((t) => model.passagePrefix + t)),
    embedQuery: async (question) => (await embed([model.queryPrefix + question]))[0],
  };
}
