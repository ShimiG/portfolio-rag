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

  record(entry) {
    this.store.record(entry, Date.now());
  }
}
