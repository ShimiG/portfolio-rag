/**
 * The topic model: what is a question about? A softmax regression, trained by
 * scripts/train-topics.js on the labelled questions in topics/examples.json.
 *
 * It reads the vector that the embedding model gives a question. For each
 * topic it holds one weight per value and one bias; the weighted sum is the
 * topic's score, and softmax turns the scores into probabilities.
 *
 * This module only uses a trained model, so it is small enough for the
 * browser. The training code never leaves the build.
 */
import { decodeVectors } from './index-format.js';

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Replaces project names by "the project", so the model learns what is asked
 * and not which project tends to be asked about.
 *
 * @param {object[]} projects entries of PROJECTS in config.js
 * @returns {(question: string) => string}
 */
export function createProjectMasker(projects) {
  const names = projects
    .flatMap((p) => [p.name, ...p.aliases])
    .map((n) => n.replace(/^(?:the|this) /i, ''))
    // Longest first, so "linkedin post pipeline" goes before "linkedin".
    .sort((a, b) => b.length - a.length);
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:(?:the|this) )?(?:${names.map(escape).join('|')})(?![\\p{L}\\p{N}])`, 'giu');
  return (question) => question.replace(re, 'the project');
}

/** Scores to probabilities. Subtracting the highest first avoids overflow. */
export function softmax(scores) {
  const max = Math.max(...scores);
  const exp = scores.map((s) => Math.exp(s - max));
  const sum = exp.reduce((a, b) => a + b, 0);
  return exp.map((e) => e / sum);
}

/**
 * @param {ArrayLike<number>} weights one row per topic: a weight per vector value, then the bias
 * @param {number} topics
 * @param {ArrayLike<number>} vector
 * @returns {number[]} one probability per topic
 */
export function probabilities(weights, topics, vector) {
  const dim = vector.length;
  const scores = Array.from({ length: topics }, (_, t) => {
    const row = t * (dim + 1);
    let s = weights[row + dim];
    for (let d = 0; d < dim; d++) s += weights[row + d] * vector[d];
    return s;
  });
  return softmax(scores);
}

/**
 * @param {object} options
 * @param {object} options.trained parsed topics.json
 * @param {{ embedQuery: (q: string) => Promise<Float32Array>, model: object }} options.embedder
 * @param {object[]} options.projects entries of PROJECTS in config.js
 */
export function createTopicModel({ trained, embedder, projects }) {
  const { model } = embedder;
  // Weights only fit the vectors they were trained on. With any other model
  // they would give confident nonsense, so this fails loudly instead.
  if (trained.model !== model.id || trained.modelVersion !== model.revision || trained.dimension !== model.dimension) {
    throw new Error('The topic model was trained with a different embedding model');
  }
  const weights = decodeVectors(trained.weights, trained.topics.length, trained.dimension + 1);
  const mask = createProjectMasker(projects);

  /**
   * @param {string} question
   * @returns {Promise<{ topic: string, probability: number }[]>} every topic, most likely first
   */
  async function classify(question) {
    const p = probabilities(weights, trained.topics.length, await embedder.embedQuery(mask(question)));
    return trained.topics.map((topic, i) => ({ topic, probability: p[i] })).sort((a, b) => b.probability - a.probability);
  }

  return { classify };
}
