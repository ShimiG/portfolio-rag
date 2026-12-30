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
import { MODEL, RETRIEVAL, PROJECTS, TOPICS, GENERAL, OWNER, ANSWERS } from '../../config.js';
import { createEmbedder } from '../embedder.js';
import { createRetriever } from '../retriever.js';
import { createTopicModel } from '../topic-model.js';
import { isHebrew } from '../language.js';
import { countEvent } from '../stats/events.js';
import { askService, translateQuestion, answerParts } from './answer-client.js';
import { toPlainText, shorten, isSafeLink } from './plain-text.js';
import { STRINGS } from './strings.js';
import { STYLE } from './styles.js';
import { typeOut } from './typing.js';

// Every asset is resolved next to this file, so the widget works wherever
// the page that includes it lives on the site.
const ASSET_ROOT = new URL('../../', import.meta.url);
const PREVIEW_CHARS = 520;
/** Earlier questions used to understand a follow-up; the service takes no more. */
const MAX_PREVIOUS = 2;
/** After this long the visitor is told that the answer is still coming. */
const SLOW_MS = 5000;

const NOTES = {
  ai: "AI writes these answers from Shimi's documents and GitHub activity, and can be wrong, so check the sources. Questions are sent to Cloudflare; the ones the documents do not cover are kept for 30 days, so please leave out personal details.",
  passages: "Results are passages from Shimi's profile and project documentation, not generated answers. Your question stays in your browser; only chat use is counted, without cookies.",
};

/** Shown before the first question. All are part of the answer test (eval/), so they are known to work. */
const SUGGESTIONS = [
  'Who is Shimi?',
  'Has Shimi built AI agents in production?',
  'Which of the projects best shows experience with third-party APIs?',
];

/** The colours of the project lines on the portfolio page, in the order of PROJECTS. */
const LINES = ['var(--l1, #B03A6E)', 'var(--l2, #3F62BF)', 'var(--l3, #2F7A5A)', 'var(--l4, #AB5228)', 'var(--l5, #7452B8)', 'var(--l6, #2F7482)'];
/** The same lines on the dark header. */
const BOARD_LINES = ['var(--b1, #E58DB0)', 'var(--b2, #93ADEB)', 'var(--b3, #74C7A2)', 'var(--b4, #E8A578)', 'var(--b5, #B7A0E3)', 'var(--b6, #82C6D2)'];

const EASE = 'cubic-bezier(0.3, 0, 0.1, 1)';
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Creates an element with optional class and text. Text is never parsed as HTML. */
function el(tag, { className, text, attrs } = {}) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  for (const [k, v] of Object.entries(attrs ?? {})) node.setAttribute(k, v);
  return node;
}

const SVG = 'http://www.w3.org/2000/svg';
function svg(tag, attrs) {
  const node = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

/** The header picture: one station where the lines of all projects meet. Decoration only. */
function lineMap() {
  const map = svg('svg', { class: 'map', viewBox: '0 0 440 52', preserveAspectRatio: 'xMinYMid slice', 'aria-hidden': 'true' });
  BOARD_LINES.forEach((color, i) => {
    const y = 9 + i * 5;
    // Lines side by side turn one after the other, so the gaps stay even.
    const turn = 292 - i * 2;
    const line = svg('path', { d: `M27 ${y}H${turn}l9 9H1200`, pathLength: '1' });
    line.style.stroke = color;
    line.style.setProperty('--i', i);
    map.append(line);
  });
  map.append(svg('rect', { x: '20', y: '3', width: '14', height: '37', rx: '7' }));
  return map;
}

function closeIcon() {
  const icon = svg('svg', { width: '18', height: '18', viewBox: '0 0 18 18', 'aria-hidden': 'true' });
  icon.append(svg('path', { d: 'M3 3l12 12M15 3L3 15', stroke: 'currentColor', 'stroke-width': '3', 'stroke-linecap': 'round' }));
  return icon;
}

/** Gives a source or passage the colour of its project's line, or yellow when it is about Shimi. */
function colorStop(node, projectName) {
  const i = PROJECTS.findIndex((p) => p.name === projectName);
  if (i >= 0) node.style.setProperty('--route', LINES[i % LINES.length]);
  else if (projectName === GENERAL.name) node.classList.add('stop-general');
  else node.style.setProperty('--route', LINES.at(-1));
  return node;
}

/** The one project an answer's sources are about, so that a follow-up can say "it". */
function projectOf(sources) {
  const ids = new Set(PROJECTS.filter((p) => sources.some((s) => s.projectName === p.name)).map((p) => p.id));
  return ids.size === 1 ? [...ids] : [];
}

/** Marks project names as left-to-right, or the "?" of "Is It Real?" jumps to its other side in Hebrew. */
function isolateNames(text) {
  return PROJECTS.reduce((t, { name }) => t.replaceAll(name, `\u2066${name}\u2069`), text);
}

/** One numbered stop on a route. */
function stop(i, projectName, content) {
  const item = colorStop(el('li'), projectName);
  item.style.setProperty('--i', i);
  item.append(el('span', { className: 'number', text: String(i + 1) }), content);
  return item;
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

    const [embedder, index, trained] = await Promise.all([
      createEmbedder(pipeline, MODEL, {
        progress_callback: (p) => {
          if (p.status === 'progress' && p.file?.endsWith('.onnx')) onProgress(Math.round(p.progress));
        },
      }),
      fetch(new URL('vectors.json', ASSET_ROOT)).then((r) => {
        if (!r.ok) throw new Error(`The search index could not be loaded (HTTP ${r.status})`);
        return r.json();
      }),
      // The search works without it, so a failure here is not an error.
      fetch(new URL('topics.json', ASSET_ROOT)).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]);
    let topicModel = null;
    try {
      if (trained) topicModel = createTopicModel({ trained, embedder, projects: PROJECTS });
    } catch (err) {
      console.warn(err.message);
    }
    return createRetriever({ index, embedder, projects: PROJECTS, settings: RETRIEVAL, topicModel, topics: TOPICS });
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
      attrs: { type: 'button', 'aria-expanded': 'false', 'aria-controls': 'rag-panel' },
    });
    this.launcher.append(el('span', { className: 'stop', attrs: { 'aria-hidden': 'true' } }), 'Ask about me and my projects');

    this.panel = el('section', { className: 'panel', attrs: { id: 'rag-panel', role: 'dialog', 'aria-labelledby': 'rag-title', tabindex: '-1', hidden: '' } });
    this.curtain = el('div', { className: 'curtain' });
    const header = el('header');
    const title = el('div', { className: 'title' });
    const closeButton = el('button', { className: 'close', attrs: { type: 'button', 'aria-label': 'Close' } });
    closeButton.append(closeIcon());
    title.append(el('h2', { text: 'Ask about Shimi and the projects', attrs: { id: 'rag-title' } }), closeButton);
    header.append(title, lineMap());

    this.form = el('form', { attrs: { role: 'search' } });
    const label = el('label', { className: 'visually-hidden', text: 'Your question', attrs: { for: 'rag-q' } });
    this.input = el('input', {
      attrs: {
        id: 'rag-q', type: 'text', dir: 'auto', name: 'q', autocomplete: 'off', enterkeyhint: 'send', required: '',
        maxlength: String(RETRIEVAL.maxQuestionLength), placeholder: 'Type a question',
      },
    });
    this.askButton = el('button', { className: 'ask', text: 'Ask', attrs: { type: 'submit' } });
    this.form.append(label, this.input, this.askButton);

    this.body = el('div', { className: 'body' });
    // Not a live region: typing would be read out letter by letter. The
    // finished text goes to the announcer instead.
    this.log = el('div', { className: 'log', attrs: { role: 'log', 'aria-live': 'off', 'aria-label': 'Conversation' } });
    this.announcer = el('p', { className: 'visually-hidden', attrs: { role: 'status' } });
    this.body.append(this.welcomeNode(), this.log);

    this.status = el('div', { className: 'status', attrs: { hidden: '' } });
    this.statusText = el('p', { attrs: { role: 'status' } });
    this.progress = el('div', { className: 'progress', attrs: { 'aria-hidden': 'true' } });
    this.progress.append(el('i'));
    this.status.append(this.statusText, this.progress);

    /** The visitor's earlier questions, oldest first. */
    this.previous = [];
    /** For each of them, the ids of the projects its answer was about. */
    this.about = [];
    /** The answer being typed, if any. */
    this.typing = null;
    /** Whether the conversation scrolls along with new text. */
    this.following = true;

    this.panel.append(header, this.body, this.status, this.form, this.announcer, this.curtain);
    root.append(style, this.launcher, this.panel);

    this.launcher.addEventListener('click', () => this.open());
    closeButton.addEventListener('click', () => this.close());
    this.panel.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.close();
    });
    this.form.addEventListener('submit', (e) => {
      e.preventDefault();
      this.ask(this.input.value);
    });
    // A visitor who scrolls while an answer is typed keeps their place.
    for (const type of ['wheel', 'touchmove', 'pointerdown', 'keydown']) {
      this.body.addEventListener(type, () => { this.following = false; }, { passive: true });
    }

    // On a phone the panel fills the screen. The visible part shrinks when
    // the keyboard opens, and the panel follows so the question box stays in view.
    const fitToView = () => {
      this.panel.style.setProperty('--view-height', `${visualViewport.height}px`);
      this.panel.style.setProperty('--view-top', `${visualViewport.offsetTop}px`);
    };
    if (window.visualViewport) {
      visualViewport.addEventListener('resize', fitToView);
      visualViewport.addEventListener('scroll', fitToView);
      fitToView();
    }
  }

  welcomeNode() {
    const box = el('div', { className: 'welcome' });
    this.suggestions = el('div', { className: 'suggestions', attrs: { role: 'group', 'aria-label': 'Example questions' } });
    for (const question of SUGGESTIONS) {
      const button = el('button', { text: question, attrs: { type: 'button' } });
      button.addEventListener('click', () => {
        this.focusPanel();
        this.ask(question);
      });
      this.suggestions.append(button);
    }
    box.append(
      el('p', { className: 'hello', text: "Hi! Ask me about Shimi's work, or how any of the projects was built." }),
      ...(ANSWERS.service ? [el('p', { className: 'hebrew', text: 'אפשר לשאול גם בעברית.', attrs: { lang: 'he', dir: 'rtl' } })] : []),
      el('p', { className: 'note', text: ANSWERS.service ? NOTES.ai : NOTES.passages }),
      this.suggestions,
    );
    return box;
  }

  /** Focuses the question box, or the panel on a touch screen, where the keyboard would cover the chat. */
  focusPanel() {
    (matchMedia('(pointer: coarse)').matches ? this.panel : this.input).focus({ preventScroll: true });
  }

  open() {
    if (this.launcher.classList.contains('open')) return;
    const from = this.launcher.getBoundingClientRect();
    this.panel.hidden = false;
    this.launcher.classList.add('open');
    this.launcher.setAttribute('aria-expanded', 'true');
    this.panel.classList.add('opening');
    this.morph(from, true);
    this.focusPanel();
    countEvent('opened');
    // Start loading on first open, so visitors who never open it download nothing.
    // A failed load shows its own message.
    this.ready ??= this.prepare();
    this.ready.catch(() => {});
  }

  close() {
    if (!this.launcher.classList.contains('open')) return;
    this.launcher.classList.remove('open');
    this.launcher.setAttribute('aria-expanded', 'false');
    this.launcher.focus({ preventScroll: true });
    this.panel.classList.remove('opening');
    this.morph(this.launcher.getBoundingClientRect(), false);
  }

  /** The button grows into the panel, or the panel shrinks back into the button. */
  morph(button, opening) {
    for (const a of this.morphs ?? []) a.cancel();
    this.morphs = [];
    if (reducedMotion()) {
      this.panel.hidden = !opening;
      return;
    }
    const panel = this.panel.getBoundingClientRect();
    const gap = (n) => `${Math.max(0, n)}px`;
    const small = `inset(${gap(button.top - panel.top)} ${gap(panel.right - button.right)} ${gap(panel.bottom - button.bottom)} ${gap(button.left - panel.left)} round 28px)`;
    const full = `inset(0px 0px 0px 0px round ${getComputedStyle(this.panel).borderRadius})`;
    const timing = { duration: opening ? 460 : 240, easing: EASE };
    const grow = this.panel.animate({ clipPath: opening ? [small, full] : [full, small] }, timing);
    const fade = this.curtain.animate({ opacity: opening ? [1, 0] : [0, 1] }, { ...timing, easing: opening ? 'ease-out' : 'ease-in' });
    this.morphs = [grow, fade];
    if (!opening) grow.onfinish = () => { this.panel.hidden = true; };
  }

  async prepare() {
    this.setStatus('Loading the search (about 35 MB, only the first time)', { done: 0 });
    try {
      const retriever = await loadRetriever((pct) => this.progress.style.setProperty('--done', pct / 100));
      this.setStatus('');
      countEvent('ready');
      return retriever;
    } catch (err) {
      this.ready = null;
      countEvent('loadFailed');
      this.setStatus(`The search could not start: ${err.message}. Close and reopen to try again.`, { isError: true });
      throw err;
    }
  }

  /** The line above the question box. `done` (0 to 1) adds a progress line. */
  setStatus(text, { isError = false, done } = {}) {
    this.status.hidden = text === '';
    this.statusText.textContent = text;
    this.status.classList.toggle('error', isError);
    this.progress.hidden = done === undefined;
    this.progress.style.setProperty('--done', done ?? 0);
  }

  /** Reads a message to screen readers, without leaving a second copy of it in the chat. */
  announce(text) {
    clearTimeout(this.announceTimer);
    this.announcer.textContent = text;
    this.announceTimer = setTimeout(() => { this.announcer.textContent = ''; }, 5000);
  }

  async ask(question) {
    if (question.trim() === '' || this.askButton.disabled) return;
    this.typing?.finish();
    this.askButton.disabled = true;
    this.input.value = '';
    this.setStatus('');
    this.suggestions.hidden = true;
    const hebrew = ANSWERS.service !== '' && isHebrew(question);
    const words = STRINGS[hebrew ? 'he' : 'en'];
    const { exchange, bubble, say } = this.addExchange(question, hebrew);
    let slow;
    try {
      const loading = (this.ready ??= this.prepare());
      say(words.preparing);
      const retriever = await loading;
      if (question.trim().length > RETRIEVAL.maxQuestionLength) throw new Error(`please keep the question under ${RETRIEVAL.maxQuestionLength} characters`);
      // The search only knows English, so it gets a translation.
      let english;
      if (hebrew) {
        say(words.translating);
        const translation = await translateQuestion(ANSWERS.service, question);
        if (translation.status !== 'ok') {
          this.askButton.disabled = false;
          await this.show(exchange, bubble, this.notFoundNodes(words, words.untranslated));
          return;
        }
        english = translation.english;
      }
      say(words.searching);
      const { status, focus, results, topic } = await retriever.retrieve(english ?? question, {
        k: ANSWERS.service ? RETRIEVAL.answerK : RETRIEVAL.topK,
        previous: this.previous,
        about: this.about,
      });

      // The model also sees questions with a low score: it can tell a greeting
      // or an unusual question from one the documents do not cover.
      let reply = null;
      if (ANSWERS.service) {
        say(words.writing);
        slow = setTimeout(() => say(words.slow), SLOW_MS);
        reply = await askService(ANSWERS.service, { question, english, chunks: results.map((r) => r.chunk), previous: this.previous, about: this.about.findLast((ids) => ids.length > 0) ?? [], topic });
        clearTimeout(slow);
      }
      const nodes = reply?.status === 'answer' ? this.answerNodes(reply, words) : this.passageNodes(status, results, words, reply?.status);
      this.previous = [...this.previous, english ?? question].slice(-MAX_PREVIOUS);
      this.about = [...this.about, focus.length > 0 ? focus : projectOf(reply?.sources ?? [])].slice(-MAX_PREVIOUS);
      this.askButton.disabled = false; // the next question need not wait for the typing
      await this.show(exchange, bubble, nodes);
    } catch (err) {
      // Give the question back, so it can be sent again without retyping.
      exchange.remove();
      this.suggestions.hidden = this.log.childElementCount > 0;
      if (this.input.value === '') this.input.value = question;
      // A failed load already shows its own message; anything else is shown here.
      if (!this.status.classList.contains('error')) this.setStatus(`The search failed: ${err.message}`, { isError: true });
    } finally {
      clearTimeout(slow);
      this.askButton.disabled = false;
    }
  }

  /** Shows the question at once, with a waiting message below it. */
  addExchange(question, hebrew) {
    const exchange = el('div', { className: hebrew ? 'exchange hebrew' : 'exchange', attrs: hebrew ? { lang: 'he' } : {} });
    const bubble = el('div', { className: 'received waiting' });
    const track = el('span', { className: 'track', attrs: { 'aria-hidden': 'true' } });
    track.append(el('i'), el('i'), el('i'), el('i'), el('b'));
    const label = el('span');
    bubble.append(track, label);
    exchange.append(el('p', { className: 'question', text: hebrew ? isolateNames(question) : question }), bubble);
    this.log.append(exchange);
    this.following = true;
    this.follow(exchange);
    const say = (text) => {
      label.textContent = text;
      this.announce(text);
    };
    return { exchange, bubble, say };
  }

  /** Types the first node into the waiting bubble, then adds the others below it. */
  async show(exchange, bubble, [text, ...rest]) {
    bubble.className = 'received';
    bubble.replaceChildren(text);
    this.announce(text.textContent);
    if (!reducedMotion()) {
      const typing = typeOut(text, { onGrow: () => this.follow(exchange) });
      this.typing = typing;
      bubble.classList.add('typing');
      bubble.addEventListener('click', typing.finish, { once: true });
      await typing.done;
      bubble.classList.remove('typing');
      bubble.removeEventListener('click', typing.finish);
      if (this.typing === typing) this.typing = null;
    }
    exchange.append(...rest);
    this.follow(exchange);
  }

  /** Scrolls down with new text, but never past the question it answers. */
  follow(exchange) {
    // An older answer that was just completed must not pull the view back.
    if (!this.following || exchange !== this.log.lastElementChild) return;
    const { body } = this;
    const top = exchange.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop - 16;
    const target = Math.min(top, body.scrollHeight - body.clientHeight);
    if (target > body.scrollTop) body.scrollTop = target;
  }

  /** A link to a source, counted when opened. */
  sourceLink(url, options) {
    const link = el('a', { ...options, attrs: { ...options.attrs, href: url, target: '_blank', rel: 'noopener' } });
    link.addEventListener('click', () => countEvent('sourceOpened'));
    return link;
  }

  answerNodes({ answer, sources, suggestion }, words) {
    countEvent('answerShown');
    const text = el('p', { className: 'answer' });
    for (const part of answerParts(answer, sources.length)) {
      if (part.text) text.append(isHebrew(part.text) ? isolateNames(part.text) : part.text);
      else if (part.link) text.append(el('a', { text: part.link.replace(/^https:\/\/www\.|\/$/g, ''), attrs: { href: part.link, target: '_blank', rel: 'noopener' } }));
      else {
        const { projectName, section, sourceUrl } = sources[part.source - 1];
        if (isSafeLink(sourceUrl)) {
          text.append(colorStop(this.sourceLink(sourceUrl, { className: 'cite', text: String(part.source), attrs: { 'aria-label': `Source ${part.source}: ${projectName}, ${section}` } }), projectName));
        }
      }
    }
    const next = typeof suggestion === 'string' ? [this.suggestionNode(suggestion, words)] : [];
    if (sources.length === 0) return [text, ...next];

    const list = el('ol', { className: 'route sources', attrs: { 'aria-label': words.sources } });
    sources.forEach(({ projectName, section, sourceUrl, live }, i) => {
      const name = `${projectName}: ${section}`;
      const content = el('span');
      content.append(isSafeLink(sourceUrl) ? this.sourceLink(sourceUrl, { text: name, attrs: { dir: 'ltr' } }) : el('span', { text: name, attrs: { dir: 'ltr' } }));
      if (live === true) content.append(' ', el('span', { className: 'live', text: words.live }));
      list.append(stop(i, projectName, content));
    });
    return [text, list, ...next, this.feedbackNode(words)];
  }

  /** A question the visitor can ask next with one click. */
  suggestionNode(question, words) {
    const box = el('div', { className: 'suggestions next', attrs: { role: 'group', 'aria-label': words.next } });
    const button = el('button', { text: isHebrew(question) ? isolateNames(question) : question, attrs: { type: 'button' } });
    button.addEventListener('click', () => {
      this.focusPanel();
      this.ask(question);
    });
    box.append(button);
    return box;
  }

  feedbackNode(words) {
    const box = el('div', { className: 'feedback', attrs: { role: 'group', 'aria-label': words.helpful } });
    box.append(el('span', { text: words.helpful }));
    for (const [event, label] of [['helpful', words.yes], ['notHelpful', words.no]]) {
      const button = el('button', { text: label, attrs: { type: 'button' } });
      button.addEventListener('click', () => {
        countEvent(event);
        const thanks = el('span', { text: words.thanks, attrs: { tabindex: '-1' } });
        box.replaceChildren(thanks);
        thanks.focus(); // the button that had the focus is gone
      });
      box.append(button);
    }
    return box;
  }

  /** @param {string} [failure] the service's status when it gave no answer */
  passageNodes(status, results, words, failure) {
    if (failure) countEvent('fallbackShown');
    if (status === 'not-found') return this.notFoundNodes(words);
    countEvent('passagesShown');
    const shown = results.slice(0, RETRIEVAL.displayK);
    const intro = failure ? words[failure === 'visitor-limit' || failure === 'daily-limit' ? failure : 'failed'] : `${shown.length} passage${shown.length === 1 ? '' : 's'} from Shimi's profile and documentation:`;
    const list = el('ol', { className: 'route passages', attrs: { 'aria-label': 'Passages' } });
    shown.forEach(({ chunk }, i) => {
      const item = el('div', { className: 'stop-text' });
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
        el('h3', { text: chunk.section }),
        passage,
        actions,
      );
      list.append(stop(i, chunk.projectName, item));
    });
    return [el('p', { text: intro }), list];
  }

  notFoundNodes(words, text = words.notFound) {
    countEvent('notFound');
    const list = el('ol', { className: 'route sources', attrs: { 'aria-label': 'Projects' } });
    PROJECTS.forEach((p, i) => {
      list.append(stop(i, p.name, el('a', { text: p.name, attrs: { dir: 'ltr', href: `https://github.com/${OWNER}/${p.repo ?? 'portfolio-rag'}`, target: '_blank', rel: 'noopener' } })));
    });
    return [el('p', { text }), list];
  }
}

if (!customElements.get('portfolio-rag-chat')) customElements.define('portfolio-rag-chat', PortfolioRagChat);
