/** The statistics page as HTML. No scripts, and nothing loaded from elsewhere. */
import { PROJECTS, TOPICS } from '../../config.js';

const OUTCOMES = {
  answered: 'Answered',
  partial: 'Partly answered',
  'not-covered': 'Not covered by the documents',
  'off-topic': 'Off-topic',
  chat: 'Greeting or small talk',
  'model-failed': 'No usable AI answer',
  'no-passages': 'Passages could not be loaded',
};
const LIVE = { live: 'Read from GitHub', stored: 'Read less than 15 minutes before', failed: 'GitHub did not answer', off: 'No GitHub token set' };
const MODEL_NAMES = { gemma: 'Gemma 4 26B', glm: 'GLM 4.7 Flash (backup)', 'gpt-oss': 'gpt-oss-20b' };
const NAMES = new Map(PROJECTS.map((p) => [p.id, p.name]));
const TOPIC_NAMES = new Map(TOPICS.map((t) => [t.id, t.name]));

/** Every value goes through here: questions are typed by strangers. */
const esc = (value) => String(value).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const count = (n, noun) => `${n} ${noun}${n === 1 ? '' : 's'}`;
const percent = (part, whole) => (whole === 0 ? '0%' : `${Math.round((100 * part) / whole)}%`);
const seconds = (ms) => (ms === null ? 'no data' : `${(ms / 1000).toFixed(1)} s`);
const shortDay = (day) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

const tile = (label, value, note) => `<div class="tile"><h2>${esc(label)}</h2><p class="value">${esc(value)}</p><p class="muted">${esc(note)}</p></div>`;

/** Rows of name, bar and number. */
function bars(rows, total) {
  if (rows.length === 0) return '<p class="muted">No questions in this period.</p>';
  const max = Math.max(...rows.map((r) => r.count));
  const row = (r) => `<tr><th scope="row">${esc(r.name)}</th><td class="track"><div class="bar" style="width:${(100 * r.count) / max}%"></div></td><td class="number">${r.count} <span class="muted">${percent(r.count, total)}</span></td></tr>`;
  return `<table class="bars">${rows.map(row).join('')}</table>`;
}

function dailyChart(daily) {
  const max = Math.max(1, ...daily.map((d) => d.count));
  const column = (d) => `<div class="column" title="${esc(shortDay(d.day))}: ${count(d.count, 'question')}"><div style="height:${(100 * d.count) / max}%"></div></div>`;
  return `<figure>
<div class="scale muted">${max}</div>
<div class="columns" role="img" aria-label="Questions per day; the table below has the numbers">${daily.map(column).join('')}</div>
<div class="days muted"><span>${esc(shortDay(daily[0].day))}</span><span>${esc(shortDay(daily.at(-1).day))}</span></div>
</figure>
<details><summary>Show as a table</summary><table class="plain"><tr><th>Day (UTC)</th><th class="number">Questions</th></tr>${daily.map((d) => `<tr><td>${esc(d.day)}</td><td class="number">${d.count}</td></tr>`).join('')}</table></details>`;
}

const STYLE = `
:root{color-scheme:light dark;--page:#f6f6f9;--card:#fff;--ink:#1f1d33;--muted:#5d5a73;--line:#dcdbe6;--mark:#2f7683}
@media (prefers-color-scheme:dark){:root{--page:#16151f;--card:#201f2c;--ink:#f0eff7;--muted:#aeabc2;--line:#3a3850;--mark:#4fa3b1}}
*{box-sizing:border-box}
body{margin:0;background:var(--page);color:var(--ink);font:16px/1.5 system-ui,sans-serif}
main{max-width:960px;margin:0 auto;padding:32px 16px 64px}
h1{font-size:1.6rem;margin:0}
h2{font-size:1rem;margin:0 0 12px}
a{color:var(--mark)}
nav{display:flex;gap:8px;margin:16px 0 24px}
nav a{padding:6px 14px;border:1px solid var(--line);border-radius:8px;text-decoration:none;color:var(--ink);background:var(--card)}
nav a[aria-current]{border-color:var(--mark);box-shadow:inset 0 0 0 1px var(--mark)}
.muted{color:var(--muted);font-size:.875rem;margin:0}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:16px}
.tile,section{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px 20px}
.tile h2{font-size:.875rem;font-weight:600;color:var(--muted);margin:0}
.value{font-size:1.75rem;font-weight:650;margin:2px 0}
section{margin-top:16px}
.notice{border-color:var(--mark)}
figure{margin:0}
.scale{border-bottom:1px solid var(--line)}
.columns{display:flex;gap:2px;height:140px;border-bottom:1px solid var(--muted)}
.column{flex:1;display:flex;align-items:flex-end;justify-content:center}
.column:hover{background:var(--line)}
.column div{width:100%;max-width:24px;background:var(--mark);border-radius:4px 4px 0 0}
.days{display:flex;justify-content:space-between;margin-top:4px}
table{border-collapse:collapse;width:100%}
th{font-weight:400;text-align:left}
th,td{padding:6px 0;vertical-align:middle}
.bars th{width:38%;padding-right:12px}
.bars .number{width:92px}
.bar{height:14px;background:var(--mark);border-radius:0 4px 4px 0}
.number{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
.plain th{font-weight:600}
.plain tr+tr>*{border-top:1px solid var(--line)}
details{margin-top:12px}
summary{cursor:pointer}
.when{width:90px;color:var(--muted);font-size:.875rem}
.question{overflow-wrap:anywhere}
`;

/**
 * @param {object} stats from the usage store
 * @param {number[]} ranges periods to choose from, in days
 */
export function renderStats(stats, ranges) {
  const { days, daily, outcomes, projects, topics, live, models, speed, today, busyDays, unanswered } = stats;
  const total = daily.reduce((sum, d) => sum + d.count, 0);
  const got = outcomes.filter((o) => o.name === 'answered' || o.name === 'partial').reduce((sum, o) => sum + o.count, 0);
  const named = (rows, names) => rows.map((r) => ({ ...r, name: names(r.name) }));

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Chatbot statistics</title><style>${STYLE}</style></head>
<body><main>
<h1>Chatbot statistics</h1>
<p class="muted">Days run from midnight to midnight UTC. Automatic answer tests are left out, except from today's limits.</p>
<nav aria-label="Period">${ranges.map((r) => `<a href="?days=${r}"${r === days ? ' aria-current="page"' : ''}>${r} days</a>`).join('')}</nav>
${busyDays >= 3 ? `<section class="notice"><h2>Time to think about a bigger allowance</h2><p>The bot reached 70% of its daily limit on ${busyDays} of the last 7 days.</p></section><br>` : ''}
<div class="grid">
${tile('Questions', total, `in the last ${days} days`)}
${tile('Answered', percent(got, total), `${got} fully or partly`)}
${tile('Usual reply time', seconds(speed.median), speed.slow === null ? '' : `9 in 10 within ${seconds(speed.slow)}`)}
${tile("Today's limit", `${today.asked} of ${today.limit}`, `about ${percent(today.neurons, today.allowance)} of the free AI allowance`)}
</div>
<section><h2>Questions per day</h2>${dailyChart(daily)}</section>
<section><h2>What happened to them</h2>${bars(named(outcomes, (n) => OUTCOMES[n] ?? n), total)}</section>
<section><h2>What they were about</h2>${bars(named(topics, (n) => TOPIC_NAMES.get(n) ?? n), topics.reduce((sum, t) => sum + t.count, 0))}<p class="muted">Guessed by the chatbot's own topic model, which is sometimes wrong. Questions from before it was added are not counted here.</p></section>
<section><h2>Live data from GitHub</h2>${bars(named(live, (n) => LIVE[n] ?? n), live.reduce((sum, l) => sum + l.count, 0))}<p class="muted">Only questions about recent activity need it. If GitHub stops answering, the token may have expired: replace GITHUB_MCP_TOKEN in Cloudflare.</p></section>
<section><h2>Projects named in the question</h2>${bars(named(projects, (n) => (n === '' ? 'No project named' : (NAMES.get(n) ?? n))), total)}<p class="muted">A question can name more than one project.</p></section>
<section><h2>Model that answered</h2>${bars(named(models, (n) => MODEL_NAMES[n] ?? n), models.reduce((sum, m) => sum + m.count, 0))}</section>
<section><h2>Questions the documents do not cover</h2>
${unanswered.length === 0 ? '<p class="muted">None in the last 30 days.</p>' : `<p class="muted">They show what is missing. Each is deleted after 30 days. The newest ${unanswered.length} are listed.</p><table class="plain">${unanswered.map((u) => `<tr><td class="when">${esc(shortDay(u.day))}</td><td class="question">${esc(u.question)}</td></tr>`).join('')}</table>`}
</section>
<p class="muted" style="margin-top:24px">Visits, chat openings, source clicks and "Was this helpful?" votes are in <a href="https://shimi-g.goatcounter.com" rel="noreferrer">GoatCounter</a>.</p>
</main></body></html>`;
}
