/**
 * Assembles the static site in dist/ for GitHub Pages:
 *
 *   dist/index.html            demo page with the chat widget
 *   dist/config.js, dist/src/  browser modules, unchanged
 *   dist/vendor/               transformers.js and the ONNX runtime files
 *   dist/models/<model id>/    the model files, so nothing loads from a third party
 *   dist/vectors.json          written by build-index.js
 *
 * There is no bundler: the browser modules are plain ES modules and are
 * copied as they are, so what runs is what is in the repository.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODEL } from '../config.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(REPO_ROOT, 'dist');
const MB = 1024 * 1024;
// GitHub Pages rejects files over 100 MB and warns from 50 MB.
const PAGES_FILE_LIMIT = 100 * MB;
const PAGES_WARN = 50 * MB;

/** Files the model needs in the browser (feature extraction, quantized). */
const MODEL_FILES = ['config.json', 'tokenizer.json', 'tokenizer_config.json', 'onnx/model_quantized.onnx'];

/** ONNX runtime files the bundled transformers.js asks for (checked in a browser). */
const RUNTIME_FILES = ['ort-wasm-simd-threaded.asyncify.mjs', 'ort-wasm-simd-threaded.asyncify.wasm'];

async function copy(from, to) {
  await fs.mkdir(path.dirname(to), { recursive: true });
  await fs.copyFile(from, to);
}

/** Finds a file in the transformers.js model cache for the pinned revision. */
async function cachedModelFile(file) {
  const base = path.join(REPO_ROOT, '.cache', 'models', MODEL.id);
  for (const candidate of [path.join(base, MODEL.revision, file), path.join(base, file)]) {
    try {
      await fs.access(candidate);
      return candidate;
    } catch {
      // try the next layout
    }
  }
  throw new Error(`${MODEL.id}/${file} is not in .cache/models. Run npm run build first.`);
}

export async function buildSite() {
  await fs.access(path.join(DIST, 'vectors.json')).catch(() => {
    throw new Error('dist/vectors.json is missing. Run the index build first.');
  });

  await copy(path.join(REPO_ROOT, 'site', 'index.html'), path.join(DIST, 'index.html'));
  await copy(path.join(REPO_ROOT, 'config.js'), path.join(DIST, 'config.js'));
  await fs.rm(path.join(DIST, 'src'), { recursive: true, force: true });
  await fs.cp(path.join(REPO_ROOT, 'src'), path.join(DIST, 'src'), { recursive: true });

  const tjs = path.join(REPO_ROOT, 'node_modules', '@huggingface', 'transformers', 'dist');
  const ort = path.join(REPO_ROOT, 'node_modules', 'onnxruntime-web', 'dist');
  await copy(path.join(tjs, 'transformers.min.js'), path.join(DIST, 'vendor', 'transformers.min.js'));
  for (const f of RUNTIME_FILES) {
    const fromTjs = path.join(tjs, f);
    const source = await fs.access(fromTjs).then(() => fromTjs, () => path.join(ort, f));
    await copy(source, path.join(DIST, 'vendor', 'ort', f));
  }
  for (const f of MODEL_FILES) await copy(await cachedModelFile(f), path.join(DIST, 'models', MODEL.id, f));

  // Pages refuses the deploy past its file limit, so check here first.
  const report = [];
  for (const f of await fs.readdir(DIST, { recursive: true })) {
    const stat = await fs.stat(path.join(DIST, f));
    if (!stat.isFile()) continue;
    if (stat.size > PAGES_FILE_LIMIT) throw new Error(`${f} is ${(stat.size / MB).toFixed(1)} MB, over the GitHub Pages limit`);
    if (stat.size > PAGES_WARN) console.warn(`warning: ${f} is ${(stat.size / MB).toFixed(1)} MB`);
    report.push([f, stat.size]);
  }
  return report;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  buildSite()
    .then((files) => {
      const total = files.reduce((s, [, n]) => s + n, 0);
      for (const [f, n] of files.filter(([, n]) => n > 100 * 1024).sort((a, b) => b[1] - a[1])) {
        console.log(`${(n / MB).toFixed(1).padStart(6)} MB  ${f}`);
      }
      console.log(`${files.length} files, ${(total / MB).toFixed(1)} MB in dist/`);
    })
    .catch((err) => {
      console.error(err.message);
      process.exit(1);
    });
}
