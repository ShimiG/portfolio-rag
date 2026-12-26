/** Limits that keep the service inside Cloudflare's free plan. */
export const LIMITS = {
  // Questions per UTC day, for all visitors together. The free AI allowance
  // is estimated at about 350 answers; the rest is room for longer answers
  // and for testing.
  perDay: 250,
  // Questions per visitor per minute. Generous, because people in one office
  // share an IP address.
  perMinute: 10,
  // Passages the browser may send with a question.
  maxPassages: 5,
  // Earlier questions sent along, so that a follow-up can be understood.
  maxPrevious: 2,
  // Request body, in bytes. Three questions in any language fit.
  maxBody: 8192,
  // How long the text of a question that the documents do not cover is kept.
  unansweredDays: 30,
};
