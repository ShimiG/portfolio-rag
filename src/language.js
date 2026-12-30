/**
 * The documents and the search model are English. A question in Hebrew is
 * translated for the search (worker/src/translate.js) and answered in Hebrew.
 */

/** @param {string} text */
export const isHebrew = (text) => /[\u05D0-\u05EA]/.test(text);
