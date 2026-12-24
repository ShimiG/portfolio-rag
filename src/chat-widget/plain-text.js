/**
 * Turns a Markdown passage into readable plain text for display. The result
 * is always inserted with textContent, never as HTML, so no markup from a
 * document can run in the visitor's page.
 */

/**
 * Joins hard-wrapped lines of one paragraph or list item, so text written at
 * 80 columns reflows to the width of the panel. Lines that start a new list
 * item, table row, heading, quote or code fence are kept on their own.
 * Code blocks are left exactly as written.
 */
function unwrap(md) {
  const out = [];
  let inFence = false;
  let canJoin = false; // whether the previous line is paragraph text that may continue
  for (const line of md.split('\n')) {
    const fence = /^[ \t]*(```|~~~)/.test(line);
    if (fence) inFence = !inFence;
    const startsBlock = /^[ \t]*([-*+] |\d+\. |\||#|>)/.test(line);
    if (!fence && !inFence && canJoin && line.trim() !== '' && !startsBlock) {
      out[out.length - 1] += ` ${line.trim()}`;
      continue;
    }
    out.push(line);
    canJoin = !fence && !inFence && line.trim() !== '' && !/^[ \t]*(\||#)/.test(line);
  }
  return out.join('\n');
}

/** @param {string} md */
export function toPlainText(md) {
  return unwrap(md)
    .replace(/^[ \t]*(```|~~~).*\n?/gm, '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    // Table separator rows (| --- | :---: |) go entirely, line break included.
    .replace(/^[ \t]*\|?[ \t]*:?-{2,}:?[ \t]*(\|[ \t]*:?-{2,}:?[ \t]*)*\|?[ \t]*\n?/gm, '')
    .replace(/^[ \t]*\|[ \t]?/gm, '')
    .replace(/[ \t]?\|[ \t]*$/gm, '')
    .replace(/\s\|\s/g, ' · ')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|[\s(])[*_]([^*_\n]+)[*_](?=[\s).,;:!?]|$)/g, '$1$2')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^[ \t]*[-*+][ \t]+/gm, '• ')
    .replace(/^>\s?/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Shortens text to about `max` characters at a word boundary.
 * @returns {{ text: string, truncated: boolean }}
 */
export function shorten(text, max) {
  if (text.length <= max) return { text, truncated: false };
  const cut = text.slice(0, max);
  const at = cut.lastIndexOf(' ');
  return { text: `${cut.slice(0, at > max * 0.6 ? at : max).trimEnd()}…`, truncated: true };
}

/** Only links to the owner's GitHub repositories and site are shown. */
export function isSafeLink(url) {
  return /^https:\/\/(github\.com\/ShimiG\/|shimig\.github\.io\/)/.test(url);
}
