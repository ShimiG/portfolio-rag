import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { STATS } from '../config.js';
import { countEndpoint } from '../src/stats/page-stats.js';
import { EVENTS, countEvent } from '../src/stats/events.js';

afterEach(() => {
  delete globalThis.goatcounter;
});

test('counting is off without a site code and uses the site address with one', () => {
  assert.equal(countEndpoint(''), null);
  assert.equal(countEndpoint('my-site'), 'https://my-site.goatcounter.com/count');
});

test('a site code that is a whole address is rejected', () => {
  for (const bad of ['https://my-site.goatcounter.com', 'my-site.goatcounter.com', 'evil.com/x', 'My Site', '-a']) {
    assert.throws(() => countEndpoint(bad), /not a GoatCounter site code/);
  }
});

test('the configured site code is valid', () => {
  assert.doesNotThrow(() => countEndpoint(STATS.siteCode));
});

test('an event sends its fixed name and nothing else', () => {
  const sent = [];
  globalThis.goatcounter = { count: (vars) => sent.push(vars) };
  countEvent('opened');
  countEvent('notFound');
  assert.deepEqual(sent, [
    { event: true, path: 'chat-opened', title: 'Chat opened', no_session: false },
    { event: true, path: 'chat-not-found', title: 'Question: nothing found', no_session: true },
  ]);
});

test('free text cannot be counted as an event', () => {
  globalThis.goatcounter = { count: () => assert.fail('must not count') };
  assert.throws(() => countEvent('Is Shimi married?'), /Unknown event/);
});

test('a missing or failing counter never breaks the chat', () => {
  countEvent('opened');
  globalThis.goatcounter = {}; // settings only: the script was blocked
  countEvent('opened');
  globalThis.goatcounter = { count: () => { throw new Error('blocked'); } };
  countEvent('opened');
});

test('event names are unique and do not look like page addresses', () => {
  const paths = Object.values(EVENTS).map((e) => e.path);
  assert.equal(new Set(paths).size, paths.length);
  for (const p of paths) assert.match(p, /^chat-[a-z-]+$/);
});
