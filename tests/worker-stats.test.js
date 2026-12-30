import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { handle } from '../worker/src/handler.js';
import { createUsageStore } from '../worker/src/usage-store.js';

function memorySql() {
  const db = new DatabaseSync(':memory:');
  return { exec: (query, ...params) => { const rows = db.prepare(query).all(...params); return { toArray: () => rows }; } };
}

const NOW = Date.parse('2027-01-10T12:00:00Z');
const DAY = 86_400_000;
const PASSWORD = 'correct-horse-battery-staple';
const entry = { outcome: 'answered', projects: [], ms: 2000, model: 'gemma', tokensIn: 2500, tokensOut: 200 };

/** Opens the page with the real store behind it. */
async function open({ store = createUsageStore(memorySql()), password = PASSWORD, login = `shimi:${PASSWORD}`, query = '', method = 'GET' } = {}) {
  const headers = login === null ? {} : { authorization: `Basic ${Buffer.from(login).toString('base64')}` };
  const request = new Request(`https://worker.test/stats${query}`, { method, headers });
  const response = await handle(request, { STATS_PASSWORD: password }, { usage: { stats: async (days) => store.stats(days, NOW) } });
  return { code: response.status, headers: response.headers, body: await response.text() };
}

test('the page opens only with the password', async () => {
  assert.equal((await open()).code, 200);
  for (const login of [null, 'shimi:wrong', 'shimi', `${PASSWORD}:`]) {
    const { code, headers, body } = await open({ login });
    assert.equal(code, 401);
    assert.match(headers.get('www-authenticate'), /^Basic /);
    assert.doesNotMatch(body, /Questions/);
  }
});

test('the page stays closed without a good password', async () => {
  for (const password of [undefined, '', 'short']) assert.equal((await open({ password: password ?? '', login: `x:${password ?? ''}` })).code, 503);
});

test('the page is not cached, runs no scripts and gives no other website access', async () => {
  const { headers } = await open();
  assert.equal(headers.get('cache-control'), 'no-store');
  assert.match(headers.get('content-security-policy'), /default-src 'none'/);
  assert.equal(headers.get('access-control-allow-origin'), null);
});

test('the numbers cover the chosen period and leave out tests', () => {
  const store = createUsageStore(memorySql());
  store.record({ ...entry, projects: ['music-manager', 'job-agents'], ms: 1000 }, NOW);
  store.record({ ...entry, outcome: 'not-covered', ms: 3000, question: 'Any hobbies?' }, NOW - DAY);
  store.record({ ...entry, model: 'glm', ms: 9000 }, NOW - 8 * DAY);
  store.record({ ...entry, test: true }, NOW);
  store.record(entry, Date.parse('2026-12-29T10:00:00Z')); // before the launch

  const week = store.stats(7, NOW);
  assert.equal(week.daily.length, 7);
  assert.deepEqual(week.daily.slice(-2).map((d) => ({ ...d })), [{ day: '2027-01-09', count: 1 }, { day: '2027-01-10', count: 1 }]);
  assert.deepEqual(Object.fromEntries(week.outcomes.map((o) => [o.name, o.count])), { answered: 1, 'not-covered': 1 });
  assert.deepEqual(Object.fromEntries(week.projects.map((p) => [p.name, p.count])), { 'music-manager': 1, 'job-agents': 1, '': 1 });
  assert.deepEqual(week.unanswered, [{ day: '2027-01-09', question: 'Any hobbies?' }]);
  // Two questions today, one of them a test: both use the allowance.
  assert.equal(Math.round(week.today.neurons), 56);

  const month = store.stats(30, NOW);
  assert.equal(month.daily.reduce((n, d) => n + d.count, 0), 3);
  assert.deepEqual(month.speed, { median: 3000, slow: 3000 });
});

test('three busy days in a week are pointed out', async () => {
  const store = createUsageStore(memorySql(), { perDay: 10, perMinute: 100, unansweredDays: 30 });
  const fill = (day) => { for (let i = 0; i < 7; i++) store.admit('v', NOW - day * DAY); };
  fill(2);
  fill(1);
  assert.doesNotMatch((await open({ store })).body, /bigger allowance/);
  fill(0);
  assert.match((await open({ store })).body, /bigger allowance/);
});

test('a question is shown as text, never as HTML', async () => {
  const store = createUsageStore(memorySql());
  store.record({ ...entry, outcome: 'not-covered', question: '<img src=x onerror="alert(1)">' }, NOW);
  const { body } = await open({ store });
  assert.doesNotMatch(body, /<img/);
  assert.match(body, /&#60;img/);
});

test('a table from before the test mark is extended and keeps its rows', () => {
  const sql = memorySql();
  sql.exec('CREATE TABLE questions (id INTEGER PRIMARY KEY, at TEXT NOT NULL, outcome TEXT NOT NULL, projects TEXT NOT NULL, ms INTEGER NOT NULL, model TEXT, tokens_in INTEGER, tokens_out INTEGER)');
  sql.exec("INSERT INTO questions (at, outcome, projects, ms) VALUES ('2027-01-10T10:00:00.000Z', 'answered', '', 5)");
  createUsageStore(sql).record(entry, NOW);
  assert.equal(createUsageStore(sql).stats(7, NOW).daily.at(-1).count, 2);
});

test('an unknown period falls back to 30 days', async () => {
  assert.match((await open({ query: '?days=9999' })).body, /in the last 30 days/);
  assert.equal((await open({ method: 'POST' })).code, 405);
});

test('topics are counted by name, also in a table from before topics existed', async () => {
  const sql = memorySql();
  sql.exec('CREATE TABLE questions (id INTEGER PRIMARY KEY, at TEXT NOT NULL, outcome TEXT NOT NULL, projects TEXT NOT NULL, ms INTEGER NOT NULL, model TEXT, tokens_in INTEGER, tokens_out INTEGER, test INTEGER NOT NULL DEFAULT 0)');
  sql.exec("INSERT INTO questions (at, outcome, projects, ms) VALUES ('2027-01-09T12:00:00.000Z', 'answered', '', 5)");
  const store = createUsageStore(sql);
  store.record({ ...entry, topic: 'fit' }, NOW);
  store.record({ ...entry, topic: 'fit' }, NOW);
  const { topics, outcomes } = store.stats(7, NOW);
  assert.deepEqual(topics.map((t) => ({ ...t })), [{ name: 'fit', count: 2 }]);
  assert.equal(outcomes[0].count, 3);
  assert.match((await open({ store })).body, /Hiring fit/);
});
