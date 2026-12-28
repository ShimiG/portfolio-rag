import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitSections, packSection, chunkDocuments, githubAnchor, embeddingText, INTRO_SECTION } from '../scripts/chunk.js';

// Stand-in tokenizer for unit tests: one token per word plus two special
// tokens, like [CLS] and [SEP]. The real tokenizer is used by the build.
const fake = { count: (t) => t.split(/\s+/).filter(Boolean).length + 2 };
const words = (n, w = 'word') => Array.from({ length: n }, (_, i) => `${w}${i}`).join(' ');

test('splits on headings and treats the first H1 as the title', () => {
  const md = '# Title\nIntro text.\n\n## Status\nDone.\n\n### Detail\nMore.\n\n## Next\nLater.\n';
  const { title, sections: s } = splitSections(md);
  assert.equal(title, 'Title');
  assert.deepEqual(s.map((x) => x.path.join(' > ')), ['', 'Status', 'Status > Detail', 'Next']);
  assert.deepEqual(s.map((x) => x.body), ['Intro text.', 'Done.', 'More.', 'Later.']);
});

test('ignores heading-like lines inside code fences', () => {
  const { sections: s } = splitSections('## Setup\n```bash\n# install\nnpm i\n```\n');
  assert.equal(s.length, 1);
  assert.ok(s[0].body.includes('# install'));
});

test('builds GitHub-style anchors, numbering repeats', () => {
  assert.equal(githubAnchor('How AI was used?'), 'how-ai-was-used');
  assert.equal(githubAnchor('Node.js 22 & Express'), 'nodejs-22--express');
  const { sections: s } = splitSections('## Notes\na\n## Notes\nb\n');
  assert.deepEqual(s.map((x) => x.anchor), ['notes', 'notes-1']);
});

test('a short section stays one chunk', () => {
  assert.deepEqual(packSection('P - S', 'Short text.', fake, { maxTokens: 50, overlap: 0.15 }), ['Short text.']);
});

test('never exceeds the token limit, including header and special tokens', () => {
  const body = [words(30, 'a'), words(30, 'b'), words(80, 'c'), `- ${words(10, 'd')}\n- ${words(10, 'e')}`].join('\n\n');
  const header = 'Project - Section';
  for (const maxTokens of [20, 40, 64]) {
    const chunks = packSection(header, body, fake, { maxTokens, overlap: 0.15 });
    assert.ok(chunks.length > 1);
    for (const c of chunks) assert.ok(fake.count(`${header}\n\n${c}`) <= maxTokens, `${maxTokens}: ${c}`);
  }
});

test('keeps every word of the section', () => {
  const body = [words(30, 'a'), words(30, 'b'), words(30, 'c')].join('\n\n');
  const chunks = packSection('P - S', body, fake, { maxTokens: 40, overlap: 0.15 });
  const seen = new Set(chunks.join(' ').split(/\s+/));
  for (const w of body.split(/\s+/)) assert.ok(seen.has(w), `${w} was lost`);
});

test('consecutive chunks overlap by roughly the configured share', () => {
  const body = Array.from({ length: 12 }, (_, i) => `Sentence ${i} has exactly six words.`).join(' ');
  const maxTokens = 40;
  const chunks = packSection('P - S', body, fake, { maxTokens, overlap: 0.2 });
  assert.ok(chunks.length > 1);
  for (let i = 1; i < chunks.length; i++) {
    const prev = chunks[i - 1].split(/(?<=\.)\s+/);
    const next = chunks[i].split(/(?<=\.)\s+/);
    assert.equal(next[0], prev[prev.length - 1], `chunk ${i} does not start with the end of chunk ${i - 1}`);
    assert.ok(fake.count(next[0]) <= maxTokens * 0.2);
  }
});

test('chunks carry the contextual header and full metadata', () => {
  const docs = [
    {
      projectId: 'music-manager',
      projectName: 'Music Manager',
      type: 'faq',
      sourcePath: 'music-manager/PROJECT_FAQ.md',
      sourceUrl: 'https://github.com/ShimiG/music-manager/blob/abc/PROJECT_FAQ.md',
      markdown: '# Music Manager FAQ\n\n## Status\nReleased.\n\n## How AI was used\nIn two stages.\n',
    },
    {
      projectId: 'music-manager',
      projectName: 'Music Manager',
      type: 'overview',
      sourcePath: 'portfolio-html/docs/index.html#music-manager',
      sourceUrl: 'https://shimig.github.io/portfolio-html/#music-manager',
      markdown: 'Intro without heading.\n',
    },
  ];
  const chunks = chunkDocuments(docs, fake, { maxTokens: 100, overlap: 0.15 });
  assert.equal(chunks.length, 3);
  const [status, ai, intro] = chunks;
  assert.equal(status.header, 'Music Manager - Status');
  assert.equal(embeddingText(status), 'Music Manager - Status\n\nReleased.');
  assert.equal(status.sourceUrl, 'https://github.com/ShimiG/music-manager/blob/abc/PROJECT_FAQ.md#status');
  // The older FAQ heading maps to the standard one.
  assert.equal(ai.section, 'How AI was used in development');
  assert.equal(intro.section, INTRO_SECTION);
  assert.equal(intro.sourceUrl, docs[1].sourceUrl);
  assert.equal(new Set(chunks.map((c) => c.id)).size, chunks.length);
  for (const c of chunks) {
    for (const key of ['id', 'projectId', 'projectName', 'type', 'section', 'sourcePath', 'sourceUrl', 'text']) {
      assert.ok(c[key], `missing ${key}`);
    }
  }
});

test('a document title names the section for docs, not for READMEs', () => {
  const doc = (type) => ({
    projectId: 'p',
    projectName: 'P',
    type,
    sourcePath: `p/${type}.md`,
    sourceUrl: `https://github.com/ShimiG/p/blob/c/${type}.md`,
    markdown: `# 0003 Offline only\n\n**Status:** accepted\n\n## Decision\n${words(50)}\n`,
  });
  const [d] = chunkDocuments([doc('doc')], fake, { maxTokens: 200, overlap: 0.15 });
  assert.equal(d.section, '0003 Offline only > Decision');
  const [r] = chunkDocuments([doc('readme')], fake, { maxTokens: 200, overlap: 0.15 });
  assert.equal(r.section, 'Decision');
});

test('a very short intro is joined to the next section instead of standing alone', () => {
  const chunks = chunkDocuments(
    [
      {
        projectId: 'p',
        projectName: 'P',
        type: 'doc',
        sourcePath: 'p/d.md',
        sourceUrl: 'https://github.com/ShimiG/p/blob/c/d.md',
        markdown: `# Title\n\n**Status:** accepted\n\n## Context\n${words(20)}\n`,
      },
    ],
    fake,
    { maxTokens: 200, overlap: 0.15 },
  );
  assert.equal(chunks.length, 1);
  assert.ok(chunks[0].text.startsWith('**Status:** accepted'));
  assert.equal(chunks[0].section, 'Title > Context');
});

test('a short lead-in is filled up from the next block rather than left alone', () => {
  const body = `Lead-in sentence.\n\n${Array.from({ length: 6 }, (_, i) => `Item ${i} ${words(5, `w${i}`)}.`).join(' ')}`;
  const chunks = packSection('P - S', body, fake, { maxTokens: 30, overlap: 0.15 });
  assert.ok(fake.count(`P - S\n\n${chunks[0]}`) > 30 / 4, `first chunk too small: ${chunks[0]}`);
  for (const c of chunks) assert.ok(fake.count(`P - S\n\n${c}`) <= 30);
});

test('the repeated part never starts in the middle of a sentence', () => {
  const rule = 'The check rejects the edit if it touches the design or adds scripts or drops a project or links to a private repository.';
  const body = `${'First words here. '.repeat(6)}${rule} Then a pull request opens.\n\n${'Next block of text. '.repeat(8).trim()}`;
  const chunks = packSection('P - S', body, fake, { maxTokens: 50, overlap: 0.3 });
  assert.ok(chunks.length > 1);
  for (const c of chunks) if (c.includes('drops a project')) assert.ok(c.includes(rule), c);
  assert.ok(chunks[1].startsWith('Then a pull request opens.'), chunks[1]);
});

test('a sentence wrapped over several lines is not cut at a line end', () => {
  const item = (n) => `${n}. The check rejects the edit if it touches the\n   design, adds scripts or drops a project.`;
  const body = Array.from({ length: 8 }, (_, i) => item(i + 1)).join('\n');
  const chunks = packSection('P - S', body, fake, { maxTokens: 50, overlap: 0.2 });
  assert.ok(chunks.length > 1);
  for (const c of chunks) assert.match(c, /^\d\. The check/);
});
