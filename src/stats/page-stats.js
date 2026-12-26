/**
 * Counts visits with GoatCounter (https://www.goatcounter.com), without
 * cookies. Load it on every page that should be counted:
 *
 *   <script type="module" src="https://shimig.github.io/portfolio-rag/src/stats/page-stats.js"></script>
 *
 * - It does nothing until STATS.siteCode is set in config.js, so that one
 *   value switches counting on or off for every page.
 * - GoatCounter's script is served from this site (vendor/count.js, commit
 *   c031008a of arp242/goatcounter), so no third party can change the code
 *   that runs on the page. Only the counts are sent to GoatCounter.
 * - GoatCounter's script skips localhost and local files, so test visits are
 *   not counted. Adding #toggle-goatcounter to a page address stops or
 *   restarts counting in that browser, for excluding one's own visits.
 */
import { STATS } from '../../config.js';

/**
 * @param {string} siteCode
 * @returns {string | null} the address counts are sent to, or null when counting is off
 */
export function countEndpoint(siteCode) {
  if (siteCode === '') return null;
  // The code becomes part of a host name, so anything else is a typing error.
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(siteCode)) {
    throw new Error(`STATS.siteCode "${siteCode}" is not a GoatCounter site code: give only the part before .goatcounter.com`);
  }
  return `https://${siteCode}.goatcounter.com/count`;
}

const endpoint = countEndpoint(STATS.siteCode);
if (endpoint && typeof document !== 'undefined' && !window.goatcounter) {
  window.goatcounter = { endpoint };
  const script = document.createElement('script');
  script.async = true;
  script.src = new URL('vendor/count.js', import.meta.url).href;
  document.head.append(script);
}
