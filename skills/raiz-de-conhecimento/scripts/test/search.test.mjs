import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { search } from '../lib/search.mjs';
import { retire, verify } from '../lib/confirm.mjs';
import { shelve } from '../lib/shelve.mjs';
import { check } from '../lib/check.mjs';
import { smallLibrary, put, get, edit, leaf, rootCard } from './helpers.mjs';

const F = 'size/leaves/keep-files-short.md';
const M = 'size/leaves/keep-maps-short.md';

function stableLibrary(t) {
  const x = smallLibrary(t);
  edit(x.library, 'size/root.md', '"draft"', '"stable"');
  return x;
}
const files = (r) => r.results.map((x) => x.file);

test('finds the right leaf first and the part after the leaves', (t) => {
  const { library } = stableLibrary(t);
  assert.deepEqual(files(search(library, 'map points')), [M, 'size/originals/study/parts/001.md']);
});

test('ignores accents and capital letters, and finds keywords of the user', (t) => {
  const { library } = stableLibrary(t);
  edit(library, F, 'status: "stable"', 'status: "stable"\nx-raiz-keywords: ["tamanho máximo","seção"]');
  assert.equal(files(search(library, 'MAXIMO'))[0], F);
  assert.equal(files(search(library, 'Seção'))[0], F);
  assert.equal(files(search(library, 'secao'))[0], F);
});

test('finds the start of a word, so that a plural is found', (t) => {
  const { library } = stableLibrary(t);
  assert.ok(files(search(library, 'file')).includes(F));
});

test('a leaf with all the words is before a leaf with one word many times', (t) => {
  const { library } = stableLibrary(t);
  put(library, 'size/leaves/a.md', leaf({ title: 'Alpha alpha', description: 'Alpha alpha.', 'x-raiz-use-when': 'alpha', status: 'stable' }));
  put(library, 'size/leaves/b.md', leaf({ title: 'Alpha', description: 'With beta.', status: 'stable' }));
  assert.equal(files(search(library, 'alpha beta'))[0], 'size/leaves/b.md');
});

test('gives at most 10 results and keeps places for parts', (t) => {
  const { library } = stableLibrary(t);
  for (let i = 0; i < 20; i++) put(library, `size/leaves/agent-${i}.md`, leaf({ title: `Agent ${i}`, status: 'stable' }));
  const r = search(library, 'agent');
  assert.equal(r.results.length, 10);
  assert.ok(r.results.at(-1).file.includes('/parts/'));
  assert.ok(r.more > 0);
});

test('does not read the hidden folder', (t) => {
  const { library } = stableLibrary(t);
  put(library, 'size/originals/study/.store/note.md', 'zebra');
  assert.deepEqual(files(search(library, 'zebra')), []);
});

test('skips draft roots and draft leaves, and says how many', (t) => {
  const { library } = stableLibrary(t);
  put(library, 'other/root.md', rootCard({ title: 'Other' }));
  put(library, 'other/leaves/zebra.md', leaf({ title: 'Zebra', status: 'stable' }));
  put(library, 'size/leaves/zebra.md', leaf({ title: 'Zebra' }));
  const r = search(library, 'zebra');
  assert.deepEqual(r.results, []);
  assert.deepEqual([r.draftRoots, r.draftLeaves], [1, 1]);
  assert.equal(search(library, 'zebra', { drafts: true }).results.length, 2);
});

test('can search in one root only', (t) => {
  const { library } = stableLibrary(t);
  put(library, 'other/root.md', rootCard({ title: 'Other', status: 'stable' }));
  put(library, 'other/leaves/maps.md', leaf({ title: 'Maps', status: 'stable' }));
  assert.ok(files(search(library, 'maps', { root: 'other' })).every((f) => f.startsWith('other/')));
  assert.throws(() => search(library, 'maps', { root: 'none' }), /none/);
});

test('a text without words gives a clear error', (t) => {
  const { library } = stableLibrary(t);
  assert.throws(() => search(library, ' ?! '), /word/);
});

test('an outdated leaf comes after the current one and names its replacement', (t) => {
  const { library } = stableLibrary(t);
  put(library, 'size/leaves/short-files-2026.md', leaf({ title: 'Keep files short 2026' }));
  verify(library, ['size/leaves/short-files-2026.md'], 'claude-code/x');
  retire(library, F, 'size/leaves/short-files-2026.md');
  const r = search(library, 'keep files short').results;
  const old = r.find((x) => x.file === F);
  assert.equal(old.status, 'deprecated');
  assert.equal(old.replacement, 'size/leaves/short-files-2026.md');
  assert.ok(r.findIndex((x) => x.file === F) > r.findIndex((x) => x.file.endsWith('2026.md')));
});

test('retire connects the old leaf, keeps its text, and names the leaves that still cite it', (t) => {
  const { library } = stableLibrary(t);
  const body = get(library, F).split('---\n').at(-1);
  put(library, 'size/leaves/new.md', leaf({ title: 'New' }));
  verify(library, ['size/leaves/new.md'], 'claude-code/x');
  const r = retire(library, F, 'size/leaves/new.md');
  assert.deepEqual(r.citedBy, [M]);
  assert.match(get(library, F), /status: "deprecated"\n/);
  assert.match(get(library, F), /superseded_by: "new\.md"\n/);
  assert.equal(get(library, F).split('---\n').at(-1), body);
  assert.deepEqual(check(library).filter((i) => i.code === 'replacement'), []);
});

test('retire refuses a replacement that nobody confirmed, or the same leaf', (t) => {
  const { library } = stableLibrary(t);
  const before = get(library, F);
  put(library, 'size/leaves/new.md', leaf({ title: 'New' }));
  assert.throws(() => retire(library, F, 'size/leaves/new.md'), /confirmed/);
  assert.throws(() => retire(library, F, F), /same/);
  assert.equal(get(library, F), before);
});

test('retire refuses a circle', (t) => {
  const { library } = stableLibrary(t);
  put(library, 'size/leaves/new.md', leaf({ title: 'New' }));
  verify(library, ['size/leaves/new.md'], 'claude-code/x');
  retire(library, F, 'size/leaves/new.md');
  assert.throws(() => retire(library, 'size/leaves/new.md', F), /confirmed/);
});

test('a confirmation by a person stays when an AI confirms the same text', (t) => {
  const { library } = stableLibrary(t);
  verify(library, [F], 'human:ana');
  verify(library, [F], 'claude-code/x');
  assert.match(get(library, F), /"by":"human:ana".*"by":"claude-code\/x"/);
});

test('an original from a path with spaces and accents is shelved', (t) => {
  const { dir, library } = stableLibrary(t);
  const file = put(dir, 'Meus Estudos/Anotação 1.md', 'Minha ideia é esta.\n');
  shelve({ library, root: 'size', source: 'my-note', file, kind: 'note' });
  assert.equal(get(library, 'size/originals/my-note/parts/001.md'), 'Minha ideia é esta.\n');
  assert.ok(path.isAbsolute(file));
});
