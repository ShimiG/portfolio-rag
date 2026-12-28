/**
 * <portfolio-rag-chat>: a self-contained chat about Shimi and the projects,
 * as a web component with no framework.
 *
 * - Nothing is downloaded until the visitor opens the panel. Then the
 *   embedding runtime, the model and the index load from this site only;
 *   remote model loading is switched off.
 * - The search runs in the browser. The question and the keys of the best
 *   passages then go to the answer service (ANSWERS in config.js), which
 *   writes a short answer with links to its sources.
 * - Without an answer, or with the service switched off, the chat shows the
 *   passages themselves.
 * - If the page counts visits (see src/stats/), the chat also counts events
 *   such as "opened", never the question.
 * - Answers and passages are inserted as plain text, never as HTML.
 *
 * Usage on any page of the same site:
 *   <script type="module" src="https://shimig.github.io/portfolio-rag/src/chat-widget/chat-widget.js"></script>
 *   <portfolio-rag-chat></portfolio-rag-chat>
 */
import { MODEL, RETRIEVAL, PROJECTS, OWNER, ANSWERS } from '../../config.js';
import { createEmbedder } from '../embedder.js';
import { createRetriever } from '../retriever.js';
import { countEvent } from '../stats/events.js';
import { askService, answerParts } from './answer-client.js';
import { toPlainText, shorten, isSafeLink } from './plain-text.js';

// Every asset is resolved next to this file, so the widget works wherever
// the page that includes it lives on the site.
const ASSET_ROOT = new URL('../../', import.meta.url);
const PREVIEW_CHARS = 520;
/** Earlier questions used to understand a follow-up; the service takes no more. */
const MAX_PREVIOUS = 2;
/** After this long the visitor is told that the answer is still coming. */
const SLOW_MS = 5000;

const NOTES = {
  ai: "AI writes these answers from Shimi's documents and can be wrong, so check the sources. Questions are sent to Cloudflare; the ones the documents do not cover are kept for 30 days, so please leave out personal details.",
  passages: "Results are passages from Shimi's profile and project documentation, not generated answers. Your question stays in your browser; only chat use is counted, without cookies.",
};

/** Why passages are shown instead of an answer, by the service's status. */
const FALLBACK = {
  'visitor-limit': 'That was a lot of questions in a minute, so here are the closest passages instead of an answer:',
  'daily-limit': 'The AI has reached its limit for today, so here are the closest passages instead of an answer:',
  default: 'The AI could not answer just now, so here are the closest passages instead:',
};

const STYLE = `
:host {
  --c-bg: var(--bg, #F2F5F7);
  --c-panel: var(--stage, #FFFFFF);
  --c-fg: var(--fg, #13212C);
  --c-muted: var(--muted, #4D5E6B);
  --c-line: var(--line, #C9D4DB);
  --c-accent: var(--accent, #0A6767);
  --c-accent-fg: var(--accent-fg, #FFFFFF);
  --f-body: var(--body, "IBM Plex Sans", "Segoe UI", Helvetica, Arial, sans-serif);
  --f-display: var(--display, "Bricolage Grotesque", "Helvetica Neue", Arial, sans-serif);
  --f-mono: var(--mono, "IBM Plex Mono", ui-monospace, Menlo, Consolas, monospace);
  font-family: var(--f-body);
  color: var(--c-fg);
  line-height: 1.5;
}
*, *::before, *::after { box-sizing: border-box; }
button, input { font: inherit; color: inherit; }
:focus-visible { outline: 2px solid var(--c-accent); outline-offset: 3px; }

.launcher {
  position: fixed; right: max(16px, env(safe-area-inset-right, 0px)); bottom: max(16px, env(safe-area-inset-bottom, 0px));
  z-index: 1000;
  border: 0; border-radius: 999px; padding: 0.75rem 1.25rem;
  background: var(--c-accent); color: var(--c-accent-fg);
  font-weight: 600; cursor: pointer;
  box-shadow: 0 4px 16px rgb(0 0 0 / 0.18);
}
.launcher:hover { filter: brightness(1.08); }

.panel {
  position: fixed; right: max(16px, env(safe-area-inset-right, 0px)); bottom: calc(max(16px, env(safe-area-inset-bottom, 0px)) + 3.75rem);
  z-index: 1000;
  width: min(30rem, calc(100vw - 32px));
  max-height: min(42rem, calc(100vh - 7rem));
  display: flex; flex-direction: column;
  background: var(--c-panel); border: 1px solid var(--c-line); border-radius: 12px;
  box-shadow: 0 12px 40px rgb(0 0 0 / 0.22);
}
.panel[hidden] { display: none; }
header { display: flex; align-items: start; justify-content: space-between; gap: 0.75rem; padding: 1rem 1rem 0.5rem; }
h2 { margin: 0; font-family: var(--f-display); font-size: 1.25rem; line-height: 1.2; letter-spacing: -0.01em; }
.close { border: 0; background: none; padding: 0.25rem 0.5rem; cursor: pointer; font-size: 1.25rem; line-height: 1; color: var(--c-muted); border-radius: 6px; }
.close:hover { color: var(--c-fg); }
.note { margin: 0; padding: 0 1rem 0.75rem; border-bottom: 1px solid var(--c-line); font-size: 0.8125rem; color: var(--c-muted); }

form { display: flex; gap: 0.5rem; padding: 0.75rem 1rem; border-top: 1px solid var(--c-line); }
label.visually-hidden, .visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
input[type="search"] {
  flex: 1; min-width: 0; padding: 0.625rem 0.75rem;
  border: 1px solid var(--c-line); border-radius: 8px; background: var(--c-bg);
}
.ask { border: 0; border-radius: 8px; padding: 0.625rem 1rem; background: var(--c-accent); color: var(--c-accent-fg); font-weight: 600; cursor: pointer; }
.ask:disabled { opacity: 0.6; cursor: progress; }

.body { flex: 1; min-height: 0; overflow-y: auto; padding: 0.75rem 1rem 1rem; display: flex; flex-direction: column; gap: 0.75rem; }
.log { display: flex; flex-direction: column; gap: 1.25rem; }
.log:empty { display: none; }
.exchange { display: flex; flex-direction: column; gap: 0.625rem; }
.question { align-self: end; max-width: 85%; margin: 0; padding: 0.5rem 0.75rem; border-radius: 12px 12px 2px 12px; background: var(--c-bg); border: 1px solid var(--c-line); overflow-wrap: anywhere; }
.answer { margin: 0; white-space: pre-line; overflow-wrap: anywhere; }
.cite { display: inline-block; min-width: 1.25rem; margin-left: 0.2rem; padding: 0 0.25rem; border: 1px solid var(--c-line); border-radius: 5px; font-family: var(--f-mono); font-size: 0.75rem; line-height: 1.25rem; text-align: center; text-decoration: none; }
.cite:hover { border-color: var(--c-accent); }
.sources { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 0.25rem; font-size: 0.875rem; }
.sources li { display: flex; gap: 0.5rem; }
.sources .number { font-family: var(--f-mono); color: var(--c-muted); }
.label { margin: 0; font-size: 0.8125rem; color: var(--c-muted); }
.feedback { display: flex; align-items: center; gap: 0.5rem; min-height: 2rem; font-size: 0.8125rem; color: var(--c-muted); }
.feedback button { border: 1px solid var(--c-line); border-radius: 6px; background: none; padding: 0.25rem 0.625rem; cursor: pointer; }
.feedback button:hover { border-color: var(--c-accent); }
.status { margin: 0; font-size: 0.9375rem; color: var(--c-muted); }
.status:empty { display: none; }
.status.error { color: var(--signal, #A85F00); }
ol.results { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.75rem; }
.result { border: 1px solid var(--c-line); border-radius: 10px; padding: 0.75rem; display: flex; flex-direction: column; gap: 0.375rem; }
.project { font-family: var(--f-mono); font-size: 0.75rem; letter-spacing: 0.06em; text-transform: uppercase; color: var(--c-accent); }
.section { margin: 0; font-weight: 600; font-size: 0.9375rem; }
.passage { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 0.9375rem; }
.actions { display: flex; flex-wrap: wrap; gap: 0.25rem 1rem; font-size: 0.875rem; }
.more { border: 0; background: none; padding: 0; color: var(--c-accent); cursor: pointer; text-decoration: underline; text-underline-offset: 0.2em; }
a { color: var(--c-accent); text-underline-offset: 0.2em; }
ul.projects { margin: 0; padding-left: 1.25rem; }

@media (max-width: 480px) {
  .panel { right: 8px; left: 8px; width: auto; bottom: calc(max(8px, env(safe-area-inset-bottom, 0px)) + 3.75rem); max-height: calc(100vh - 6rem); }
  .launcher { right: 8px; bottom: max(8px, env(safe-area-inset-bottom, 0px)); }
}
@media (prefers-reduced-motion: no-preference) {
  .panel { transition: opacity 120ms ease; }
}
`;

/** Creates an element with optional class and text. Text is never parsed as HTML. */
function el(tag, { className, text, attrs } = {}) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  for (const [k, v] of Object.entries(attrs ?? {})) node.setAttribute(k, v);
  return node;
}

/** Loads the runtime, model and index once; later calls reuse the result. */
let loading = null;
function loadRetriever(onProgress) {
  loading ??= (async () => {
    const transformers = await import(new URL('vendor/transformers.min.js', ASSET_ROOT).href);
    const { env, pipeline } = transformers;
    // Model files and the runtime come from this site only.
    env.allowRemoteModels = false;
    env.allowLocalModels = true;
    // A root-relative path, not a full URL: transformers.js 4.3 only checks
    // that local files exist when the path is not a full URL. The widget's
    // pages are on the same origin, so the path works from any of them.
    env.localModelPath = new URL('models/', ASSET_ROOT).pathname;
    env.backends.onnx.wasm.wasmPaths = new URL('vendor/ort/', ASSET_ROOT).href;

    const [embedder, index] = await Promise.all([
      createEmbedder(pipeline, MODEL, {
        progress_callback: (p) => {
          if (p.status === 'progress' && p.file?.endsWith('.onnx')) onProgress(Math.round(p.progress));
        },
      }),
      fetch(new URL('vectors.json', ASSET_ROOT)).then((r) => {
        if (!r.ok) throw new Error(`The search index could not be loaded (HTTP ${r.status})`);
        return r.json();
      }),
    ]);
    return createRetriever({ index, embedder, projects: PROJECTS, settings: RETRIEVAL });
  })();
  loading.catch(() => {
    loading = null; // allow a retry after a failed load
  });
  return loading;
}

class PortfolioRagChat extends HTMLElement {
  connectedCallback() {
    if (this.shadowRoot) return;
    const root = this.attachShadow({ mode: 'open' });
    const style = el('style', { text: STYLE });

    this.launcher = el('button', {
      className: 'launcher',
      text: 'Ask about me and my projects',
      attrs: { type: 'button', 'aria-expanded': 'false', 'aria-controls': 'rag-panel' },
    });

    this.panel = el('section', { className: 'panel', attrs: { id: 'rag-panel', role: 'dialog', 'aria-labelledby': 'rag-title', hidden: '' } });
    const header = el('header');
    header.append(
      el('h2', { text: "Ask about Shimi and the projects", attrs: { id: 'rag-title' } }),
      el('button', { className: 'close', text: '×', attrs: { type: 'button', 'aria-label': 'Close' } }),
    );
    const note = el('p', { className: 'note', text: ANSWERS.service ? NOTES.ai : NOTES.passages });

    this.form = el('form', { attrs: { role: 'search' } });
    const label = el('label', { className: 'visually-hidden', text: 'Your question', attrs: { for: 'rag-q' } });
    this.input = el('input', {
      attrs: {
        id: 'rag-q', type: 'search', name: 'q', autocomplete: 'off', required: '',
        maxlength: String(RETRIEVAL.maxQuestionLength), placeholder: 'For example: Is Music Manager deployed?',
      },
    });
    this.askButton = el('button', { className: 'ask', text: 'Ask', attrs: { type: 'submit' } });
    this.form.append(label, this.input, this.askButton);

    const body = el('div', { className: 'body' });
    this.status = el('p', { className: 'status', attrs: { role: 'status', 'aria-live': 'polite' } });
    this.log = el('div', { className: 'log', attrs: { role: 'log' } });
    body.append(this.log, this.status);
    /** The visitor's earlier questions, oldest first. */
    this.previous = [];

    this.panel.append(header, note, body, this.form);
    root.append(style, this.launcher, this.panel);

    this.launcher.addEventListener('click', () => (this.panel.hidden ? this.open() : this.close()));
    header.querySelector('.close').addEventListener('click', () => this.close());
    this.panel.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.close();
    });
    this.form.addEventListener('submit', (e) => {
      e.preventDefault();
      this.ask(this.input.value);
    });
  }

  open() {
    this.panel.hidden = false;
    this.launcher.setAttribute('aria-expanded', 'true');
    this.input.focus();
    countEvent('opened');
    // Start loading on first open, so visitors who never open it download nothing.
    this.ready ??= this.prepare();
  }

  close() {
    this.panel.hidden = true;
    this.launcher.setAttribute('aria-expanded', 'false');
    this.launcher.focus();
  }

  async prepare() {
    this.setStatus('Loading the search model (about 35 MB, downloaded once)…');
    try {
      const retriever = await loadRetriever((pct) => this.setStatus(`Loading the search model… ${pct}%`));
      this.setStatus('');
      countEvent('ready');
      return retriever;
    } catch (err) {
      this.ready = null;
      countEvent('loadFailed');
      this.setStatus(`The search could not start: ${err.message}. Close and reopen to try again.`, true);
      throw err;
    }
  }

  setStatus(text, isError = false) {
    this.status.textContent = text;
    this.status.classList.toggle('error', isError);
  }

  async ask(question) {
    if (question.trim() === '') return;
    this.askButton.disabled = true;
    let slow;
    try {
      const retriever = await (this.ready ??= this.prepare());
      this.setStatus('Searching…');
      const { status, results } = await retriever.retrieve(question, {
        k: ANSWERS.service ? RETRIEVAL.answerK : RETRIEVAL.topK,
        previous: this.previous,
      });
      if (status === 'too-long') {
        this.setStatus(`Please keep the question under ${RETRIEVAL.maxQuestionLength} characters.`);
        return;
      }

      // The model also sees questions with a low score: it can tell a greeting
      // or an unusual question from one the documents do not cover.
      let reply = null;
      if (ANSWERS.service) {
        this.setStatus('Writing an answer…');
        slow = setTimeout(() => this.setStatus('Still working on it…'), SLOW_MS);
        reply = await askService(ANSWERS.service, { question, chunks: results.map((r) => r.chunk), previous: this.previous });
      }
      const nodes = reply?.status === 'answer' ? this.answerNodes(reply) : this.passageNodes(status, results, reply?.status);
      this.addExchange(question, nodes);
      this.previous = [...this.previous, question].slice(-MAX_PREVIOUS);
      this.input.value = '';
      this.setStatus('');
    } catch (err) {
      // A failed load already shows its own message; anything else is shown here.
      if (!this.status.classList.contains('error')) this.setStatus(`The search failed: ${err.message}`, true);
    } finally {
      clearTimeout(slow);
      this.askButton.disabled = false;
    }
  }

  addExchange(question, nodes) {
    const exchange = el('div', { className: 'exchange' });
    exchange.append(el('p', { className: 'question', text: question }), ...nodes);
    this.log.append(exchange);
    exchange.scrollIntoView({ block: 'start' });
  }

  /** A link to a source, counted when opened. */
  sourceLink(url, options) {
    const link = el('a', { ...options, attrs: { ...options.attrs, href: url, target: '_blank', rel: 'noopener' } });
    link.addEventListener('click', () => countEvent('sourceOpened'));
    return link;
  }

  answerNodes({ answer, sources }) {
    countEvent('answerShown');
    const text = el('p', { className: 'answer' });
    for (const part of answerParts(answer, sources.length)) {
      if (part.text) text.append(part.text);
      else if (part.link) text.append(el('a', { text: part.link.replace(/^https:\/\/www\.|\/$/g, ''), attrs: { href: part.link, target: '_blank', rel: 'noopener' } }));
      else {
        const { projectName, section, sourceUrl } = sources[part.source - 1];
        if (isSafeLink(sourceUrl)) {
          text.append(this.sourceLink(sourceUrl, { className: 'cite', text: String(part.source), attrs: { 'aria-label': `Source ${part.source}: ${projectName}, ${section}` } }));
        }
      }
    }
    if (sources.length === 0) return [text];

    const list = el('ol', { className: 'sources' });
    sources.forEach(({ projectName, section, sourceUrl }, i) => {
      const item = el('li');
      const name = `${projectName}: ${section}`;
      item.append(el('span', { className: 'number', text: String(i + 1) }), isSafeLink(sourceUrl) ? this.sourceLink(sourceUrl, { text: name }) : el('span', { text: name }));
      list.append(item);
    });
    return [text, el('p', { className: 'label', text: 'Sources' }), list, this.feedbackNode()];
  }

  feedbackNode() {
    const box = el('div', { className: 'feedback', attrs: { role: 'group', 'aria-label': 'Was this helpful?' } });
    box.append(el('span', { text: 'Was this helpful?' }));
    for (const [event, icon, label] of [['helpful', '👍', 'Yes'], ['notHelpful', '👎', 'No']]) {
      const button = el('button', { text: `${icon} ${label}`, attrs: { type: 'button' } });
      button.addEventListener('click', () => {
        countEvent(event);
        const thanks = el('span', { text: 'Thank you.', attrs: { tabindex: '-1' } });
        box.replaceChildren(thanks);
        thanks.focus(); // the button that had the focus is gone
      });
      box.append(button);
    }
    return box;
  }

  /** @param {string} [failure] the service's status when it gave no answer */
  passageNodes(status, results, failure) {
    if (failure) countEvent('fallbackShown');
    if (status === 'not-found') return this.notFoundNodes();
    countEvent('passagesShown');
    const shown = results.slice(0, RETRIEVAL.displayK);
    const intro = failure ? FALLBACK[failure] ?? FALLBACK.default : `${shown.length} passage${shown.length === 1 ? '' : 's'} from Shimi's profile and documentation:`;
    const list = el('ol', { className: 'results' });
    for (const { chunk } of shown) {
      const item = el('li', { className: 'result' });
      const full = toPlainText(chunk.text);
      const preview = shorten(full, PREVIEW_CHARS);
      const passage = el('p', { className: 'passage', text: preview.text });
      const actions = el('div', { className: 'actions' });
      if (preview.truncated) {
        const more = el('button', { className: 'more', text: 'Show the full passage', attrs: { type: 'button', 'aria-expanded': 'false' } });
        more.addEventListener('click', () => {
          const expanded = more.getAttribute('aria-expanded') === 'true';
          passage.textContent = expanded ? preview.text : full;
          more.textContent = expanded ? 'Show the full passage' : 'Show less';
          more.setAttribute('aria-expanded', String(!expanded));
        });
        actions.append(more);
      }
      if (isSafeLink(chunk.sourceUrl)) actions.append(this.sourceLink(chunk.sourceUrl, { text: 'Read more' }));
      item.append(
        el('span', { className: 'project', text: chunk.projectName }),
        el('h3', { className: 'section', text: chunk.section }),
        passage,
        actions,
      );
      list.append(item);
    }
    return [el('p', { className: 'label', text: intro }), list];
  }

  notFoundNodes() {
    countEvent('notFound');
    const list = el('ul', { className: 'projects' });
    for (const p of PROJECTS) {
      const li = el('li');
      li.append(el('a', { text: p.name, attrs: { href: `https://github.com/${OWNER}/${p.repo ?? 'portfolio-rag'}`, target: '_blank', rel: 'noopener' } }));
      list.append(li);
    }
    return [el('p', { className: 'label', text: "I could not find this in Shimi's profile or project documentation. The projects are:" }), list];
  }
}

if (!customElements.get('portfolio-rag-chat')) customElements.define('portfolio-rag-chat', PortfolioRagChat);
