/**
 * The limits and the usage table. Plain code over an SQLite handle, so it can
 * be tested without Cloudflare; usage.js connects it to the real storage.
 */
import { LIMITS } from './limits.js';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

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

  // Questions the documents do not cover: they show what is missing. Not
  // linked to the table above.
  sql.exec('CREATE TABLE IF NOT EXISTS unanswered (id INTEGER PRIMARY KEY, at INTEGER NOT NULL, question TEXT NOT NULL)');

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

  /** @param {{ outcome: string, projects: string[], ms: number, model?: string, tokensIn?: number, tokensOut?: number, question?: string }} entry */
  function record({ outcome, projects, ms, model = null, tokensIn = null, tokensOut = null, question }, now) {
    sql.exec(
      'INSERT INTO questions (at, outcome, projects, ms, model, tokens_in, tokens_out) VALUES (?, ?, ?, ?, ?, ?, ?)',
      new Date(now).toISOString(),
      outcome,
      projects.join(','),
      Math.round(ms),
      model,
      tokensIn,
      tokensOut,
    );
    if (question !== undefined) sql.exec('INSERT INTO unanswered (at, question) VALUES (?, ?)', now, question);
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

  return { admit, record, purge, nextPurge };
}
