import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ANSWERS } from '../config.js';
import { STRINGS } from '../src/chat-widget/strings.js';
import { askService, translateQuestion, answerParts } from '../src/chat-widget/answer-client.js';

const input = { question: 'And does it use MCP?', chunks: [{ key: 'a1', text: 'secret' }, { key: 'b2' }], previous: ['Is it deployed?'], about: ['music-manager'], topic: 'integrations' };
const service = 'https://service.test';

test('sends the question, passage keys, earlier questions and topic, and nothing else', async () => {
  let sent;
  const reply = { status: 'answer', outcome: 'answered', answer: 'No [1].', sources: [{}] };
  const got = await askService(service, input, async (url, options) => {
    sent = { url: String(url), body: JSON.parse(options.body) };
    return Response.json(reply);
  });
  assert.deepEqual(got, reply);
  assert.deepEqual(sent, { url: 'https://service.test/ask', body: { question: input.question, passages: ['a1', 'b2'], previous: input.previous, about: ['music-manager'], topic: 'integrations' } });
});

test('a limit is passed on, and every failure becomes a status instead of an error', async () => {
  const status = async (fetchFn) => (await askService(service, input, fetchFn)).status;
  assert.equal(await status(async () => Response.json({ status: 'daily-limit' }, { status: 429 })), 'daily-limit');
  assert.equal(await status(async () => { throw new Error('offline'); }), 'unreachable');
  assert.equal(await status(async () => new Response('<h1>Error 1101</h1>', { status: 500 })), 'unreachable');
  assert.equal(await status(async () => Response.json(null)), 'unreachable');
  assert.equal(await status(async () => Response.json({ status: 'answer' })), 'unreachable');
});

test('splits an answer into text, source marks and the LinkedIn link', () => {
  assert.deepEqual(answerParts('It runs [1][2]. See https://www.linkedin.com/in/shimi-goldshlak/.', 2), [
    { text: 'It runs' }, { source: 1 }, { source: 2 }, { text: '. See ' }, { link: 'https://www.linkedin.com/in/shimi-goldshlak/' }, { text: '.' },
  ]);
});

test('other addresses stay text and unknown marks are dropped', () => {
  assert.deepEqual(answerParts('See https://evil.test/ [3].', 2), [{ text: 'See https://evil.test/' }, { text: '.' }]);
  assert.deepEqual(answerParts('https://www.linkedin.com/in/someone-else/', 0), [{ text: 'https://www.linkedin.com/in/someone-else/' }]);
});

test('the configured service is empty or an https address', () => {
  assert.match(ANSWERS.service, /^$|^https:\/\/[a-z0-9.-]+$/);
});

test('a translation is passed on, and every failure becomes a status', async () => {
  const get = (reply) => translateQuestion(service, 'שלום', async () => reply());
  assert.deepEqual(await get(() => Response.json({ status: 'ok', english: 'Hello' })), { status: 'ok', english: 'Hello' });
  assert.deepEqual(await get(() => Response.json({ status: 'daily-limit' })), { status: 'daily-limit' });
  assert.deepEqual(await get(() => Response.json({ status: 'ok' })), { status: 'unreachable' });
  assert.deepEqual(await get(() => { throw new Error('offline'); }), { status: 'unreachable' });
});

test('every text around an answer exists in Hebrew too', () => {
  for (const key of Object.keys(STRINGS.en)) assert.match(STRINGS.he[key], /[א-ת]/, key);
});
