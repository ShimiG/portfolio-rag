/**
 * Decides which files may enter the corpus. Everything indexed ends up in a
 * public vectors.json, so this filter is the main privacy boundary of the
 * build: a path must be on the project's include list, have an allowed file
 * type, and match none of the global exclusions.
 */
import path from 'node:path';
import picomatch from 'picomatch';
import { ALLOWED_EXTENSIONS, GLOBAL_EXCLUDE } from '../../config.js';

// dot: true so that hidden paths such as .env or .claude/ are matched too.
const isExcluded = picomatch(GLOBAL_EXCLUDE, { dot: true, nocase: true });

/**
 * @param {string} filePath path inside the source repository, with forward slashes
 * @param {string[]} include the project's include globs
 * @returns {{ allowed: boolean, reason?: string }}
 */
export function checkPath(filePath, include) {
  const ext = path.posix.extname(filePath).toLowerCase();
  if (!ALLOWED_EXTENSIONS.includes(ext)) return { allowed: false, reason: 'file type' };
  if (isExcluded(filePath)) return { allowed: false, reason: 'excluded' };
  if (!picomatch(include, { dot: true })(filePath)) return { allowed: false, reason: 'not included' };
  return { allowed: true };
}

/**
 * Patterns for credentials that must never be published. Only the pattern
 * name is reported, never the matched text, so a hit cannot leak into logs.
 */
const SECRET_PATTERNS = [
  ['GitHub token', /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}\b/],
  ['GitHub fine-grained token', /\bgithub_pat_[A-Za-z0-9_]{40,}\b/],
  ['AWS access key', /\bAKIA[0-9A-Z]{16}\b/],
  ['Private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['API key (sk-)', /\bsk-(?:ant-)?[A-Za-z0-9_-]{24,}\b/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['Slack token', /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/],
];

/**
 * @param {string} text file content
 * @returns {string[]} names of the secret patterns found
 */
export function findSecrets(text) {
  return SECRET_PATTERNS.filter(([, re]) => re.test(text)).map(([name]) => name);
}
