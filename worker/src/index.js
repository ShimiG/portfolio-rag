import { handle } from './handler.js';

export { Usage } from './usage.js';

export default {
  fetch(request, env, ctx) {
    return handle(request, env, { usage: env.USAGE.getByName('usage'), ai: env.AI, waitUntil: (p) => ctx.waitUntil(p) });
  },
};
