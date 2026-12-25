import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toPlainText, shorten, isSafeLink } from '../src/chat-widget/plain-text.js';

test('removes Markdown syntax but keeps the words', () => {
  const md = '## Status\n**Released** as `v2.0.1`. See [the notes](https://x.y/z).\n\n- one\n- two\n';
  assert.equal(toPlainText(md), 'Status\nReleased as v2.0.1. See the notes.\n\n• one\n• two');
});

test('flattens tables into readable rows', () => {
  const md = '| Case | Result |\n| --- | --- |\n| Humanizer | 40 of 100 |\n';
  assert.equal(toPlainText(md), 'Case · Result\nHumanizer · 40 of 100');
});

test('keeps raw HTML as visible text rather than markup', () => {
  // Rendering uses textContent, so this is shown, never run.
  assert.ok(toPlainText('<img src=x onerror=alert(1)>').includes('<img'));
});

test('shortens at a word boundary', () => {
  assert.deepEqual(shorten('short', 10), { text: 'short', truncated: false });
  const s = shorten('alpha beta gamma delta epsilon', 18);
  assert.equal(s.text, 'alpha beta gamma…');
  assert.ok(s.truncated);
});

test('only links to the owner repositories and site are allowed', () => {
  assert.ok(isSafeLink('https://github.com/ShimiG/music-manager/blob/abc/README.md#status'));
  assert.ok(isSafeLink('https://shimig.github.io/portfolio-html/docs/#job-agents'));
  assert.ok(!isSafeLink('javascript:alert(1)'));
  assert.ok(!isSafeLink('https://github.com/someone-else/repo'));
  assert.ok(!isSafeLink('http://github.com/ShimiG/x'));
});

test('reflows hard-wrapped lines but keeps lists, tables and code', () => {
  const md = 'A sentence that was\nwrapped at eighty.\n\n- item one\n  continues here\n- item two\n\n| a | b |\n| c | d |\n\n```\nline 1\nline 2\n```\n';
  assert.equal(toPlainText(md), 'A sentence that was wrapped at eighty.\n\n• item one continues here\n• item two\n\na · b\nc · d\n\nline 1\nline 2');
});
