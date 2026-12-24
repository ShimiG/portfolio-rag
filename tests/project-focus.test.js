import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createProjectMatcher } from '../src/project-focus.js';
import { PROJECTS } from '../config.js';

const match = createProjectMatcher(PROJECTS);

test('finds a project by its name or an alias, ignoring case', () => {
  assert.deepEqual(match('Is Music Manager deployed?'), ['music-manager']);
  assert.deepEqual(match('what does youtube-music do'), ['music-manager']);
  assert.deepEqual(match('Does Is It Real? use MCP?'), ['is-it-real']);
  assert.deepEqual(match('How does job-search-agent-wf score jobs?'), ['job-agents']);
});

test('finds several projects in one question', () => {
  assert.deepEqual(match('Compare Job Agents and readme-autoupdate'), ['job-agents', 'readme-autoupdate']);
});

test('matches whole words only', () => {
  assert.deepEqual(match('Is this photo real?'), []);
  assert.deepEqual(match('Does it use MCP?'), []);
  assert.deepEqual(match('Tell me about the musician manager role'), []);
});
