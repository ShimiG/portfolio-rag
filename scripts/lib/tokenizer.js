/**
 * Loads the embedding model's own tokenizer, so chunk sizes are measured in
 * the same tokens the model sees. Characters or words would only approximate
 * this, and text past the model's limit is silently cut off.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AutoTokenizer, env } from '@huggingface/transformers';
import { MODEL } from '../../config.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/**
 * @param {object} [model] model settings, defaults to config.js
 * @returns {Promise<{ count: (text: string) => number }>}
 */
export async function loadTokenizer(model = MODEL) {
  env.cacheDir = path.join(REPO_ROOT, '.cache', 'models');
  const tokenizer = await AutoTokenizer.from_pretrained(model.id, { revision: model.revision });
  return {
    // Includes the special tokens the model adds ([CLS], [SEP]), which also
    // count towards its input limit.
    count: (text) => tokenizer.encode(text).length,
  };
}
