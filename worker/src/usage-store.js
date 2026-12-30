/**
 * The limits and the usage table. Plain code over an SQLite handle, so it can
 * be tested without Cloudflare; usage.js connects it to the real storage.
 */
import { LIMITS } from './limits.js';
import { DAILY_NEURONS, neuronsUsed } from './models.js';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** The chat got AI answers at this time. Everything earlier was a test. */
const LAUNCH = '2026-12-29T12:52:00.000Z';
/** Share of the daily limit from which a day counts as busy. */
const BUSY = 0.7;
const MAX_LISTED = 100;
/** Live data from GitHub is used again for this long. */
const LIVE_FOR = 15 * MINUTE;

/** @param {number} now milliseconds */
export const utcDay = (now) => new Date(now).toISOString().slice(0, 10);

/**
 * @param {{ exec: (query: string, ...params: unknown[]) => { toArray: () => object[] } }} sql
 * @param {typeof LIMITS} [limits]
 */
export function createUsageStore(sql, limits = LIMITS) {
  sql.exec('CREATE TABLE IF NOT EXISTS days (day TEXT PRIMARY KEY, admitted INTEGER NOT NULL)');
  // One row per admitted question. Neither its text nor the IP address is
  // stored here.
  sql.exec(`CREATE TABLE IF NOT EXISTS questions (
    id INTEGER PRIMARY KEY,
    at TEXT NOT NULL,
    outcome TEXT NOT NULL,
    projects TEXT NOT NULL,
    ms INTEGER NOT NULL,
    model TEXT,
    tokens_in INTEGER,
    tokens_out INTEGER
  )`);
  // Added after the first deploy, so an existing table does not have them yet.
  const columns = sql.exec('PRAGMA table_info(questions)').toArray();
  if (!columns.some((c) => c.name === 'test')) sql.exec('ALTER TABLE questions ADD COLUMN test INTEGER NOT NULL DEFAULT 0');
  if (!columns.some((c) => c.name === 'topic')) sql.exec('ALTER TABLE questions ADD COLUMN topic TEXT');
  if (!columns.some((c) => c.name === 'live')) sql.exec('ALTER TABLE questions ADD COLUMN live TEXT');

  // Questions the documents do not cover: they show what is missing. Not
  // linked to the table above.
  sql.exec('CREATE TABLE IF NOT EXISTS unanswered (id INTEGER PRIMARY KEY, at INTEGER NOT NULL, question TEXT NOT NULL)');

  // The last reply from GitHub per project, public data only.
  sql.exec('CREATE TABLE IF NOT EXISTS live (key TEXT PRIMARY KEY, at INTEGER NOT NULL, value TEXT NOT NULL)');

  // Visitor -> times of recent questions. Kept in memory only.
  const recent = new Map();

  /**
   * Decides whether a question may go ahead, and counts it if so.
   * @returns {'ok' | 'visitor-limit' | 'daily-limit'}
   */
  function admit(visitor, now) {
    for (const [key, times] of recent) {
      const kept = times.filter((t) => now - t < MINUTE);
      if (kept.length > 0) recent.set(key, kept);
      else recent.delete(key);
    }
    const times = recent.get(visitor) ?? [];
    if (times.length >= limits.perMinute) return 'visitor-limit';
    recent.set(visitor, [...times, now]);

    // Adds one only while the day is below its limit, so it cannot overshoot.
    const counted = sql
      .exec(
        `INSERT INTO days (day, admitted) VALUES (?, 1)
         ON CONFLICT (day) DO UPDATE SET admitted = admitted + 1 WHERE admitted < ?
         RETURNING admitted`,
        utcDay(now),
        limits.perDay,
      )
      .toArray();
    return counted.length > 0 ? 'ok' : 'daily-limit';
  }

  /** @param {{ outcome: string, projects: string[], ms: number, model?: string, tokensIn?: number, tokensOut?: number, test?: boolean, topic?: string | null, live?: string | null, question?: string }} entry */
  function record({ outcome, projects, ms, model = null, tokensIn = null, tokensOut = null, test = false, topic = null, live = null, question }, now) {
    sql.exec(
      'INSERT INTO questions (at, outcome, projects, ms, model, tokens_in, tokens_out, test, topic, live) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      new Date(now).toISOString(),
      outcome,
      projects.join(','),
      Math.round(ms),
      model,
      tokensIn,
      tokensOut,
      test ? 1 : 0,
      topic,
      live,
    );
    if (question !== undefined) sql.exec('INSERT INTO unanswered (at, question) VALUES (?, ?)', now, question);
  }

  /** @returns {Record<string, { at: number, value: string }>} the kept replies that are still recent */
  function recentLive(keys, now) {
    const kept = {};
    for (const key of keys) {
      const [row] = sql.exec('SELECT at, value FROM live WHERE key = ? AND at > ?', key, now - LIVE_FOR).toArray();
      if (row) kept[key] = { at: row.at, value: row.value };
    }
    return kept;
  }

  /** @param {Record<string, string>} entries */
  function keepLive(entries, now) {
    for (const [key, value] of Object.entries(entries)) sql.exec('INSERT OR REPLACE INTO live (key, at, value) VALUES (?, ?, ?)', key, now, value);
  }

  const keep = limits.unansweredDays * DAY;

  /** Deletes question texts that have been kept long enough. */
  function purge(now) {
    sql.exec('DELETE FROM unanswered WHERE at <= ?', now - keep);
  }

  /** @returns {number | null} when the oldest question text must be deleted */
  function nextPurge() {
    const [{ oldest }] = sql.exec('SELECT MIN(at) AS oldest FROM unanswered').toArray();
    return oldest === null ? null : oldest + keep;
  }

  /**
   * The numbers for the statistics page.
   * @param {number} days length of the period, today included
   */
  function stats(days, now) {
    const firstDay = utcDay(now - (days - 1) * DAY);
    const since = firstDay > LAUNCH ? firstDay : LAUNCH;
    const rows = (query, ...params) => sql.exec(query, ...params).toArray();
    const visitors = 'FROM questions WHERE test = 0 AND at >= ?';
    const grouped = (column, extra = '') => rows(`SELECT ${column} AS name, COUNT(*) AS count ${visitors} ${extra} GROUP BY ${column} ORDER BY count DESC`, since);

    const perDay = new Map(grouped('substr(at, 1, 10)').map((r) => [r.name, r.count]));
    const daily = Array.from({ length: days }, (_, i) => utcDay(now - (days - 1 - i) * DAY)).map((day) => ({ day, count: perDay.get(day) ?? 0 }));

    const perProject = new Map();
    for (const { name, count } of grouped('projects')) {
      for (const id of name.split(',')) perProject.set(id, (perProject.get(id) ?? 0) + count);
    }
    const projects = [...perProject].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);

    const total = daily.reduce((sum, d) => sum + d.count, 0);
    const msAt = (share) => rows(`SELECT ms ${visitors} ORDER BY ms LIMIT 1 OFFSET ?`, since, Math.floor((total - 1) * share))[0].ms;

    // The allowance is shared with the answer tests, so these include them.
    const today = utcDay(now);
    const used = rows('SELECT model, SUM(tokens_in) AS tokensIn, SUM(tokens_out) AS tokensOut FROM questions WHERE at >= ? GROUP BY model', today);

    return {
      days,
      daily,
      outcomes: grouped('outcome'),
      projects,
      topics: grouped('topic', 'AND topic IS NOT NULL'),
      live: grouped('live', 'AND live IS NOT NULL'),
      models: grouped('model', 'AND model IS NOT NULL'),
      speed: total === 0 ? { median: null, slow: null } : { median: msAt(0.5), slow: msAt(0.9) },
      today: {
        asked: rows('SELECT admitted FROM days WHERE day = ?', today)[0]?.admitted ?? 0,
        limit: limits.perDay,
        neurons: used.reduce((sum, u) => sum + neuronsUsed(u.model, u.tokensIn ?? 0, u.tokensOut ?? 0), 0),
        allowance: DAILY_NEURONS,
      },
      busyDays: rows('SELECT COUNT(*) AS count FROM days WHERE day >= ? AND admitted >= ?', utcDay(now - 6 * DAY), limits.perDay * BUSY)[0].count,
      unanswered: rows('SELECT at, question FROM unanswered WHERE at >= ? ORDER BY at DESC LIMIT ?', Date.parse(LAUNCH), MAX_LISTED).map(({ at, question }) => ({ day: utcDay(at), question })),
    };
  }

  return { admit, record, recentLive, keepLive, stats, purge, nextPurge };
}
