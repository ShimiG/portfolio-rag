/**
 * Types a finished answer into the page, letter by letter.
 *
 * The service sends an answer only after its sources are checked, so it always
 * arrives whole. Typing it out is presentation: it gives the reader the pace of
 * someone writing back.
 */

const CHAR_MS = 17;
/** Extra time after a character, as a person pauses between phrases. */
const PAUSE_MS = { ',': 90, ';': 120, ':': 120, '.': 200, '!': 200, '?': 200, '\n': 200 };
/** A long answer is typed faster instead of keeping the reader waiting. */
const MAX_MS = 5000;

/**
 * When each character appears.
 *
 * @param {string} text
 * @param {number} [maxMs] the whole text is on screen by then
 * @returns {number[]} milliseconds from the start, one per character
 */
export function typingTimes(text, maxMs = MAX_MS) {
  const times = [];
  let at = 0;
  for (let i = 0; i < text.length; i++) {
    at += CHAR_MS;
    times.push(at);
    // Only at the end of a phrase: not inside "v2.0.1" or "github.com".
    if (/\s/.test(text[i + 1] ?? '') || text[i] === '\n') at += PAUSE_MS[text[i]] ?? 0;
  }
  const last = times.at(-1) ?? 0;
  return last > maxMs ? times.map((t) => (t * maxMs) / last) : times;
}

/** The rest of the word that is being typed at `end`. */
export function restOfWord(text, end) {
  if (end === 0 || /\s/.test(text[end - 1])) return '';
  return /^\S*/.exec(text.slice(end))[0];
}

/**
 * Hides the content of `node` and types it back in. Child elements, such as
 * source marks, appear whole when the typing reaches them.
 *
 * @param {HTMLElement} node
 * @param {{ onGrow?: () => void }} [options] `onGrow` runs whenever text was added
 * @returns {{ done: Promise<void>, finish: () => void }} `finish` shows the rest at once
 */
export function typeOut(node, { onGrow = () => {} } = {}) {
  const parts = [...node.childNodes].map((child) => ({ child, text: child.nodeType === Node.TEXT_NODE ? child.data : null }));
  // An element takes the time of one character.
  const times = typingTimes(parts.map((p) => p.text ?? '\u2022').join(''));

  const caret = document.createElement('span');
  caret.className = 'caret';
  // The invisible rest of the current word: without it, a word that does not
  // fit would start on one line and jump to the next while it is typed.
  const ghost = document.createElement('span');
  ghost.className = 'ghost';
  // Starts with the first word, so the message is never an empty box.
  ghost.textContent = /^\S*/.exec(parts[0]?.text ?? '')[0];
  node.replaceChildren(caret, ghost);

  let part = 0; // the part being typed
  let typed = 0; // characters shown of that part
  let shown = 0; // characters shown in total
  let frame = 0;
  let resolve;
  const done = new Promise((r) => { resolve = r; });

  const finish = () => {
    if (!resolve) return;
    cancelAnimationFrame(frame);
    for (const { child, text } of parts) if (text !== null) child.data = text;
    node.replaceChildren(...parts.map((p) => p.child));
    onGrow();
    resolve();
    resolve = null;
  };

  const showUpTo = (count) => {
    while (shown < count) {
      const { child, text } = parts[part];
      if (typed === 0) {
        if (text !== null) child.data = '';
        caret.before(child);
      }
      const step = text === null ? 1 : Math.min(count - shown, text.length - typed);
      typed += step;
      shown += step;
      if (text !== null) child.data = text.slice(0, typed);
      ghost.textContent = text === null ? '' : restOfWord(text, typed);
      if (typed >= (text?.length ?? 1)) {
        part += 1;
        typed = 0;
      }
    }
  };

  const start = performance.now();
  const tick = (now) => {
    let count = shown;
    while (count < times.length && times[count] <= now - start) count += 1;
    if (count === times.length) {
      finish();
      return;
    }
    if (count > shown) {
      showUpTo(count);
      onGrow();
    }
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  return { done, finish };
}
