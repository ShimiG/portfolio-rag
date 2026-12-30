import { test } from 'node:test';
import assert from 'node:assert/strict';
import { namePerson } from '../src/person.js';

test('names Shimi when the visitor says you or your', () => {
  assert.equal(namePerson('Where have you worked before?'), 'Where has Shimi worked before?');
  assert.equal(namePerson('Do you speak Russian?'), 'does Shimi speak Russian?');
  assert.equal(namePerson('Tell me about yourself'), 'Tell me about Shimi');
  assert.equal(namePerson('What is your background?'), "What is Shimi's background?");
});

test('leaves requests addressed to the chat alone', () => {
  assert.equal(namePerson('Can you tell me about your experience?'), "Can you tell me about Shimi's experience?");
  assert.equal(namePerson('Do you know who made this?'), 'Do you know who made this?');
});

test('names Shimi for him and his', () => {
  assert.equal(namePerson('why should I hire him then?'), 'why should I hire Shimi then?');
  assert.equal(namePerson('what is his best project?'), "what is Shimi's best project?");
  assert.equal(namePerson('What is the history of this?'), 'What is the history of this?');
});

test('leaves other questions unchanged', () => {
  assert.equal(namePerson('Who is Shimi?'), 'Who is Shimi?');
  assert.equal(namePerson('Does it work with YouTube?'), 'Does it work with YouTube?');
});
