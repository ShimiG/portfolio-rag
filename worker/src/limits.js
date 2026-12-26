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
  // Request body, in bytes. A valid request is far smaller.
  maxBody: 4096,
};
