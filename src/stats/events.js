/**
 * Chat events for the usage statistics. Only the fact that something
 * happened is counted, never what the visitor typed: `countEvent` accepts
 * nothing but a key of EVENTS, so a question cannot end up in the statistics.
 */

/**
 * `everyTime: false` counts an event once per visit, for "how many visitors
 * did this". `true` counts each occurrence, for "how often did this happen".
 */
export const EVENTS = {
  opened: { path: 'chat-opened', title: 'Chat opened', everyTime: false },
  ready: { path: 'chat-ready', title: 'Chat finished loading', everyTime: false },
  loadFailed: { path: 'chat-load-failed', title: 'Chat could not load', everyTime: true },
  passagesShown: { path: 'chat-passages-shown', title: 'Question: passages shown', everyTime: true },
  notFound: { path: 'chat-not-found', title: 'Question: nothing found', everyTime: true },
  answerShown: { path: 'chat-answer-shown', title: 'Question: AI answer shown', everyTime: true },
  fallbackShown: { path: 'chat-fallback-shown', title: 'Question: no AI answer, passages shown instead', everyTime: true },
  helpful: { path: 'chat-answer-helpful', title: 'Answer marked helpful', everyTime: true },
  notHelpful: { path: 'chat-answer-not-helpful', title: 'Answer marked not helpful', everyTime: true },
  sourceOpened: { path: 'chat-source-opened', title: 'Source link opened', everyTime: true },
};

/**
 * Counts an event if the page has GoatCounter (see page-stats.js). Without
 * it, for example with an ad blocker, nothing happens: statistics must never
 * break the chat.
 *
 * @param {keyof typeof EVENTS} name
 */
export function countEvent(name) {
  if (!Object.hasOwn(EVENTS, name)) throw new Error(`Unknown event "${name}"`);
  const { path, title, everyTime } = EVENTS[name];
  try {
    globalThis.goatcounter?.count?.({ event: true, path, title, no_session: everyTime });
  } catch {
    // Counting failed; the chat carries on.
  }
}
