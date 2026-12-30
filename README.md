# Portfolio RAG chatbot

A chatbot for Shimi's portfolio site. A visitor asks a question about Shimi or one of the projects. The browser searches Shimi's profile and the project documentation, and an AI model writes a short answer from the best passages, with links to the sources. For a question about recent work it also reads live data from GitHub, through GitHub's MCP server. When the model has no answer to give, the chat shows the passages themselves.

Status: live at https://shimig.github.io/portfolio-rag/ and on the [portfolio page](https://shimig.github.io/portfolio-html/).

## Architecture

```
BUILD TIME (GitHub Actions)

  project repositories      portfolio page       corpus/overview/
  README, FAQ, docs         one card per project approved texts
          |                       |                     |
          +-----------+-----------+---------------------+
                      v
  fetch -> normalize -> chunk -> embed -> vectors.json -> eval -> GitHub Pages
           + secret     400      bge-small                          |
             scan       tokens                                      |
                                                                    |
QUERY TIME (visitor's browser)                                      v
                                              widget, model, runtime, vectors.json
                                                                    |
  question -> embed -> cosine similarity -> project focus -> top 8 passages
              same     with every chunk     and duplicates       |
              model                         collapsed            | question and passage keys
                                                                 v
ANSWER (Cloudflare Worker, worker/)         limits -> load passages -> AI model -> check sources
                                                                 |
                       short answer with links to its sources  <-+
                       (no usable answer: the browser shows its top 3 passages)
```

| Decision | Why | Rejected alternative |
| --- | --- | --- |
| Search in the browser, write the answer on a server | The search is free, tested and works without the server. A language model good enough for this is too big for a visitor's browser. | Everything on a server. It would stop working when the free allowance is used up. |
| Fall back to passages | The chat stays useful when the model is slow, wrong about its sources or out of free allowance. | An error message. |
| Compare the question with every chunk | At a few hundred chunks this takes milliseconds and is exact. | A vector database or approximate index (sqlite-vec, HNSW). Worth revisiting past roughly 10,000 chunks. |
| One embedding model on both sides | Vectors from different models cannot be compared. | A stronger hosted model for the documents. The browser could not embed questions with it. |
| Settings chosen with an eval | Model, chunk size, overlap and threshold are measured, not guessed. See [Evaluation](#evaluation). | Common defaults. |

## Requirements

- Node.js 22 or later
- git

## Commands

| Command | What it does |
| --- | --- |
| `npm test` | Runs the unit tests with Node's built-in test runner. |
| `npm run lint` | Runs ESLint. |
| `npm run fetch` | Downloads the documents listed in `config.js` from each source repository into `.cache/sources/`. |
| `npm run normalize` | Cleans the fetched documents, extracts one overview per project from the portfolio page, and writes `.cache/documents.json`. Run after `fetch`. |
| `npm run chunk` | Splits `.cache/documents.json` into chunks and writes `.cache/chunks.json`, printing chunk counts and token sizes. Downloads the model's tokenizer on first run. Run after `normalize`. |
| `npm run build` | Runs the whole pipeline (fetch, normalize, chunk, embed), writes `dist/vectors.json`, then assembles the static site in `dist/`. |
| `npm run train:topics` | Trains the [topic model](#topic-model), prints how well it does on the test questions, and writes `dist/topics.json`. `--min-accuracy 0.8` exits with an error below that accuracy. |
| `npm run build:site` | Assembles the static site only, from an existing `dist/vectors.json`. |
| `npm run serve` | Serves `dist/` on http://localhost:8080 for manual testing. |
| `npm run check:faq` | Checks every project's `PROJECT_FAQ.md` against the standard. Run after `fetch`. |
| `npm run eval` | Builds an index from the fetched sources and reports retrieval quality. `--model`, `--chunk`, `--overlap` and `--threshold` override the config; `--sweep` compares settings; `--min-recall 0.8` exits with an error below that recall@5. |
| `npm run eval:answers -- --service <address>` | Asks the deployed answer service all test questions, with its retry and backup. `--model gemma` (or `glm`, `gpt-oss`) tests one model without retry and backup. It writes the replies to `.cache/answers/`. Outcomes and citations are checked automatically; whether an answer is true is judged by reading the report. `--only id,id` asks a few. Also available as the "Test the AI answers" workflow. |

## What goes into the index

Only documentation is indexed, never source code. Each project's include list in `config.js` names the files (README, PROJECT_FAQ.md, evaluation results, decision records, changelogs, release notes). A global exclusion list keeps out environment files, secret-like file names, internal planning material (planning chats, progress logs, `PLAN.md`, `CLAUDE.md`), agent definitions and security reports. Every fetched document is also scanned for known credential formats, and the build stops if one is found. Everything indexed is published in the static index, so anything that should not be public must stay off the include lists.

The portfolio page contributes only a short overview per project (description, pipeline and stack). Its design-choice bullets are left out because the READMEs already cover them, and indexing both would fill the results with the same fact twice.

Hand-written documents in `corpus/overview/` are indexed only after Shimi approves them, by adding the file name to `APPROVED_OVERVIEWS` in `config.js`. An unlisted file is reported and skipped. `project-ideas.md` tells why Shimi built each project. `about-me.md` holds the profile (work, skills, education, contact links); private contact details stay out of it because everything indexed is public. Its passages carry the header "About Shimi".

Sources are fetched with shallow, sparse git clones of public repositories, so the build needs no access token.

## Chunking

1. Documents are split on Markdown headings first, because headings are where topics change. Every `PROJECT_FAQ.md` uses the same headings, so their sections give consistent chunk boundaries across projects. The older heading "How AI was used" is mapped to the standard "How AI was used in development".
2. A section longer than the limit is packed into chunks block by block (paragraphs, lists, tables, code). A block that is too long on its own is split by list items, then sentences, then lines and words.
3. Consecutive chunks of one section repeat about 20% of the limit, so an idea on a boundary appears whole in at least one chunk. The repeated part starts at a sentence, list item or table row, because half a sentence can say the opposite of the whole one. The overlap shrinks when the next block is large, so it never pushes a chunk past the limit.
4. Each chunk is embedded with a contextual header, "{Project} - {Section}", so it keeps its context even when the text says "it". For documents such as decision records and eval reports, the document title is part of the section name.
5. Size is measured in tokens with the embedding model's own tokenizer, on exactly the text that is embedded, including the special tokens the model adds. The limit is `CHUNKING.maxTokens` (400), below the model's 512-token input limit, past which text would be silently cut off.

Chunk size and overlap are set in `config.js` and were chosen with the eval.

## Embeddings and the index

The same library, transformers.js, embeds documents at build time in Node and questions at query time in the browser, through one shared module (`src/embedder.js`). Documents and questions must be embedded by the same model and version: vectors from different models live in unrelated spaces, and comparing them returns meaningless scores with no error. The model is therefore pinned to a commit, and `vectors.json` records the model, version, dimension, pooling, chunk size, overlap and build time at the top, so the browser can refuse an index built differently.

Vectors are normalized to length 1, so cosine similarity is a plain dot product.

Two candidate models, both 384-dimensional, with values checked against their files on Hugging Face:

| | bge-small-en-v1.5 | all-MiniLM-L6-v2 |
| --- | --- | --- |
| Input limit | 512 tokens | 256 tokens (its sentence-transformers setting) |
| Pooling | CLS token | Mean of tokens |
| Query prefix | "Represent this sentence for searching relevant passages: " (recommended, optional in v1.5) | None |
| Quantized ONNX file | 34.0 MB | 23.0 MB |

The build uses bge-small-en-v1.5, chosen with the eval (see below).

`vectors.json` stores all vectors as one base64 string of Float32 values. That keeps full precision at about 5.3 bytes per value, against 8 to 10 bytes for decimal numbers. Rounded decimals or 8-bit quantization would be smaller but lose precision; the eval can show whether that loss matters.

With the chosen settings the index has a little over 400 chunks and is about 1.3 MB.

## Evaluation

`eval/questions.json` holds 66 questions: for every project, "Does it connect to any external MCP services?", "Is it deployed? Can people use it?" and "Did AI just build it?"; questions taken from each README; questions about Shimi's background, way of working and project ideas; and 6 questions that nothing in the corpus answers, to test the "not found" threshold. Each question names its expected chunks by project and section, not chunk id, so the questions survive re-chunking. A question whose answer is not documented yet can be marked `pending`, which leaves it out of the score.

- **recall@k**: share of answerable questions with at least one expected chunk in the top k.
- **MRR**: mean of 1 / rank of the first expected chunk (0 if not in the top 10).
- **False "not found"**: an answerable question whose best score is below the threshold. **False match**: an unanswerable question whose best score reaches it.

### Settings compared (2026-12-24)

| Model | Chunk size | Overlap | Chunks | Index KB | recall@1 | recall@3 | recall@5 | MRR | Best threshold | Wrong calls at it |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| bge-small | 200 | 0.1 | 697 | 1990 | 63% | 80% | 80% | 0.720 | 0.68 | 0 |
| bge-small | 200 | 0.2 | 734 | 2104 | 57% | 80% | 83% | 0.693 | 0.67 | 0 |
| bge-small | 320 | 0.1 | 467 | 1441 | 57% | 78% | 78% | 0.681 | 0.68 | 0 |
| bge-small | 320 | 0.2 | 477 | 1485 | 53% | 80% | 83% | 0.672 | 0.68 | 0 |
| bge-small | 400 | 0.1 | 384 | 1238 | 50% | 73% | 85% | 0.648 | 0.68 | 0 |
| bge-small | 400 | 0.2 | 395 | 1281 | 55% | 75% | 85% | 0.677 | 0.69 | 0 |
| minilm | 128 | 0.1 | 1095 | 2933 | 68% | 80% | 83% | 0.747 | 0.5 | 0 |
| minilm | 128 | 0.2 | 1179 | 3167 | 65% | 78% | 80% | 0.720 | 0.49 | 0 |
| minilm | 200 | 0.1 | 697 | 1990 | 65% | 75% | 83% | 0.721 | 0.45 | 0 |
| minilm | 200 | 0.2 | 734 | 2104 | 65% | 78% | 80% | 0.716 | 0.47 | 0 |
| minilm | 240 | 0.1 | 598 | 1755 | 57% | 70% | 80% | 0.657 | 0.45 | 1 |
| minilm | 240 | 0.2 | 617 | 1823 | 53% | 78% | 83% | 0.657 | 0.46 | 1 |

"Best threshold" is the one with the fewest wrong found or not-found calls for that setting.

### What was chosen, and why

- **Model: bge-small-en-v1.5.** It and MiniLM reach the same recall@5 (80 to 85%). MiniLM's best MRR (0.747 at 128 tokens) needs 1,095 chunks, more than the 1,000 planned, a 2.9 MB index, and passages of about one paragraph, too short to read well as an answer. bge-small also separates answerable from unanswerable questions more clearly: the gap between them is 0.038 against 0.026 for MiniLM at its best and 0.003 at 200 tokens.
- **Chunk size 400, overlap 20%.** The highest recall@5 (85%), the fewest chunks (395) and the smallest index. At 400 tokens a whole 250-word FAQ section fits in one chunk, which is what the FAQ standard is designed for.
- **Threshold 0.66.** The value with the fewest wrong calls: one. "Is Shimi married?", which nothing answers, scores 0.668, just above "who came up with the project ideas?" at 0.661, so no threshold gets both right. It was 0.68 on the first corpus, then 0.66 and 0.67; new documents move the scores, so it is recalibrated each time. Any question that names Shimi scores fairly high against the profile. The threshold matters only when there is no AI answer, because the AI model sees the passages either way and judges for itself.
- **k: retrieve 5, show 3.** recall@5 is 85% against 75% at 3; the extra two are kept for project focus and duplicate removal. The language model gets 8 passages (`RETRIEVAL.answerK`), because the eval finds an expected passage for 95% of the questions in the top 8, against 88% in the top 5.

The differences between settings are small: with 40 answerable questions, one question is 2.5 points.

### Baseline

Measured through the same retriever the browser uses (project focus and duplicate collapsing included), with bge-small-en-v1.5, chunk 400, overlap 20%. The sources change over time, so each CI run prints a fresh report in its run summary.

| Snapshot | Chunks | recall@1 | recall@3 | recall@5 | MRR | Wrong "not found" / false matches |
| --- | --- | --- | --- | --- | --- | --- |
| 2026-12-24 | 395 | 55% | 75% | 88% | 0.682 | 0 / 0 |
| 2026-12-25, with the LinkedIn FAQ | 422 | 54% | 80% | 85% | 0.676 | 0 / 0 |
| 2026-12-25, with this project's FAQ and README | 436 | 57% | 79% | 88% | 0.698 | 0 / 0 |
| 2026-12-25, with Shimi's profile and 15 questions about it | 446 | 60% | 81% | 89% | 0.723 | 0 / 0 |
| 2026-12-30, with the topic model and the story behind each project | 460 | 65% | 85% | 90% | 0.761 | 0 / 1 |

The first two rows used threshold 0.68, the third 0.66, the fourth 0.67, the last 0.66. The number of scored questions grew from 40 to 42, 57 and then 60, as new documents and FAQs made pending questions answerable, and the expected passages of five questions were extended to include the new FAQ sections, so the rows are not a strict like-for-like comparison.

Per project, latest snapshot:

| Project | recall@5 | MRR | Questions |
| --- | --- | --- | --- |
| Is It Real? | 86% | 0.67 | 7 |
| Music Manager | 86% | 0.76 | 7 |
| Job Agents | 86% | 0.71 | 7 |
| LinkedIn post pipeline | 83% | 0.69 | 6 |
| readme-autoupdate | 83% | 0.75 | 6 |
| Portfolio RAG chatbot | 80% | 0.82 | 5 |
| General | 100% | 0.81 | 22 |

Six questions miss the top five: whether Is It Real? can say a photo is real, how to run Music Manager locally, whether Job Agents runs on local models, what the LinkedIn post pipeline costs, whether readme-autoupdate can change code, and whether this chatbot indexes source code. In each case the right project comes back. Two of the six passages are still among the eight that the AI model gets.

The latest numbers come from the build on GitHub, which makes the published index. Another machine rounds the 8-bit model's calculations differently, which moves one or two questions, so compare only runs from the same machine.

## Topic model

A small model, trained in this repository, that recognises what a question is about. It is trained and measured on every build, and used in three places: the search ranks sections that fit the topic a little higher, a question about recent activity gets [live data from GitHub](#live-data-from-github-mcp), and the statistics page counts the topics visitors ask about.

There are eleven topics: project status, recent activity, setup, how it works, services and data, AI in development, background, hiring fit, contact, small talk and off-topic. `topics/examples.json` says what each covers and holds 20 labelled example questions per topic.

1. The project names in a question are replaced by "the project", so the model learns what is asked and not about which project.
2. The embedding model turns the question into 384 numbers, as it does for the search.
3. A softmax regression multiplies them by the weights it learned and gives a probability for each topic.

| Decision | Why | Rejected alternative |
| --- | --- | --- |
| Softmax regression on existing embeddings | The embedding model already understands language, so 220 examples are enough. Training takes seconds and the result is 22 KB. | A neural network or a fine-tuned language model. They need far more examples. |
| Written in JavaScript, about 30 lines | Runs in the existing build, and every step can be read. | Python with scikit-learn. A second toolchain for the same calculation. |
| Mask project names | Cross-validation: 80% with, 77% without. | The question as typed. |
| Weight decay 0.003 | Best of three values in cross-validation. It keeps the model from learning 20 examples by heart. | No decay. |

Result on 2026-12-30: 80% in cross-validation on the examples, and 89% (75 of 84) on the test questions in `topics/test-questions.json`. Always guessing the most common topic would give 21%.

Read the 89% with care. The examples were written by someone who had already seen the test questions, and an earlier trial on Shimi's questions led to the hiring fit topic. The recent activity topic came later, and its 8 test questions were written together with its examples (7 of 8 right). No test question is among the examples (a unit test checks this), but only new questions can give a fully fair score. Probabilities are often low, because 20 examples per topic is little, so the model should nudge and not decide.

The build stops if the accuracy on the test questions is below 80%.

**In the search.** Every project has the same FAQ headings, so a topic points to a section: a question about status fits "Status" (`TOPICS` in `config.js`). Each such section gets `RETRIEVAL.topicBoost` (0.04) times the probability of the topic added to its score. It is never a filter, so a wrong topic costs a place or two and not the answer.

| Eval, 60 questions | recall@1 | recall@3 | recall@5 | recall@8 | MRR |
| --- | --- | --- | --- | --- | --- |
| Without the topic model | 58% | 82% | 88% | 92% | 0.714 |
| With it | 65% | 85% | 90% | 93% | 0.761 |

Every build repeats this comparison in its run summary. Values from 0.03 to 0.06 give nearly the same result, so the exact number matters little. The same questions were used to choose it and to measure it, so expect a smaller gain on new ones.

If `topics.json` cannot be loaded, the search works without it.

## Retrieval in the browser

`src/retriever.js` exposes one function, `retrieve(question)`, which the UI calls:

1. Rejects an empty question, or one longer than `RETRIEVAL.maxQuestionLength`, without embedding it.
2. Refuses to start if `vectors.json` was built with a different model, version, dimension, pooling or query prefix than the configured model. Mismatched vectors give meaningless scores and no error, so this fails loudly instead.
3. If the question names no project, "you" and "your" are replaced by Shimi's name (`src/person.js`), because the model cannot know who "you" is. The same goes for "him" and "his".
   Then it embeds the question and scores it against every chunk (brute force; see `src/similarity.js`).
4. **Project focus**: if the question names a project, by name or alias ("Music Manager", "youtube-music"), only that project's chunks and the general chunks are kept. A follow-up such as "does it use MCP?" keeps the project of the visitor's earlier questions, or of the last answer. Other questions that name no project search everything.
5. **Topic nudge**: sections that fit the question's likely topic rank a little higher (see [Topic model](#topic-model)). The threshold still judges the plain similarity.
6. Collapses near-duplicates: neighbouring chunks of one section share their overlap, so only the better one is kept.
7. Returns the best passages: 8 for the AI model, or 5 without it. If the best score is below the threshold, the status is `not-found`. The AI model still sees those passages, because it can tell an unusual question from one nothing answers; without an AI answer the UI shows an honest "not found" message.

Project focus was compared with the eval: filtering, boosting named-project chunks by 0.05, and no focus all reach recall@5 88% (MRR 0.682, 0.681 and 0.679). Filtering was kept because it guarantees that a question about one project never shows another project's facts, and the eval shows it costs nothing. Collapsing duplicates raised recall@5 from 85% to 88%, because it frees result slots.

Future work, out of scope for v1: reranking with a cross-encoder (retrieve wide, rerank, keep the best few) and hybrid keyword and vector search, for exact terms such as library names.

## The chat widget

`<portfolio-rag-chat>` is a web component with no framework, because the portfolio is one plain HTML file with inline CSS and no build step. It uses the portfolio's colour and font variables when they are present on the page, so it matches the site in light and dark mode, and falls back to the same values otherwise. The styles are in `src/chat-widget/styles.js`.

The portfolio is drawn as a transit map, and the chat is a station on it:

| Part | Design | Why |
| --- | --- | --- |
| Button and visitor's messages | Yellow | On the page yellow means a person. |
| Answers | Soft grey box, with sources below as numbered stops in the colour of each project's line | The number in the text and the stop in the list are visibly the same thing, and the colour says which project it is. |
| Opening | The button grows into the panel, then the six project lines are drawn in the header | Shows where the panel came from. |
| Waiting | A train moves between stops, next to the current step | An answer takes a few seconds, and movement shows that it is being worked on. |
| Answer | Typed out, at most 5 seconds; a click or a new question shows the rest at once | Feels like someone writing back, without holding up a fast reader. The service sends an answer only after checking its sources, so the text arrives whole and the typing is done in the browser (`typing.js`). |

Visitors who ask their system for reduced motion get none of the movement, and answers appear at once.

To add it to a page on shimig.github.io:

```html
<script type="module" src="https://shimig.github.io/portfolio-rag/src/chat-widget/chat-widget.js"></script>
<portfolio-rag-chat></portfolio-rag-chat>
```

- **Lazy loading.** Visitors who never open the panel download only the small widget modules. On first open, the model (about 33 MB), the ONNX runtime (about 26 MB) and the index load, with a progress message, and the browser caches them.
- **Self-hosted.** transformers.js, the ONNX runtime files and the model files are served from this site, and remote model loading is switched off. The only other hosts contacted are the [answer service](#answer-service) and GoatCounter, for [usage statistics](#usage-statistics).
- **Answers.** An answer is plain text (never parsed as HTML) with numbered links to its sources, and asks whether it was helpful. The last two questions are sent along, so follow-ups work. A visible note says that AI writes the answers, that they can be wrong, and what happens to a question.
- **Fallback.** When the service gives no usable answer, the panel says so and shows the three closest passages, each with a link to the source. Below the threshold it says it could not find the answer and links to every project.
- **One switch.** `ANSWERS.service` in `config.js` is the address of the answer service. Empty turns the AI off: the chat shows passages only, and questions stay in the browser.
- **Accessibility.** Keyboard usable (the panel opens with focus in the question box, Escape closes it and returns focus to the button), visible focus outlines, and labelled controls. Screen readers get each answer once and whole, not letter by letter. On a phone the panel fills the screen, and it opens without the keyboard covering it.
- **Limits.** Questions are capped at 300 characters.

Size of the deployed site: about 61 MB, mostly the model (32.4 MB) and the ONNX runtime (25.6 MB). Every file is checked against GitHub Pages' 100 MB file limit at build time.

## Privacy

- The search runs on the visitor's device. The question, its likely topic, the visitor's last two questions, the projects of the last answer and the keys of the passages found are then sent to the answer service on Cloudflare, which passes them to the AI model. Cloudflare does not use them for training.
- The text of a question is stored only when the documents do not cover it, and is deleted after 30 days. The IP address is never stored. See [Answer service](#answer-service).
- Visits and chat use are counted with GoatCounter, which uses no cookies. See [Usage statistics](#usage-statistics). No code is loaded from third parties.
- Everything in `vectors.json` is public. Only listed documentation from public repositories is indexed, and the build stops if a document contains a known credential format.

## Usage statistics

`src/stats/page-stats.js` counts visits on every page that loads it, with [GoatCounter](https://www.goatcounter.com). The chat adds events to the same dashboard:

| Event | Counted | Answers |
| --- | --- | --- |
| `chat-opened`, `chat-ready` | Once per visit | How many visitors open the chat, and how many wait for the download |
| `chat-load-failed` | Every time | Whether the chat breaks for visitors |
| `chat-answer-shown`, `chat-fallback-shown` | Every time | How many questions get an AI answer, and how many do not |
| `chat-passages-shown`, `chat-not-found` | Every time | What was shown without an AI answer: passages, or nothing found |
| `chat-answer-helpful`, `chat-answer-not-helpful` | Every time | Whether visitors find the answers useful |
| `chat-source-opened` | Every time | Whether visitors follow the sources |

- **What is sent.** GoatCounter receives the page address, the referring site, the page title and the screen width, and derives browser, device type and country from the request. Event names are fixed in `src/stats/events.js`, and the code accepts nothing else, so a question cannot reach the statistics.
- **Why GoatCounter.** It is free for a personal site, uses no cookies, comes with a dashboard and accepts custom events. Cloudflare Web Analytics has no custom events, so chat use would be invisible.
- **Why the script is self-hosted.** A copy in `src/stats/vendor/` cannot be changed by a third party. The cost is updating it by hand.
- **On and off.** `STATS.siteCode` in `config.js` is the one switch for every page. Empty means nothing is counted.
- **Your own visits.** Open the page once with `#toggle-goatcounter` at the end of the address to stop counting that browser. Visits to localhost are never counted.
- **Limits.** Ad blockers hide some visits, so the numbers are a minimum.

## Answer service

`worker/` is a small Cloudflare Worker that writes the answers.

`POST /ask` takes a question and the keys of up to eight passages. It checks the limits, loads the passages from this site, asks the language model for a short answer from them, checks its sources, records the outcome and replies with a `status`. Up to two earlier questions and the projects of the last answer can be sent along, so a follow-up such as "what is the project?" is understood.

| Decision | Why |
| --- | --- |
| The browser sends passage keys, not text | The service only ever works on published documents, so a stranger cannot use it to run prompts on their own text. |
| One file per passage, `passages/<key>.json` | Reading the whole index would use too much of the 10 ms of processing time the free plan allows. The key is a hash of the content, so it always means exactly one text, and a rebuilt index needs no new deployment of the Worker. |
| The model decides whether the passages answer the question | A similarity score cannot tell "Is Shimi married?" from a question the profile answers. The model starts each reply with one of five outcomes: answered, partial, not covered, off-topic or chat. |
| The model always gets a short profile of Shimi and one line per project (`worker/src/basics.js`) | "Why should I hire Shimi?" must not depend on what the search happened to find. Costs about 600 tokens a question. |
| Friendly tone, and a related question to ask next | When something is not covered, the model names the closest thing that is and suggests a question, shown as a button. It speaks for Shimi, but every fact still needs a source. |
| A question in Hebrew is translated first (`POST /translate`), and answered in Hebrew | The documents and the search model are English. A search model that knows both would be a much bigger download for every visitor, and all settings would have to be measured again. The translation counts as a question in the limits, so a Hebrew question uses two. |
| Factual answers without a valid source are thrown away | The reader can check every claim. Numbers that match no passage are removed. The model is asked once more, then the backup model (the order is `ATTEMPTS` in `worker/src/models.js`), and if that fails too the chat shows passages. |
| Cloudflare Workers AI, starting with Gemma 4 26B | Free up to about 350 answers a day, no API key, and not used for training. The models, in the order they are tried, are one line (`ATTEMPTS`) in `worker/src/models.js`. Chosen with the answer test on 83 questions: GLM 4.7 Flash was faster but stated more things the documents do not say, so it is only the backup. gpt-oss-20b often left out its sources, so 12% of its replies were unusable. |
| Limits and usage in one Durable Object | It handles requests one at a time, so the daily limit is exact everywhere. It is created by the first deploy, while a D1 database would have to be set up by hand and needs wider deployment permissions. |
| 250 questions a day, 10 a minute per visitor | Stays inside the free AI allowance and stops one visitor from using it up. Set in `worker/src/limits.js`. |

**Stored per question:** time, outcome, projects named, topic, whether live data was read, duration, model and tokens. The text of a question is kept only when the documents do not cover it, to show what is missing. It is stored apart from the rest and deleted after 30 days. The IP address is never stored; it is held in memory for a minute to apply the limit.

**Setup, once:** in the Cloudflare dashboard, go to Workers & Pages, create an application by importing this repository, name it `portfolio-rag`, and set the root directory to `worker`. The deploy command stays `npx wrangler deploy`. Cloudflare also builds a preview of each pull request; the empty `previews` block in `wrangler.jsonc` gives it no AI and no allowed origin, so it uses none of the AI allowance and refuses every question. Cloudflare then deploys each push to `main`, and no Cloudflare token is stored in GitHub.

The "Cloudflare Workers and Pages" GitHub app must have access to this repository (GitHub, Settings, Applications). Without it, Cloudflare may build once and then never hear about later pushes, so the Worker stays on old code. The deploy log shows which code is live: it lists an `AI` binding once the version with the model is deployed.

### Live data from GitHub (MCP)

The index is rebuilt once a week, so the documents cannot say what happened yesterday. When the topic model says that a question is about recent activity, the Worker asks [GitHub's MCP server](https://github.com/github/github-mcp-server) and gives the result to the AI model as extra numbered passages. An answer that uses them shows "Live from GitHub" next to the source.

| Decision | Why | Rejected alternative |
| --- | --- | --- |
| GitHub's own MCP server | It fills a real gap, is free, and reads only what is public anyway. | DeepWiki: no token needed, but its replies are AI text nobody checked. A calendar: too private for a public chat. |
| The code chooses the tool, not the AI model | `list_commits` and `get_latest_release`, for the six projects in `config.js`. A visitor cannot make the bot call anything else, and no extra AI call is needed. | Letting the model pick from GitHub's tools. |
| A small client, `worker/src/mcp-client.js` | MCP 2026-07-28 needs no handshake, so one tool call is one request. The official TypeScript client took about 31 ms of processing time on its first call in a test; the free plan stops a request after 10 ms. | The official client. Better if the bot ever needs more of the protocol. |
| 3 seconds, then the documents | The chat must work when GitHub does not. The model is told that live data is missing, so it can say so. | Waiting, or an error message. |
| Results kept for 15 minutes | Repeated questions are faster and do not use up GitHub's limits. | Asking every time. |

With a project named, the passage holds its newest commits and its latest release. Otherwise it holds the newest commits of every project, and is used only when all six could be read, because "the latest change" would be wrong with one missing. Merge commits are left out, and edits to documents are only mentioned when they are the newest change.

**The token.** GitHub's server needs one even for public data. It is a fine-grained token limited to read-only access to public repositories, stored in Cloudflare as the secret `GITHUB_MCP_TOKEN` (Settings, Variables and Secrets) and never in this repository. The visitor's question is not sent to GitHub. Without the token, or when it expires, the bot answers from the documents, and the statistics page shows it under "Live data from GitHub".

### Statistics page

`GET /stats` on the Worker shows questions per day, outcomes, topics, live lookups on GitHub, projects named, reply time, the share of today's limits used, and the questions the documents do not cover. It points out when the bot reached 70% of its daily limit on three days of the last week, which is the moment to consider a paid plan. The answer tests mark their questions with `test`, so they do not count, except in today's limits.

It is behind a password (any user name works). In the Cloudflare dashboard, open the `portfolio-rag` Worker, Settings, Variables and Secrets, and add `STATS_PASSWORD` with the type Secret: a random one of at least 20 characters. Until then the page stays closed. The page runs no scripts, because it shows text that strangers typed.

A password was chosen over Cloudflare Access, because Access asks for payment details even on its free plan, and this project should not be able to create a bill.

**Locally:** `npm ci` and `npm run dev` in `worker/`. A `STATS_PASSWORD=...` line in `worker/.dev.vars` (not committed) opens the statistics page there. `npm run check` there bundles it without deploying.

## PROJECT_FAQ.md files

Each project should have a `PROJECT_FAQ.md` with the same five sections, so the same question lands on the same section in every project. `npm run check:faq` checks the fetched FAQ of every project, and this repository's own, against the standard in `scripts/lib/faq-standard.js`:

- exactly the five headings, in order;
- 60 to 250 words per section, so one section is about one chunk;
- each section opens with the project name, because a passage is shown on its own;
- the section on AI use is the approved text, word for word, including the project-specific sentence.

It also warns about project-specific sentences that are not written yet. Their placeholders are removed before indexing, so visitors never see them. To check one file while writing it: `node scripts/check-faq.js path/to/PROJECT_FAQ.md --project job-agents`. Open items are tracked in `docs/faq-open-items.md`.

## Build and deploy

`.github/workflows/build-rag-index.yml` runs on every push to `main`, every Monday at 12:00 UTC, and on demand from the Actions tab. It lints, runs the unit tests, fetches the documentation, builds the index, runs the eval, builds the site and deploys it to GitHub Pages. Pull requests run the same checks and do not deploy.

- **Why a weekly run.** The documentation lives in other repositories, and a push there cannot start this workflow without a cross-repository token. A weekly rebuild keeps the index fresh with no secret at all. A manual run picks up a change straight away.
- **No secrets.** Every source repository is public, so the fetch needs no token, and Pages deploys with the workflow's own short-lived token. The workflow's default permission is read-only; only the deploy job may write to Pages.
- **Pinned actions.** Each action is pinned to a full commit, with the version in a comment, so a moved tag cannot change what runs.
- **Model cache.** The model (about 34 MB) is cached between runs, keyed on `config.js`, where its revision is pinned.
- **Eval gate.** A recall@5 below 80% stops the deploy, so the site keeps the last good index. The full report is in the run summary. It was only a warning until every project had a complete FAQ.
- **Note.** GitHub turns off scheduled workflows after 60 days without activity in the repository; a manual run turns them back on.

One-time setup: in the repository's Settings, Pages, set "Source" to "GitHub Actions". The site is then published at https://shimig.github.io/portfolio-rag/.

## Layout

| Path | What it is |
| --- | --- |
| `config.js` | Model, chunking and retrieval settings, the project list, and what is included in or excluded from the corpus. |
| `scripts/` | Build-time scripts that run in Node and GitHub Actions. |
| `src/` | Code that runs in the visitor's browser. |
| `worker/` | The answer service, a Cloudflare Worker. |
| `corpus/` | Documents written for the index that do not live in a project repository. |
| `topics/` | Labelled questions that train and test the topic model. |
| `eval/` | Test questions, the retrieval evaluation and the answer test. |
| `tests/` | Unit tests. |
| `.github/workflows/` | The build and deploy workflow, and the "Test the AI answers" workflow. |
| `docs/` | Working notes for this project, such as the list of open FAQ placeholders. |
