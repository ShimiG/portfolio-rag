/**
 * The look of the chat widget. The portfolio is drawn as a transit map, and
 * the chat is a station on it:
 *
 * - Yellow means a person, as on the page: the visitor's button and messages.
 * - Every project keeps the colour of its line. An answer's sources are the
 *   stops of a route in those colours.
 * - Waiting is a train moving between stops.
 *
 * Colours and fonts come from the page's own variables, so light and dark
 * mode follow the page. The second value is used on pages without them.
 */
export const STYLE = `
:host {
  --c-bg: var(--stage, #FFFFFF);
  --c-received: var(--panel, #F0EFF7);
  --c-fg: var(--fg, #26233F);
  --c-muted: var(--muted, #5E5A78);
  --c-line: var(--line, #D9D7E6);
  --c-accent: var(--accent, #2F7482);
  --c-route-fg: var(--route-fg, #FFFFFF);
  --c-board: var(--board, #2B2752);
  --c-board-fg: var(--board-fg, #F6F5FB);
  --c-board-muted: var(--board-muted, #C2BEDB);
  --c-you: var(--you, #F6DC7C);
  --c-you-fg: var(--you-fg, #26233F);
  --f-body: var(--body, "Overpass", "Segoe UI", Helvetica, Arial, sans-serif);
  --move: cubic-bezier(0.3, 0, 0.1, 1);
  font-family: var(--f-body);
  font-size: 1rem;
  color: var(--c-fg);
  line-height: 1.5;
}
*, *::before, *::after { box-sizing: border-box; }
[hidden] { display: none !important; }
button, input { font: inherit; color: inherit; }
button { cursor: pointer; }
:focus-visible { outline: 3px solid var(--c-accent); outline-offset: 2px; }
.visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }

/* ---------- Button ---------- */
.launcher {
  position: fixed; z-index: 1000;
  right: max(16px, env(safe-area-inset-right, 0px)); bottom: max(16px, env(safe-area-inset-bottom, 0px));
  display: flex; align-items: center; gap: 0.75rem;
  height: 3.5rem; padding: 0 1.375rem 0 1rem;
  border: 3px solid var(--c-you-fg); border-radius: 999px;
  background: var(--c-you); color: var(--c-you-fg);
  font-weight: 700; line-height: 1.2;
  /* The light ring keeps the dark border visible on the page's dark opening section. */
  box-shadow: 0 0 0 2px var(--c-you), 0 6px 20px rgb(23 21 40 / 0.28);
}
.launcher:focus-visible { outline-color: var(--c-accent); outline-offset: 5px; }
.launcher.open { visibility: hidden; }
/* A stop on a short piece of line. Pointing at the button moves it along. */
.stop { position: relative; flex: none; width: 2.5rem; height: 1.25rem; }
.stop::before { content: ""; position: absolute; inset: calc(50% - 3px) 0 auto; height: 6px; border-radius: 3px; background: currentColor; }
.stop::after { content: ""; position: absolute; left: 0; top: 0; width: 1.25rem; height: 1.25rem; border-radius: 50%; background: var(--c-you); border: 5px solid currentColor; }

/* ---------- Panel ---------- */
.panel {
  position: fixed; z-index: 1000;
  right: max(16px, env(safe-area-inset-right, 0px)); bottom: max(16px, env(safe-area-inset-bottom, 0px));
  width: min(27.5rem, calc(100vw - 32px));
  height: min(43rem, calc(100vh - 32px)); height: min(43rem, calc(100dvh - 32px));
  display: flex; flex-direction: column; overflow: hidden;
  background: var(--c-bg); border-radius: 16px;
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--c-board-muted) 45%, transparent), 0 18px 50px rgb(23 21 40 / 0.35);
}
.panel:focus { outline: none; }
/* The button's yellow, which clears as the panel grows out of the button. */
.curtain { position: absolute; inset: 0; z-index: 1; background: var(--c-you); opacity: 0; pointer-events: none; }

header { flex: none; background: var(--c-board); color: var(--c-board-fg); }
.title { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; padding: 0.875rem 0.75rem 0.375rem 1.25rem; }
h2 { margin: 0; font-weight: 800; font-size: 1.3125rem; line-height: 1.2; letter-spacing: -0.02em; text-wrap: balance; }
.close { flex: none; display: grid; place-items: center; width: 2.75rem; height: 2.75rem; border: 0; border-radius: 50%; background: none; }
.close:hover { background: color-mix(in srgb, var(--c-board-fg) 16%, transparent); }
.close:focus-visible { outline-color: var(--c-board-fg); outline-offset: -3px; }
.map { display: block; width: 100%; height: 3.25rem; }
.map path { fill: none; stroke-width: 4; stroke-linejoin: round; }
.map rect { fill: var(--c-board); stroke: var(--c-board-fg); stroke-width: 4; }

/* ---------- Conversation ---------- */
.body { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 1.25rem; display: flex; flex-direction: column; gap: 1.5rem; }
.welcome { display: flex; flex-direction: column; align-items: start; gap: 0.75rem; }
.welcome p { margin: 0; }
.hello { font-size: 1.125rem; font-weight: 700; line-height: 1.35; text-wrap: balance; }
.note { font-size: 0.875rem; color: var(--c-muted); text-wrap: pretty; }
.suggestions { display: flex; flex-direction: column; align-items: start; gap: 0.5rem; padding-top: 0.25rem; }
.suggestions button {
  min-height: 2.75rem; padding: 0.5rem 1rem; border: 2px solid var(--c-you); border-radius: 16px 16px 4px 16px;
  background: none; text-align: start; font-weight: 600; line-height: 1.3;
}
.suggestions button:hover { background: var(--c-you); color: var(--c-you-fg); }

.log { display: flex; flex-direction: column; gap: 1.75rem; }
.log:empty { display: none; }
.exchange { display: flex; flex-direction: column; align-items: start; gap: 0.875rem; }
.question, .received { margin: 0; padding: 0.6875rem 1rem 0.5625rem; overflow-wrap: anywhere; }
.question { align-self: end; max-width: 85%; border-radius: 16px 16px 4px 16px; background: var(--c-you); color: var(--c-you-fg); font-weight: 600; transform-origin: 100% 100%; }
.received { max-width: 94%; border-radius: 4px 16px 16px 16px; background: var(--c-received); }
.received p { margin: 0; white-space: pre-line; }
.received.typing { cursor: pointer; }
/* Hebrew reads right to left, but the visitor stays on the right and the answers on the left, also when languages are mixed. */
.exchange.hebrew > * { direction: rtl; }
.exchange.hebrew > .suggestions, .exchange.hebrew > .feedback { align-self: stretch; }
.exchange.hebrew .passage, .exchange.hebrew h3 { direction: ltr; }

/* ---------- Waiting: a train between stops ---------- */
.waiting { display: flex; flex-wrap: wrap; align-items: center; gap: 0.25rem 0.875rem; color: var(--c-muted); }
.track { position: relative; flex: none; width: 6.5rem; height: 1rem; color: var(--c-accent); }
.track::before { content: ""; position: absolute; inset: 6px 4px auto; height: 4px; background: currentColor; }
.track i { position: absolute; top: 2px; width: 12px; height: 12px; border-radius: 50%; background: var(--c-received); border: 3px solid currentColor; }
.track i:nth-child(1) { left: 0; }
.track i:nth-child(2) { left: calc((100% - 12px) / 3); }
.track i:nth-child(3) { left: calc((100% - 12px) * 2 / 3); }
.track i:nth-child(4) { left: calc(100% - 12px); }
.track b { position: absolute; left: -2px; top: 0; width: 16px; height: 16px; border-radius: 50%; background: currentColor; }

/* ---------- Typing ---------- */
.ghost { visibility: hidden; }
.caret { position: relative; }
.caret::after { content: ""; position: absolute; inset-inline-start: 0.2em; top: 0.3em; width: 0.6em; height: 0.6em; border-radius: 50%; background: var(--c-accent); }

/* ---------- Sources and passages: the stops of a route ---------- */
.stop-general { --route: var(--c-you); --stop-fg: var(--c-you-fg); }
.cite, .number {
  display: inline-grid; place-items: center; min-width: 1.375rem; height: 1.375rem; padding: 0.1em 0.25rem 0; border-radius: 999px;
  background: var(--route); color: var(--stop-fg, var(--c-route-fg)); font-size: 0.8125rem; font-weight: 800; line-height: 1; font-variant-numeric: tabular-nums;
}
/* Plain inline, so the number never wraps to a new line without the word before it. */
.cite { display: inline; unicode-bidi: isolate; margin-inline: 0.2rem 0.05rem; padding: 0.2em 0.5em 0.1em; vertical-align: 0.08em; text-decoration: none; }
.cite:hover { box-shadow: 0 0 0 2px var(--c-received), 0 0 0 4px var(--route); }
.route { align-self: stretch; margin: 0; padding: 0; list-style: none; }
.route li { position: relative; display: grid; grid-template-columns: 1.375rem minmax(0, 1fr); gap: 0 0.75rem; align-items: start; padding-bottom: 0.625rem; }
.route li:last-child { padding-bottom: 0; }
.route li:not(:last-child)::before { content: ""; position: absolute; inset-inline-start: calc(0.6875rem - 2px); top: 0.6875rem; bottom: -0.6875rem; width: 4px; background: var(--route); transform-origin: 50% 0; }
.number { position: relative; }
.sources { font-size: 0.9375rem; line-height: 1.375rem; }
.sources a { padding-top: 0.1em; justify-self: start; }
.live { display: inline-block; padding: 0.1em 0.5em 0; border: 2px solid var(--route); border-radius: 999px; font-size: 0.75rem; font-weight: 700; line-height: 1.125rem; white-space: nowrap; }
.passages li { padding-bottom: 1.25rem; }
.stop-text { min-width: 0; display: flex; flex-direction: column; gap: 0.25rem; }
.project { font-size: 0.875rem; font-weight: 600; line-height: 1.375rem; color: var(--c-muted); }
h3 { margin: 0; font-weight: 800; font-size: 1.0625rem; line-height: 1.3; letter-spacing: -0.01em; }
.passage { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 0.9375rem; }
.actions { display: flex; flex-wrap: wrap; gap: 0.25rem 1rem; font-size: 0.9375rem; font-weight: 600; }
.more { border: 0; background: none; padding: 0; text-decoration: underline; }
a, .more { color: inherit; text-decoration-color: var(--route, var(--c-accent)); text-decoration-thickness: 2px; text-underline-offset: 0.25em; }

.feedback { display: flex; align-items: center; gap: 0.5rem; min-height: 2.25rem; font-size: 0.875rem; color: var(--c-muted); }
.feedback button { min-width: 3rem; height: 2.25rem; padding: 0.1em 0.75rem 0; border: 2px solid var(--c-line); border-radius: 8px; background: none; color: var(--c-fg); font-weight: 600; }
.feedback button:hover { border-color: var(--c-accent); }

/* ---------- Loading and the question box ---------- */
.status { flex: none; padding: 0.5rem 1.25rem 0.25rem; font-size: 0.875rem; color: var(--c-muted); }
.status.error { color: var(--c-fg); font-weight: 600; }
.status p { margin: 0; }
.progress { position: relative; height: 1rem; margin-top: 0.25rem; }
.progress::before, .progress i { content: ""; position: absolute; left: 0; top: 6px; height: 4px; border-radius: 2px; }
.progress::before { right: 0; background: var(--c-line); }
.progress i { width: calc(8px + (100% - 16px) * var(--done, 0)); background: var(--c-accent); }
.progress i::after { content: ""; position: absolute; right: -8px; top: -6px; width: 16px; height: 16px; border-radius: 50%; background: var(--c-bg); border: 4px solid var(--c-accent); }

form { flex: none; display: flex; gap: 0.5rem; padding: 0.75rem 1.25rem max(1.25rem, env(safe-area-inset-bottom, 0px)); }
input { flex: 1; min-width: 0; height: 3rem; padding: 0.15em 1rem 0; border: 2px solid var(--c-line); border-radius: 12px; background: var(--c-bg); }
input::placeholder { color: var(--c-muted); opacity: 1; }
input:focus-visible { outline: none; border-color: var(--c-accent); }
.ask { height: 3rem; padding: 0.15em 1.25rem 0; border: 0; border-radius: 12px; background: var(--c-you); color: var(--c-you-fg); font-weight: 800; }
.ask:hover { background: color-mix(in srgb, var(--c-you) 82%, var(--c-you-fg)); }
.ask:disabled { opacity: 0.55; cursor: progress; }

/* On a phone the chat takes the whole screen, above the keyboard when it is open. */
@media (max-width: 480px) {
  .launcher { height: 3rem; gap: 0.625rem; padding: 0 1.125rem 0 0.875rem; font-size: 0.9375rem; }
  .panel { inset: var(--view-top, 0px) 0 auto; width: auto; height: 100vh; height: var(--view-height, 100dvh); border-radius: 0; }
  header { padding-top: env(safe-area-inset-top, 0px); }
}

/* A phone on its side has no height to spare for the picture. */
@media (max-height: 460px) {
  .map { display: none; }
  .title { padding-bottom: 0.875rem; }
}

/* ---------- Motion ---------- */
@media (prefers-reduced-motion: no-preference) {
  .stop::after { transition: transform 0.45s var(--move); }
  .launcher:hover .stop::after { transform: translateX(1.25rem); }
  .suggestions button, .feedback button, .close, .ask { transition: background-color 0.2s, border-color 0.2s; }

  /* Opening: the six lines leave the station one after the other. */
  .opening .map path { stroke-dasharray: 1; animation: draw 0.75s var(--move) calc(0.16s + var(--i) * 0.05s) backwards; }
  .opening .map rect { animation: pop 0.35s var(--move) 0.1s backwards; transform-box: fill-box; transform-origin: 50% 50%; }

  .question { animation: send 0.28s var(--move); }
  .received { animation: arrive 0.28s var(--move); }

  .track b { animation: ride 3.2s cubic-bezier(0.5, 0, 0.3, 1) infinite; }

  /* The route to the sources is drawn stop by stop, after the answer. */
  .route li { animation: arrive 0.3s var(--move) calc(var(--i) * 0.12s) backwards; }
  .route li::before { animation: extend 0.3s var(--move) calc(0.12s + var(--i) * 0.12s) backwards; }
  .feedback { animation: arrive 0.3s 0.3s backwards; }
  .progress i { transition: width 0.3s; }
}
@keyframes draw { from { stroke-dashoffset: 1; } to { stroke-dashoffset: 0; } }
@keyframes pop { from { transform: scaleY(0.2); opacity: 0; } }
@keyframes send { from { transform: translateY(1.25rem) scale(0.9); opacity: 0; } }
@keyframes arrive { from { opacity: 0; } }
@keyframes extend { from { transform: scaleY(0); } }
/* Stops at each station, then rides back. Distances are the gaps between the stops. */
@keyframes ride {
  0%, 6% { transform: translateX(0); }
  20%, 26% { transform: translateX(calc((6.5rem - 12px) / 3)); }
  40%, 46% { transform: translateX(calc((6.5rem - 12px) * 2 / 3)); }
  60%, 68% { transform: translateX(calc(6.5rem - 12px)); }
  96%, 100% { transform: translateX(0); }
}
`;
