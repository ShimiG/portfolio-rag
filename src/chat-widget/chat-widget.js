/**
 * <portfolio-rag-chat>: a self-contained search box over Shimi's
 * profile and project documentation, as a web component with no framework.
 *
 * - Nothing is downloaded until the visitor opens the panel. Then the
 *   embedding runtime, the model and the index load from this site only;
 *   remote model loading is switched off.
 * - Questions never leave the browser. If the page counts visits (see
 *   src/stats/), the chat also counts events such as "opened", never the
 *   question.
 * - Results are passages from the documentation, shown as plain text with a
 *   link to the source. Nothing is generated.
 *
 * Usage on any page of the same site:
 *   <script type="module" src="https://shimig.github.io/portfolio-rag/src/chat-widget/chat-widget.js"></script>
 *   <portfolio-rag-chat></portfolio-rag-chat>
 */
import { MODEL, RETRIEVAL, PROJECTS, OWNER } from '../../config.js';
import { createEmbedder } from '../embedder.js';
import { createRetriever } from '../retriever.js';
import { countEvent } from '../stats/events.js';
import { toPlainText, shorten, isSafeLink } from './plain-text.js';

// Every asset is resolved next to this file, so the widget works wherever
// the page that includes it lives on the site.
const ASSET_ROOT = new URL('../../', import.meta.url);
const PREVIEW_CHARS = 520;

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
.note { margin: 0 1rem; font-size: 0.8125rem; color: var(--c-muted); }

form { display: flex; gap: 0.5rem; padding: 0.75rem 1rem; border-bottom: 1px solid var(--c-line); }
label.visually-hidden, .visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
input[type="search"] {
  flex: 1; min-width: 0; padding: 0.625rem 0.75rem;
  border: 1px solid var(--c-line); border-radius: 8px; background: var(--c-bg);
}
.ask { border: 0; border-radius: 8px; padding: 0.625rem 1rem; background: var(--c-accent); color: var(--c-accent-fg); font-weight: 600; cursor: pointer; }
.ask:disabled { opacity: 0.6; cursor: progress; }

.body { overflow-y: auto; padding: 0.75rem 1rem 1rem; display: flex; flex-direction: column; gap: 0.75rem; }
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
    const note = el('p', {
      className: 'note',
      text: "Results are passages from Shimi's profile and project documentation, not generated answers. Your question stays in your browser; only chat use is counted, without cookies.",
    });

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
    this.results = el('div', { attrs: { 'aria-live': 'polite' } });
    body.append(this.status, this.results);

    this.panel.append(header, note, this.form, body);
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
    this.results.replaceChildren();
    this.askButton.disabled = true;
    try {
      const retriever = await (this.ready ??= this.prepare());
      this.setStatus('Searching…');
      const { status, results } = await retriever.retrieve(question);
      if (status === 'empty') this.setStatus('Type a question first.');
      else if (status === 'too-long') this.setStatus(`Please keep the question under ${RETRIEVAL.maxQuestionLength} characters.`);
      else if (status === 'not-found') this.showNotFound();
      else this.showResults(results.slice(0, RETRIEVAL.displayK));
    } catch (err) {
      // A failed load already shows its own message; anything else is shown here.
      if (!this.status.classList.contains('error')) this.setStatus(`The search failed: ${err.message}`, true);
    } finally {
      this.askButton.disabled = false;
    }
  }

  showResults(results) {
    countEvent('passagesShown');
    this.setStatus(`${results.length} passage${results.length === 1 ? '' : 's'} from Shimi's profile and documentation:`);
    const list = el('ol', { className: 'results' });
    for (const { chunk } of results) {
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
      if (isSafeLink(chunk.sourceUrl)) {
        const source = el('a', { text: 'Read more', attrs: { href: chunk.sourceUrl, target: '_blank', rel: 'noopener' } });
        source.addEventListener('click', () => countEvent('sourceOpened'));
        actions.append(source);
      }
      item.append(
        el('span', { className: 'project', text: chunk.projectName }),
        el('h3', { className: 'section', text: chunk.section }),
        passage,
        actions,
      );
      list.append(item);
    }
    this.results.replaceChildren(list);
  }

  showNotFound() {
    countEvent('notFound');
    this.setStatus("I could not find this in Shimi's profile or project documentation. The projects are:");
    const list = el('ul', { className: 'projects' });
    for (const p of PROJECTS) {
      const li = el('li');
      li.append(el('a', { text: p.name, attrs: { href: `https://github.com/${OWNER}/${p.repo ?? 'portfolio-rag'}`, target: '_blank', rel: 'noopener' } }));
      list.append(li);
    }
    this.results.replaceChildren(list);
  }
}

if (!customElements.get('portfolio-rag-chat')) customElements.define('portfolio-rag-chat', PortfolioRagChat);
