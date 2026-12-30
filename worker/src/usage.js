import { DurableObject } from 'cloudflare:workers';
import { createUsageStore } from './usage-store.js';

/**
 * A single object for the whole service. Requests to it run one at a time,
 * so the daily limit is exact whichever Cloudflare location a visitor uses.
 */
export class Usage extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.store = createUsageStore(ctx.storage.sql);
  }

  admit(visitor) {
    return this.store.admit(visitor, Date.now());
  }

  stats(days) {
    return this.store.stats(days, Date.now());
  }

  recentLive(keys) {
    return this.store.recentLive(keys, Date.now());
  }

  keepLive(entries) {
    this.store.keepLive(entries, Date.now());
  }

  async record(entry) {
    this.store.record(entry, Date.now());
    await this.schedulePurge();
  }

  /** Called by Cloudflare at the time set below, also when nobody visits. */
  async alarm() {
    this.store.purge(Date.now());
    await this.schedulePurge();
  }

  async schedulePurge() {
    const at = this.store.nextPurge();
    if (at !== null && (await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(at);
  }
}
