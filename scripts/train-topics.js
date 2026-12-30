/**
 * Trains the topic model (src/topic-model.js), measures it, and writes
 * dist/topics.json.
 *
 * Two measurements, for two purposes:
 * - Cross-validation, on the examples only: train on four fifths, test on the
 *   rest, five times. Settings are chosen with this one.
 * - The test questions in topics/test-questions.json, which training never
 *   sees. This is the number to quote.
 *
 * Usage:
 *   node scripts/train-topics.js
 *   node scripts/train-topics.js --min-accuracy 0.8   exit 1 below that, writing nothing
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { MODEL, PROJECTS } from '../config.js';
import { createEmbedder } from '../src/embedder.js';
import { encodeVectors } from '../src/index-format.js';
import { createProjectMasker, probabilities } from '../src/topic-model.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FOLDS = 5;

export const TRAINING = {
  steps: 300,
  learningRate: 5,
  // Pulls weights towards zero. With 385 weights per topic and only 20
  // examples, the model would otherwise learn the examples by heart.
  // Chosen by cross-validation from 0.003, 0.001 and 0.0003.
  decay: 0.003,
};

/**
 * Softmax regression by gradient descent. It starts from zero and uses every
 * example in every step, so the same examples always give the same model.
 *
 * @param {{ vector: Float32Array, label: number }[]} examples
 * @param {number} topics
 * @param {typeof TRAINING} [settings]
 * @returns {Float64Array} one row per topic: weights, then the bias
 */
export function train(examples, topics, { steps, learningRate, decay } = TRAINING) {
  const dim = examples[0].vector.length;
  const width = dim + 1;
  const weights = new Float64Array(topics * width);
  const gradient = new Float64Array(topics * width);
  for (let step = 0; step < steps; step++) {
    gradient.fill(0);
    for (const { vector, label } of examples) {
      const p = probabilities(weights, topics, vector);
      for (let t = 0; t < topics; t++) {
        // Positive when the topic is rated too likely, negative when too unlikely.
        const error = p[t] - (t === label ? 1 : 0);
        const row = t * width;
        for (let d = 0; d < dim; d++) gradient[row + d] += error * vector[d];
        gradient[row + dim] += error;
      }
    }
    for (let i = 0; i < weights.length; i++) {
      const isBias = i % width === dim;
      weights[i] -= learningRate * (gradient[i] / examples.length + (isBias ? 0 : decay * weights[i]));
    }
  }
  return weights;
}

/** @returns {{ label: number, probability: number }} the most likely topic */
export function predict(weights, topics, vector) {
  const p = probabilities(weights, topics, vector);
  const probability = Math.max(...p);
  return { label: p.indexOf(probability), probability };
}

/** Share of examples predicted right when each is held out of training once. */
export function crossValidate(examples, topics, settings = TRAINING) {
  // Every FOLDS-th example of each topic, so each fold holds every topic.
  const seen = Array(topics).fill(0);
  const folds = examples.map(({ label }) => seen[label]++ % FOLDS);
  let right = 0;
  for (let fold = 0; fold < FOLDS; fold++) {
    const weights = train(examples.filter((_, i) => folds[i] !== fold), topics, settings);
    right += examples.filter((e, i) => folds[i] === fold && predict(weights, topics, e.vector).label === e.label).length;
  }
  return right / examples.length;
}

const readJson = async (file) => JSON.parse(await fs.readFile(path.join(REPO_ROOT, file), 'utf8'));
const percent = (part, whole) => `${Math.round((100 * part) / whole)}%`;

async function main() {
  const { values } = parseArgs({ options: { 'min-accuracy': { type: 'string' } } });
  const { topics } = await readJson('topics/examples.json');
  const { sets } = await readJson('topics/test-questions.json');
  const ids = topics.map((t) => t.id);

  const { env, pipeline } = await import('@huggingface/transformers');
  env.cacheDir = path.join(REPO_ROOT, '.cache', 'models');
  const embedder = await createEmbedder(pipeline, MODEL);
  const mask = createProjectMasker(PROJECTS);
  const embed = (question) => embedder.embedQuery(mask(question));

  const examples = [];
  for (const [label, topic] of topics.entries()) {
    for (const question of topic.examples) examples.push({ label, vector: await embed(question) });
  }
  const weights = train(examples, ids.length);

  console.log(`${examples.length} examples, ${ids.length} topics`);
  console.log(`cross-validation on the examples: ${Math.round(100 * crossValidate(examples, ids.length))}%`);
  const perTopic = new Map(ids.map((id) => [id, { right: 0, total: 0 }]));
  for (const { name, questions } of sets) {
    const lines = [];
    let right = 0;
    let scored = 0;
    for (const { question, topic } of questions) {
      const guess = predict(weights, ids.length, await embed(question));
      const guessed = `${ids[guess.label]} (${guess.probability.toFixed(2)})`;
      if (topic === null) {
        lines.push(`  no topic fits: "${question}" -> ${guessed}`);
        continue;
      }
      const isRight = ids[guess.label] === topic;
      scored++;
      right += isRight;
      perTopic.get(topic).total++;
      perTopic.get(topic).right += isRight;
      if (!isRight) lines.push(`  wrong: "${question}" is ${topic}, got ${guessed}`);
    }
    console.log(`\n${name}: ${right} of ${scored} right (${percent(right, scored)})`);
    lines.forEach((line) => console.log(line));
  }
  console.log('\nPer topic, all test questions:');
  for (const [id, { right, total }] of perTopic) console.log(`  ${id.padEnd(13)} ${right} of ${total}`);

  const all = [...perTopic.values()];
  const accuracy = all.reduce((s, t) => s + t.right, 0) / all.reduce((s, t) => s + t.total, 0);
  console.log(`\nTest accuracy: ${Math.round(100 * accuracy)}%`);
  if (values['min-accuracy'] && accuracy < Number(values['min-accuracy'])) {
    throw new Error(`Test accuracy is below the agreed minimum of ${percent(Number(values['min-accuracy']), 1)}`);
  }

  const width = MODEL.dimension + 1;
  const rows = ids.map((_, t) => Float32Array.from(weights.subarray(t * width, (t + 1) * width)));
  const json = JSON.stringify({ model: MODEL.id, modelVersion: MODEL.revision, dimension: MODEL.dimension, topics: ids, weights: encodeVectors(rows) });
  await fs.mkdir(path.join(REPO_ROOT, 'dist'), { recursive: true });
  await fs.writeFile(path.join(REPO_ROOT, 'dist', 'topics.json'), json);
  console.log(`dist/topics.json: ${Math.round(json.length / 1024)} KB`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
