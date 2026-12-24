/**
 * Brute-force similarity search. The corpus is a few hundred chunks, so
 * comparing a question with every vector takes milliseconds in the browser;
 * an approximate index (HNSW, a vector database) would only add complexity
 * at this size. That changes past roughly 10,000 chunks.
 *
 * All vectors are unit length, so the dot product is the cosine similarity.
 */

/**
 * @param {Float32Array} query unit vector
 * @param {Float32Array} vectors all chunk vectors, row after row
 * @param {number} dim values per vector
 * @returns {Float32Array} one score per chunk, from -1 to 1
 */
export function scoreAll(query, vectors, dim) {
  if (query.length !== dim) throw new Error(`Query has ${query.length} values, index has ${dim}`);
  const count = vectors.length / dim;
  const scores = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    let s = 0;
    const offset = i * dim;
    for (let d = 0; d < dim; d++) s += query[d] * vectors[offset + d];
    scores[i] = s;
  }
  return scores;
}

/**
 * @param {Float32Array} scores
 * @param {number} k
 * @returns {number[]} indices of the k highest scores, best first
 */
export function topK(scores, k) {
  return Array.from(scores.keys())
    .sort((a, b) => scores[b] - scores[a] || a - b)
    .slice(0, k);
}
