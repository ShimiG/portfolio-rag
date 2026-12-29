import { test } from 'node:test';
import assert from 'node:assert/strict';
import { typingTimes, restOfWord } from '../src/chat-widget/typing.js';

test('gives every character a time, in order', () => {
  const times = typingTimes('Hello there.');
  assert.equal(times.length, 12);
  assert.ok(times.every((t, i) => i === 0 || t > times[i - 1]));
});

test('pauses after a sentence, but not inside a version number', () => {
  const gapAfter = (text, i) => typingTimes(text)[i + 1] - typingTimes(text)[i];
  assert.ok(gapAfter('Yes. It is', 3) > gapAfter('Yes. It is', 0));
  assert.equal(gapAfter('v2.0', 2), gapAfter('v2.0', 0));
});

test('types a long answer within the time limit', () => {
  const times = typingTimes('A sentence, with a pause. '.repeat(80), 5000);
  assert.ok(times.at(-1) <= 5000.001);
});

test('handles an empty text', () => {
  assert.deepEqual(typingTimes(''), []);
});

test('finds the rest of the word being typed', () => {
  assert.equal(restOfWord('Music Manager', 7), 'anager');
  assert.equal(restOfWord('Music Manager', 5), '');
  assert.equal(restOfWord('Music Manager', 6), '');
  assert.equal(restOfWord('Music Manager', 0), '');
});
