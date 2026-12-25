import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkFaq, sections } from '../scripts/check-faq.js';
import { FAQ_HEADINGS, PLACEHOLDER, PROJECT_SENTENCES, standardAiText, MUSIC_MANAGER_AI_TEXT } from '../scripts/lib/faq-standard.js';
import { cleanMarkdown } from '../scripts/normalize.js';

const project = { id: 'demo', name: 'Demo App' };
const filler = (n) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');

function faq({ ai = `${standardAiText('Demo App')} ${PLACEHOLDER}`, headings = FAQ_HEADINGS, body } = {}) {
  return headings
    .map((h) => `## ${h}\n\n${h === 'How AI was used in development' ? ai : body ?? `Demo App ${filler(80)}`}\n`)
    .join('\n');
}

test('a FAQ that follows the standard passes, with a placeholder warning', () => {
  const { errors, warnings } = checkFaq(faq(), project);
  assert.deepEqual(errors, []);
  assert.match(warnings.join(), /placeholder/);
});

test('wrong, missing or reordered headings fail', () => {
  const reordered = [...FAQ_HEADINGS].reverse();
  assert.match(checkFaq(faq({ headings: reordered }), project).errors.join(), /headings must be exactly/);
  assert.match(checkFaq(faq({ headings: FAQ_HEADINGS.slice(1) }), project).errors.join(), /headings must be exactly/);
});

test('sections must name the project first and stay within the word range', () => {
  assert.match(checkFaq(faq({ body: `It ${filler(80)}` }), project).errors.join(), /open with the project name/);
  assert.match(checkFaq(faq({ body: 'Demo App is small.' }), project).errors.join(), /has 4 words/);
  assert.match(checkFaq(faq({ body: `Demo App ${filler(300)}` }), project).errors.join(), /has 302 words/);
});

test('the AI section must be the approved text word for word', () => {
  const changed = standardAiText('Demo App').replace('tested each change manually', 'tested everything');
  assert.match(checkFaq(faq({ ai: changed }), project).errors.join(), /approved text/);
  // Line breaks and the placeholder position do not matter.
  const wrapped = `${PLACEHOLDER}\n${standardAiText('Demo App').replaceAll('. ', '.\n')}`;
  assert.deepEqual(checkFaq(faq({ ai: wrapped }), project).errors, []);
});

test('a placeholder hidden in an HTML comment is still reported, and does not change the text', () => {
  const ai = standardAiText('Demo App').replace('Development started', `<!-- ${PLACEHOLDER} --> Development started`);
  const { errors, warnings } = checkFaq(faq({ ai }), project);
  assert.deepEqual(errors, []);
  assert.match(warnings.join(), /still a placeholder/);
});

test('a project with a written sentence must include it, in its place', () => {
  const rag = { id: 'portfolio-rag', name: 'Demo App' };
  const withSentence = standardAiText('Demo App', PROJECT_SENTENCES['portfolio-rag']);
  assert.deepEqual(checkFaq(faq({ ai: withSentence }), rag), { errors: [], warnings: [] });
  assert.match(checkFaq(faq({ ai: standardAiText('Demo App') }), rag).errors.join(), /approved text/);
});

test('Music Manager uses its own text and needs no placeholder', () => {
  const { errors, warnings } = checkFaq(faq({ ai: MUSIC_MANAGER_AI_TEXT, body: `Music Manager ${filler(80)}` }), {
    id: 'music-manager',
    name: 'Music Manager',
  });
  assert.deepEqual(errors, []);
  assert.deepEqual(warnings, []);
});

test('headings inside code blocks are not sections', () => {
  assert.deepEqual(
    sections('## Overview\n\n```\n## Not a heading\n```\n').map((s) => s.heading),
    ['Overview'],
  );
});

test('the placeholder never reaches the index', () => {
  assert.equal(cleanMarkdown(`I chose it. ${PLACEHOLDER} Then I built it.\n`), 'I chose it. Then I built it.\n');
});
