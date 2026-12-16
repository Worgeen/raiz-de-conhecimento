// Test helpers: a temporary library on disk and small builders. Not used by the skill itself.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'raiz-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

export function put(base, rel, content) {
  const file = path.join(base, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  return file;
}

export const get = (base, rel) => fs.readFileSync(path.join(base, rel), 'utf8');
export const has = (base, rel) => fs.existsSync(path.join(base, rel));

export function labelled(labels, body = '') {
  const lines = Object.entries(labels).map(([k, v]) => `${k}: ${JSON.stringify(v)}`);
  return `---\n${lines.join('\n')}\n---\n${body}`;
}

// --- A small, complete and correct library ---
import { shelve } from '../lib/shelve.mjs';
import { describeParts } from '../lib/card.mjs';
import { verify } from '../lib/confirm.mjs';
import { refreshMaps } from '../lib/maps.mjs';
import { addQuestions, saveAnswers } from '../lib/blind.mjs';

export const PART_TEXT = '# Study\n\nShort files are read in full by the agent, and long files are not.\n\nMaps must be short and must point to the file.\n';
export const QUOTES = { files: 'Short files are read in full by the agent', maps: 'Maps must be short and must point' };

export function rootCard(over = {}) {
  return labelled({
    type: 'Root',
    title: 'File size',
    description: 'Limits for files that an AI reads.',
    'x-raiz-use-when': 'You decide the size of a file.',
    status: 'draft',
    'x-raiz-branches': [
      { id: 'write-files', title: 'Write files', description: 'Rules to write a file.' },
      { id: 'write-maps', title: 'Write maps', description: 'Rules to write a map.' },
    ],
    ...over,
  });
}

export const BODY = '\n# Rule\nKeep it short.[^study]\n\n# Why\nAn agent can stop early.\n\n# Limits\nNot tested with notes.\n\n[^study]: Study\n';

export function leaf(over = {}, body = BODY) {
  return labelled(
    {
      type: 'Leaf',
      title: 'Keep files short',
      description: 'Short files are read in full.',
      'x-raiz-use-when': 'You write a file for an AI.',
      'x-raiz-branch': 'write-files',
      sources: [{ id: 'study', resource: '../originals/study/parts/001.md', title: 'Study', 'x-raiz-quote': QUOTES.files }],
      generated: { by: 'claude-code/test', at: '2026-12-01T10:00:00Z' },
      status: 'draft',
      ...over,
    },
    body,
  );
}

/** One draft root, one source, two confirmed leaves, maps up to date. The blind test passed, if `tested`. */
export function smallLibrary(t, { tested = true } = {}) {
  const dir = tempDir(t);
  const library = path.join(dir, 'lib');
  put(library, 'index.md', labelled({ okf_version: '0.3', title: 'Library', description: 'All knowledge.' }));
  put(library, 'size/root.md', rootCard());
  shelve({ library, root: 'size', source: 'study', file: put(dir, 'study.md', PART_TEXT), title: 'Study' });
  describeParts(path.join(library, 'size/originals/study'), [{ part: 1, about: 'File and map size', left_out: [] }]);
  put(library, 'size/leaves/keep-files-short.md', leaf());
  put(library, 'size/leaves/keep-maps-short.md', leaf({
    title: 'Keep maps short',
    description: 'A map points to files.',
    'x-raiz-use-when': 'You write a map.',
    'x-raiz-branch': 'write-maps',
    sources: [{ id: 'study', resource: '../originals/study/parts/001.md', title: 'Study', 'x-raiz-quote': QUOTES.maps }],
  }, BODY.replace('Keep it short.', 'Point, as [short files](keep-files-short.md) do.')));
  verify(library, ['size/leaves/keep-files-short.md', 'size/leaves/keep-maps-short.md'], 'claude-code/checker');
  refreshMaps(library);
  if (tested) {
    const leaves = ['leaves/keep-files-short.md', 'leaves/keep-maps-short.md', null, null];
    addQuestions(library, 'size', leaves.map((l, i) => ({ question: `Question ${i + 1}?`, leaf: l })));
    saveAnswers(library, 'size', leaves.map((l, i) => ({ n: i + 1, reached: l })));
  }
  return { dir, library };
}

export const edit = (library, rel, from, to) => {
  const before = get(library, rel);
  if (!before.includes(from)) throw new Error(`test: "${from}" is not in ${rel}`);
  fs.writeFileSync(path.join(library, rel), before.replace(from, to));
};
