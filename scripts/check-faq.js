/**
 * Checks PROJECT_FAQ.md files against the standard in scripts/lib/faq-standard.js.
 *
 *   node scripts/check-faq.js                 every project: fetched copies in
 *                                             .cache/sources/, this repo's own file
 *   node scripts/check-faq.js FILE --project ID   one file, for a project id in config.js
 *
 * Errors break the standard and exit with status 1. Warnings (an unwritten
 * project-specific sentence) are listed but do not fail the check.
 */

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { FAQ_FILE, PROJECTS } from '../config.js';
import { FAQ_HEADINGS, MAX_WORDS, MIN_WORDS, PLACEHOLDER, approvedAiText } from './lib/faq-standard.js';

const REPO_ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

const words = (text) => text.split(/\s+/).filter(Boolean);
const flatten = (text) => words(text).join(' ');
/** The text a reader sees: no HTML comments, no placeholder. */
const visible = (body) => flatten(body.replace(/<!--[\s\S]*?-->/g, ' ').replace(PLACEHOLDER, ' '));

/** Splits a FAQ into its level-2 sections, ignoring fenced code. */
export function sections(markdown) {
  const out = [];
  let inFence = false;
  for (const line of markdown.replace(/\r\n?/g, '\n').split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    const heading = !inFence && /^## (.+?)\s*#*\s*$/.exec(line);
    if (heading) out.push({ heading: heading[1], body: '' });
    else if (out.length) out[out.length - 1].body += `${line}\n`;
  }
  return out.map((s) => ({ ...s, body: s.body.trim() }));
}

/**
 * @param {string} markdown the FAQ
 * @param {{id: string, name: string}} project
 * @returns {{errors: string[], warnings: string[]}}
 */
export function checkFaq(markdown, project) {
  const errors = [];
  const warnings = [];
  const found = sections(markdown);
  const headings = found.map((s) => s.heading);
  if (headings.join('|') !== FAQ_HEADINGS.join('|')) {
    errors.push(`headings must be exactly, in order: ${FAQ_HEADINGS.join(', ')}. Found: ${headings.join(', ') || 'none'}`);
  }
  for (const { heading, body } of found) {
    if (!FAQ_HEADINGS.includes(heading)) continue;
    const text = visible(body);
    const count = words(text).length;
    if (count < MIN_WORDS || count > MAX_WORDS) {
      errors.push(`"${heading}" has ${count} words; the standard is ${MIN_WORDS} to ${MAX_WORDS}`);
    }
    // A section retrieved on its own must still say which project it is about.
    if (heading !== 'How AI was used in development' || project.id !== 'music-manager') {
      if (!text.toLowerCase().startsWith(project.name.toLowerCase())) {
        errors.push(`"${heading}" must open with the project name "${project.name}"`);
      }
    }
  }
  // Also checks the text under the older heading, so one run lists every fix.
  const ai = found.find((s) => s.heading.startsWith('How AI was used'));
  if (ai) {
    if (visible(ai.body) !== flatten(approvedAiText(project))) {
      errors.push('"How AI was used in development" must be the approved text, word for word (see scripts/lib/faq-standard.js)');
    }
    if (project.id !== 'music-manager' && ai.body.includes(PLACEHOLDER)) {
      warnings.push('the project-specific sentence is still a placeholder');
    } else if (project.id !== 'music-manager') {
      warnings.push(`no placeholder ${PLACEHOLDER}; add one, or the project-specific sentence if it is written`);
    }
  }
  return { errors, warnings };
}

/** Where each project's FAQ is checked from. */
function targets() {
  return PROJECTS.map((project) => ({
    project,
    file: project.repo
      ? path.join(REPO_ROOT, '.cache', 'sources', project.id, FAQ_FILE)
      : path.join(REPO_ROOT, FAQ_FILE),
  }));
}

function main() {
  const { values, positionals } = parseArgs({ options: { project: { type: 'string' } }, allowPositionals: true });
  let list = targets();
  if (positionals.length) {
    const project = PROJECTS.find((p) => p.id === values.project);
    if (!project) throw new Error(`--project must be one of: ${PROJECTS.map((p) => p.id).join(', ')}`);
    list = [{ project, file: path.resolve(positionals[0]) }];
  }
  let failed = false;
  for (const { project, file } of list) {
    if (!existsSync(file)) {
      failed = true;
      console.log(`${project.name}: no ${FAQ_FILE}${project.repo ? ' (run npm run fetch first)' : ''}`);
      continue;
    }
    const { errors, warnings } = checkFaq(readFileSync(file, 'utf8'), project);
    failed ||= errors.length > 0;
    console.log(`${project.name}: ${errors.length ? 'FAIL' : 'ok'}`);
    for (const e of errors) console.log(`  error: ${e}`);
    for (const w of warnings) console.log(`  warning: ${w}`);
  }
  process.exit(failed ? 1 : 0);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
