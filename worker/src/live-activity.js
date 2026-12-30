/**
 * Recent activity from GitHub, through GitHub's own MCP server.
 *
 * Which tool is called, and with what, is decided here from fixed lists and
 * never by a visitor or the AI model: two read-only tools, and only the
 * repositories in config.js.
 */
import { OWNER, PROJECTS } from '../../config.js';
import { callTool } from './mcp-client.js';

/** The topic that needs live data (see TOPICS in config.js). */
export const LIVE_TOPIC = 'activity';
export const SERVER_URL = 'https://api.githubcopilot.com/mcp/';
const TOOLS = ['list_commits', 'get_latest_release'];

/** For all calls of one question together. */
const TIMEOUT_MS = 3000;
const MAX_MESSAGE = 140;
const ABOUT_DOCUMENTS = /^docs\b|readme|_FAQ|\bFAQ\b/i;

const REPOS = PROJECTS.map(({ id, name, repo }) => ({ id, name, repo: repo ?? 'portfolio-rag' }));
const day = (date) => String(date).slice(0, 10);

/** @param {string} text reply of list_commits @returns {{ day: string, message: string }[]} newest first, without merges */
function readCommits(text) {
  return JSON.parse(text)
    .map(({ commit }) => ({ day: day(commit.committer?.date ?? commit.author.date), message: commit.message.split('\n', 1)[0].slice(0, MAX_MESSAGE) }))
    .filter((c) => !/^Merge (pull request|branch|remote)/.test(c.message));
}

/** @returns {Promise<{ tag: string, day: string } | null>} null when the project has no release */
async function latestRelease(call, args) {
  let text;
  try {
    text = await call('get_latest_release', args);
  } catch (err) {
    // GitHub answers "404 Not Found" when nothing was released.
    if (/\b404\b/.test(err.message)) return null;
    throw err;
  }
  const release = JSON.parse(text);
  return { tag: release.tag_name, day: day(release.published_at) };
}

function toPassage({ project, commits, release }, asOf, shown) {
  const lines = [`Live from GitHub, as of ${new Date(asOf).toISOString().slice(0, 16).replace('T', ' ')} UTC. Newest changes to ${project.name}, by date:`];
  if (commits.length === 0) lines.push('No recent changes found.');
  // Visitors want to know what was built, so edits to documents wait for last.
  const built = commits.filter((c) => !ABOUT_DOCUMENTS.test(c.message));
  const listed = built.length > 0 ? built : commits;
  for (const c of listed.slice(0, shown)) lines.push(`${c.day}: ${c.message}`);
  if (listed[0] !== commits[0]) lines.push(`${commits[0].day}: the newest change of any kind, an update to the documents.`);
  if (release) lines.push(`Latest release on GitHub: ${release.tag}, published ${release.day}.`);
  else if (release === null) lines.push('It has no release on GitHub.');
  return {
    key: `live-${project.id}`,
    projectId: project.id,
    projectName: project.name,
    section: 'Recent changes',
    sourceUrl: `https://github.com/${OWNER}/${project.repo}/commits`,
    text: lines.join('\n'),
    live: true,
  };
}

/**
 * @param {string[]} projectIds projects the question is about; empty means all
 * @param {object} services
 * @param {string} [services.token] GitHub token, a Cloudflare secret
 * @param {{ recentLive: (keys: string[]) => Promise<Record<string, { at: number, value: string }>>, keepLive: (entries: Record<string, string>) => Promise<void> }} services.usage
 * @param {typeof fetch} [services.fetchFn]
 * @returns {Promise<{ status: 'live' | 'stored' | 'failed' | 'off', passages: object[] }>} never throws
 */
export async function recentActivity(projectIds, { token, usage, fetchFn = fetch }) {
  if (!token) return { status: 'off', passages: [] };
  const named = REPOS.filter((r) => projectIds.includes(r.id));
  const one = named.length > 0;
  const projects = one ? named : REPOS;
  const keyOf = (project) => `${one ? 'project' : 'overview'}:${project.id}`;

  const server = {
    url: SERVER_URL,
    headers: { authorization: `Bearer ${token}`, 'x-mcp-readonly': 'true', 'x-mcp-tools': TOOLS.join(',') },
  };
  try {
    const signal = AbortSignal.timeout(TIMEOUT_MS);
    const call = (name, args) => callTool(server, name, args, { inHeaders: ['owner', 'repo'], fetchFn, signal });
    const stored = await usage.recentLive(projects.map(keyOf));
    const fresh = {};

    const loaded = await Promise.allSettled(
      projects.map(async (project) => {
        const known = stored[keyOf(project)];
        if (known) return { project, asOf: known.at, ...JSON.parse(known.value) };
        const args = { owner: OWNER, repo: project.repo };
        const [commits, release] = await Promise.all([
          call('list_commits', { ...args, perPage: one ? 20 : 10, fields: ['commit'] }).then(readCommits),
          one ? latestRelease(call, args) : undefined,
        ]);
        fresh[keyOf(project)] = JSON.stringify({ commits, release });
        return { project, asOf: Date.now(), commits, release };
      }),
    );
    // Kept also when another project failed, so the next question asks for less.
    if (Object.keys(fresh).length > 0) await usage.keepLive(fresh);
    // All or nothing: with one project missing, "the latest change" could be wrong.
    const failed = loaded.find((l) => l.status === 'rejected');
    if (failed) throw failed.reason;

    const newest = (p) => p.commits[0]?.day ?? '';
    const passages = loaded
      .map((l) => l.value)
      .sort((a, b) => newest(b).localeCompare(newest(a)))
      .map((p) => toPassage(p, p.asOf, one ? 8 : 3));
    return { status: Object.keys(fresh).length > 0 ? 'live' : 'stored', passages };
  } catch (err) {
    console.warn(`github mcp: ${err.message}`);
    return { status: 'failed', passages: [] };
  }
}
