import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { PROJECTS, TOPICS } from '../config.js';
import { handle } from '../worker/src/handler.js';
import { LIVE_TOPIC, SERVER_URL, recentActivity } from '../worker/src/live-activity.js';
import { callTool } from '../worker/src/mcp-client.js';
import { createUsageStore } from '../worker/src/usage-store.js';

const quiet = (t) => t.mock.method(console, 'warn', () => {});

function newStore() {
  const db = new DatabaseSync(':memory:');
  return createUsageStore({ exec: (query, ...params) => { const rows = db.prepare(query).all(...params); return { toArray: () => rows }; } });
}

/** The usage object with a clock that the test can move. */
function usageAt(clock = { now: Date.parse('2026-12-30T12:00:00Z') }) {
  const store = newStore();
  return { clock, recentLive: async (keys) => store.recentLive(keys, clock.now), keepLive: async (entries) => store.keepLive(entries, clock.now) };
}

const commit = (date, message) => ({ commit: { message, author: { date }, committer: { date } } });

/** A stand-in for GitHub's MCP server. It replies as a stream, as the real one does. */
function github({ commits = {}, releases = {}, fail = () => false } = {}) {
  const calls = [];
  const fetchFn = async (url, { headers, body }) => {
    const { id, params } = JSON.parse(body);
    const { repo } = params.arguments;
    calls.push({ url: String(url), headers, params });
    if (fail(repo)) return new Response('unavailable', { status: 503 });
    const send = (message) => new Response(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id, ...message })}\n\n`, { headers: { 'content-type': 'text/event-stream' } });
    const result = (value) => send({ result: { resultType: 'complete', content: [{ type: 'text', text: JSON.stringify(value) }] } });
    if (params.name === 'list_commits') return result(commits[repo] ?? []);
    return releases[repo] ? result(releases[repo]) : send({ error: { code: 0, message: 'failed to get latest release: 404 Not Found []' } });
  };
  return { calls, fetchFn };
}

test('a tool call has everything the 2026-07-28 protocol asks for, in one request', async () => {
  const { calls, fetchFn } = github();
  await callTool({ url: SERVER_URL, headers: { authorization: 'Bearer t' } }, 'list_commits', { owner: 'ShimiG', repo: 'x' }, { inHeaders: ['owner', 'repo'], fetchFn });
  assert.equal(calls.length, 1);
  const [{ headers, params }] = calls;
  assert.equal(headers['mcp-method'], 'tools/call');
  assert.equal(headers['mcp-name'], 'list_commits');
  assert.equal(headers['mcp-param-repo'], 'x');
  assert.equal(headers['mcp-protocol-version'], params._meta['io.modelcontextprotocol/protocolVersion']);
});

test('the reply may be JSON or a stream, and every kind of failure is an error', async () => {
  const call = (body, type = 'application/json', status = 200) =>
    callTool({ url: SERVER_URL, headers: {} }, 'x', {}, { fetchFn: async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'content-type': type } }) });
  const good = { id: 1, result: { content: [{ type: 'text', text: 'hi' }] } };
  assert.equal(await call(good), 'hi');
  assert.equal(await call(`data: {"method":"notifications/progress"}\r\n\r\ndata: ${JSON.stringify(good)}\r\n\r\n`, 'text/event-stream'), 'hi');
  await assert.rejects(call({ id: 1, error: { message: 'no such tool' } }), /no such tool/);
  await assert.rejects(call({ id: 1, result: { isError: true, content: [{ type: 'text', text: 'broken' }] } }), /broken/);
  await assert.rejects(call({ id: 1, result: { resultType: 'input_required' } }), /input_required/);
  await assert.rejects(call('data: {"method":"x"}\n\n', 'text/event-stream'), /no reply/);
  await assert.rejects(call('Bad credentials', 'text/plain', 401), /HTTP 401/);
  await assert.rejects(call('x'.repeat(200_001)), /too large/);
});

test('one project: commits without merges, and the latest release', async () => {
  const { calls, fetchFn } = github({
    commits: { 'music-manager': [commit('2026-12-28T10:00:00Z', 'Merge pull request #1 from x'), commit('2026-12-27T10:00:00Z', 'Fix sync\n\nLong explanation')] },
    releases: { 'music-manager': { tag_name: 'v2.0.0', published_at: '2026-12-01T00:00:00Z' } },
  });
  const { status, passages } = await recentActivity(['music-manager'], { token: 't', usage: usageAt(), fetchFn });
  assert.equal(status, 'live');
  assert.equal(passages.length, 1);
  assert.match(passages[0].text, /2026-12-27: Fix sync\nLatest release on GitHub: v2\.0\.0, published 2026-12-01\./);
  assert.doesNotMatch(passages[0].text, /Merge|Long explanation/);
  assert.equal(passages[0].sourceUrl, 'https://github.com/ShimiG/music-manager/commits');
  for (const { url, headers } of calls) {
    assert.equal(url, SERVER_URL);
    assert.equal(headers['x-mcp-readonly'], 'true');
  }
});

test('no project named: every project, the latest change first', async () => {
  const { calls, fetchFn } = github({ commits: { 'is-it-real': [commit('2026-12-20T10:00:00Z', 'Older')], 'portfolio-rag': [commit('2026-12-30T10:00:00Z', 'Newest')] } });
  const { passages } = await recentActivity([], { token: 't', usage: usageAt(), fetchFn });
  assert.deepEqual(passages.slice(0, 2).map((p) => p.projectId), ['portfolio-rag', 'is-it-real']);
  assert.equal(calls.length, PROJECTS.length);
  assert.ok(calls.every((c) => c.params.name === 'list_commits'));
});

test('edits to documents do not hide what was built, but still count as the last change', async () => {
  const { fetchFn } = github({ commits: { 'is-it-real': [commit('2026-12-28T10:00:00Z', 'docs: update README'), commit('2026-12-26T10:00:00Z', 'Calmer panel')] } });
  const { passages } = await recentActivity(['is-it-real'], { token: 't', usage: usageAt(), fetchFn });
  assert.match(passages[0].text, /by date:\n2026-12-26: Calmer panel\n2026-12-28: the newest change of any kind/);
  assert.doesNotMatch(passages[0].text, /README/);
});

test('replies are used again for 15 minutes', async () => {
  const usage = usageAt();
  const { calls, fetchFn } = github();
  const ask = async () => (await recentActivity(['is-it-real'], { token: 't', usage, fetchFn })).status;
  assert.deepEqual([await ask(), await ask(), calls.length], ['live', 'stored', 2]);
  usage.clock.now += 15 * 60_000;
  assert.deepEqual([await ask(), calls.length], ['live', 4]);
});

test('with one project missing nothing live is used, and the rest is not asked for again', async (t) => {
  quiet(t);
  let broken = true;
  const usage = usageAt();
  const { calls, fetchFn } = github({ fail: (repo) => broken && repo === 'music-manager' });
  assert.deepEqual(await recentActivity([], { token: 't', usage, fetchFn }), { status: 'failed', passages: [] });
  broken = false;
  const asked = calls.length;
  assert.equal((await recentActivity([], { token: 't', usage, fetchFn })).passages.length, PROJECTS.length);
  assert.equal(calls.length, asked + 1);
});

test('without a token nothing is sent', async () => {
  const { calls, fetchFn } = github();
  assert.deepEqual(await recentActivity([], { usage: usageAt(), fetchFn }), { status: 'off', passages: [] });
  assert.equal(calls.length, 0);
});

/** Asks the whole service, with GitHub and the site replaced. */
async function ask(body, { fail, replies, token = 't' } = {}) {
  const { calls, fetchFn } = github({ fail, commits: { 'music-manager': [commit('2026-12-28T10:00:00Z', 'Fix sync')] } });
  const out = { calls, prompts: [], recorded: [] };
  const passage = { projectId: 'music-manager', projectName: 'Music Manager', section: 'Status', sourceUrl: 'https://x', text: 'Released.' };
  const res = await handle(
    new Request('https://w.test/ask', { method: 'POST', headers: { origin: 'https://o.test' }, body: JSON.stringify({ passages: ['a1b2c3d4e5f60718'], topic: LIVE_TOPIC, ...body }) }),
    { ALLOWED_ORIGIN: 'https://o.test', SITE: 'https://o.test/s/', GITHUB_MCP_TOKEN: token },
    {
      usage: { ...usageAt(), admit: async () => 'ok', record: async (e) => { out.recorded.push(e); } },
      ai: { run: async (_, { messages }) => { out.prompts.push(messages[1].content); return { choices: [{ message: { content: replies ?? 'OUTCOME: answered\nSync was fixed [1].' }, finish_reason: 'stop' }] }; } },
      waitUntil: () => {},
      fetchFn: (url, options) => (String(url) === SERVER_URL ? fetchFn(url, options) : Promise.resolve(Response.json(passage))),
    },
  );
  return { ...out, json: await res.json() };
}

test('an answer from live data has a source marked as live', async () => {
  const r = await ask({ question: 'What changed lately in Music Manager?' });
  assert.deepEqual(r.json.sources, [{ key: 'live-music-manager', projectName: 'Music Manager', section: 'Recent changes', sourceUrl: 'https://github.com/ShimiG/music-manager/commits', live: true }]);
  assert.match(r.prompts[0], /\[1\] Music Manager - Recent changes\nLive from GitHub[\s\S]*\[2\] Music Manager - Status/);
  assert.equal(r.recorded[0].live, 'live');
});

test('when GitHub fails the documents answer, and the model is told why', async (t) => {
  quiet(t);
  for (const [options, live] of [[{ fail: () => true }, 'failed'], [{ token: undefined }, 'off']]) {
    if (live === 'off') options.token = '';
    const r = await ask({ question: 'What changed lately in Music Manager?' }, { ...options, replies: 'OUTCOME: partial\nIt is released [1].' });
    assert.equal(r.json.sources[0].section, 'Status');
    assert.match(r.prompts[0], /could not be loaded just now/);
    assert.equal(r.recorded[0].live, live);
  }
});

test('a follow-up is about the project of the earlier question', async () => {
  const r = await ask({ question: 'Any recent commits?', previous: ['What is Is It Real?', 'And Music Manager?'] });
  assert.ok(r.calls.every((c) => c.params.arguments.repo === 'music-manager'));
});

test('other topics never reach GitHub', async () => {
  const r = await ask({ question: 'What changed lately?', topic: 'status' });
  assert.equal(r.calls.length, 0);
  assert.doesNotMatch(r.prompts[0], /could not be loaded/);
  assert.equal(r.recorded[0].live, null);
  assert.ok(TOPICS.some((topic) => topic.id === LIVE_TOPIC));
});
