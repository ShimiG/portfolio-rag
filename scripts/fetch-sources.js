/**
 * Fetches the documents listed in config.js from each source repository.
 *
 * Each repository is cloned shallowly (one commit) and sparsely (only the
 * included paths, file contents downloaded on demand), so the build never
 * downloads source code. Every file then passes the corpus filter and a
 * secret scan before it is copied to the output folder.
 *
 * Output: <outDir>/<projectId>/<path> plus <outDir>/manifest.json recording
 * the repository, commit and source URL of every file.
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import picomatch from 'picomatch';
import { OWNER, PROJECTS, PORTFOLIO, FAQ_FILE } from '../config.js';
import { checkPath, findSecrets } from './lib/corpus-filter.js';

const run = promisify(execFile);
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function git(args, cwd) {
  const { stdout } = await run('git', args, { cwd, maxBuffer: 16 * 1024 * 1024 });
  return stdout.trim();
}

/**
 * Turns include globs into anchored non-cone sparse-checkout patterns.
 * Anchoring with "/" makes "README.md" mean the root file only, which is
 * what the corpus filter also enforces.
 */
function sparsePatterns(include) {
  return include.map((glob) => (glob.startsWith('/') ? glob : `/${glob}`));
}

/**
 * Clones one repository with only the requested paths checked out.
 * @returns {Promise<{ dir: string, commit: string, files: string[] }>}
 */
async function sparseClone(baseUrl, repo, include, workDir) {
  const dir = path.join(workDir, repo);
  const url = `${baseUrl}/${OWNER}/${repo}.git`;
  await git(['clone', '--quiet', '--depth', '1', '--filter=blob:none', '--sparse', '--no-checkout', url, dir]);
  await git(['sparse-checkout', 'set', '--no-cone', ...sparsePatterns(include)], dir);
  await git(['checkout', '--quiet'], dir);
  const commit = await git(['rev-parse', 'HEAD'], dir);
  const listed = await git(['ls-files'], dir);
  const files = [];
  for (const f of listed.split('\n').filter(Boolean)) {
    // ls-files lists the whole tree; keep only what was actually checked out.
    try {
      await fs.access(path.join(dir, f));
      files.push(f);
    } catch {
      // Outside the sparse set.
    }
  }
  return { dir, commit, files };
}

/** Lists files of this repository (for the project whose docs live here). */
async function localFiles(rootDir, include) {
  const matches = picomatch(include, { dot: true });
  const entries = await fs.readdir(rootDir, { recursive: true });
  const files = entries
    .map((f) => f.split(path.sep).join('/'))
    .filter((f) => !f.startsWith('node_modules/') && !f.startsWith('.git/') && matches(f));
  let commit = 'working-tree';
  try {
    commit = await git(['rev-parse', 'HEAD'], rootDir);
  } catch {
    // Not a git checkout; keep the placeholder.
  }
  return { dir: rootDir, commit, files };
}

function sourceUrl(repo, commit, filePath) {
  return `https://github.com/${OWNER}/${repo}/blob/${commit}/${filePath}`;
}

/**
 * Copies the allowed files of one source into the output folder.
 * Throws if any allowed file contains something that looks like a credential.
 */
async function collect({ projectId, repo, source, include, outDir }) {
  const kept = [];
  const skipped = [];
  for (const filePath of source.files.sort()) {
    const verdict = checkPath(filePath, include);
    if (!verdict.allowed) {
      skipped.push({ path: filePath, reason: verdict.reason });
      continue;
    }
    const text = await fs.readFile(path.join(source.dir, filePath), 'utf8');
    const secrets = findSecrets(text);
    if (secrets.length > 0) {
      throw new Error(`${repo}/${filePath} looks like it contains a credential (${secrets.join(', ')}). Build stopped.`);
    }
    const dest = path.join(outDir, projectId, filePath);
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.writeFile(dest, text);
    kept.push({ path: filePath, sourceUrl: sourceUrl(repo, source.commit, filePath) });
  }
  return { kept, skipped };
}

/**
 * @param {object} [options]
 * @param {string} [options.baseUrl] where repositories are cloned from
 * @param {string} [options.outDir] output folder
 * @param {object[]} [options.projects] project list, defaults to config.js
 * @param {object} [options.portfolio] portfolio page settings
 * @param {string} [options.rootDir] this repository's root, for local docs
 */
export async function fetchSources({
  baseUrl = 'https://github.com',
  outDir = path.join(REPO_ROOT, '.cache', 'sources'),
  projects = PROJECTS,
  portfolio = PORTFOLIO,
  rootDir = REPO_ROOT,
} = {}) {
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'rag-sources-'));
  await fs.rm(outDir, { recursive: true, force: true });
  await fs.mkdir(outDir, { recursive: true });
  const manifest = { fetchedAt: new Date().toISOString(), projects: [], portfolio: null, missingFaq: [] };
  try {
    for (const project of projects) {
      const source = project.repo
        ? await sparseClone(baseUrl, project.repo, project.include, workDir)
        : await localFiles(rootDir, project.include);
      const repo = project.repo ?? 'portfolio-rag';
      const { kept, skipped } = await collect({ projectId: project.id, repo, source, include: project.include, outDir });
      if (!kept.some((f) => f.path === FAQ_FILE)) manifest.missingFaq.push(project.id);
      manifest.projects.push({ id: project.id, repo, commit: source.commit, files: kept, skipped });
    }
    if (portfolio) {
      const include = [portfolio.page];
      const source = await sparseClone(baseUrl, portfolio.repo, include, workDir);
      const { kept } = await collect({ projectId: '_portfolio', repo: portfolio.repo, source, include, outDir });
      manifest.portfolio = { repo: portfolio.repo, commit: source.commit, files: kept };
    }
  } finally {
    await fs.rm(workDir, { recursive: true, force: true });
  }
  await fs.writeFile(path.join(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

function report(manifest) {
  for (const p of manifest.projects) {
    console.log(`${p.id}: ${p.files.length} file(s) from ${p.repo}@${p.commit.slice(0, 7)}`);
    for (const f of p.files) console.log(`  ${f.path}`);
  }
  if (manifest.portfolio) console.log(`portfolio: ${manifest.portfolio.files.length} file(s)`);
  if (manifest.missingFaq.length > 0) {
    console.log(`\nMissing ${FAQ_FILE}: ${manifest.missingFaq.join(', ')}`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  fetchSources()
    .then(report)
    .catch((err) => {
      console.error(err.message);
      process.exit(1);
    });
}
