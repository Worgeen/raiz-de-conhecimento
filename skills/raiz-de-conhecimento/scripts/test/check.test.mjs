import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { check } from '../lib/check.mjs';
import { refreshMaps } from '../lib/maps.mjs';
import { verify } from '../lib/confirm.mjs';
import { smallLibrary, get, put, edit, leaf, rootCard, labelled, BODY, QUOTES } from './helpers.mjs';

const F = 'size/leaves/keep-files-short.md';
const M = 'size/leaves/keep-maps-short.md';
const P = 'size/originals/study/parts/001.md';
const show = (issues) => issues.map((i) => `${i.level} ${i.code} ${i.file}`);
const errors = (library, o) => check(library, o).filter((i) => i.level === 'error');
const codes = (issues) => [...new Set(issues.map((i) => i.code))];

/** Change a leaf, confirm nothing, and return the error codes of this file. */
function afterEdit(t, file, from, to) {
  const { library } = smallLibrary(t);
  edit(library, file, from, to);
  refreshMaps(library);
  return codes(errors(library).filter((i) => i.file === file));
}

test('a correct library has no errors and no warnings, also for the gate', (t) => {
  const { library } = smallLibrary(t);
  assert.deepEqual(show(check(library, { gate: true })), []);
});

test('every problem says how to correct it', (t) => {
  const { library } = smallLibrary(t);
  edit(library, M, 'keep-files-short.md', 'nothing.md');
  for (const i of errors(library)) assert.ok(i.message && i.fix, JSON.stringify(i));
});

test('finds a broken link', (t) => assert.ok(afterEdit(t, M, '(keep-files-short.md)', '(nothing.md)').includes('link')));
test('finds a link with the wrong capital letters', (t) => assert.ok(afterEdit(t, M, '(keep-files-short.md)', '(Keep-Files-Short.md)').includes('link')));
test('finds a link out of the library', (t) => assert.ok(afterEdit(t, M, '(keep-files-short.md)', '(../../../study.md)').includes('link')));
test('finds a link with a path of the computer', (t) => {
  assert.ok(afterEdit(t, M, '(keep-files-short.md)', '(C:/Windows/win.ini)').includes('link'));
  assert.ok(afterEdit(t, M, '(keep-files-short.md)', '(file:///C:/Windows/win.ini)').includes('link'));
});
test('finds a link to the hidden folder and says where to link', (t) => {
  const { library } = smallLibrary(t);
  edit(library, M, '(keep-files-short.md)', '(../originals/study/.store/original.md)');
  assert.ok(errors(library).some((i) => i.code === 'link' && /parts/.test(i.fix)));
});
test('finds a wiki link', (t) => assert.ok(afterEdit(t, M, '[short files](keep-files-short.md)', '[[keep-files-short]]').includes('link')));
test('accepts a web link, a link from the top, and a link in code', (t) => {
  const { library } = smallLibrary(t);
  edit(library, M, '[short files](keep-files-short.md)', '[a](https://x.y) [b](/size/leaves/keep-files-short.md#rule) `[c](no.md)`');
  assert.ok(!codes(errors(library)).includes('link'));
});

test('finds a missing label and a label that is not valid', (t) => {
  assert.ok(afterEdit(t, F, 'description: "Short files are read in full."\n', '').includes('label'));
  assert.ok(afterEdit(t, F, 'status: "stable"', 'status: "ok"').includes('label'));
  assert.ok(afterEdit(t, F, 'title: "Keep files short"', 'title: Keep files short').includes('label'));
  assert.ok(afterEdit(t, F, '"x-raiz-branch"'.slice(1, -1) + ': "write-files"', 'x-raiz-branch: "none"').includes('label'));
  assert.ok(afterEdit(t, F, '2026-12-01T10:00:00Z', 'yesterday').includes('label'));
});

test('finds a date in the future', (t) => assert.ok(afterEdit(t, F, '2026-12-01T10:00:00Z', '2999-01-01T00:00:00Z').includes('label')));

test('finds a quote that differs by one character', (t) => assert.deepEqual(afterEdit(t, F, 'read in full by the agent"', 'read in full by an agent"').includes('quote'), true));
test('finds a quote that is too short to prove something', (t) => assert.ok(afterEdit(t, F, QUOTES.files, 'Short').includes('quote')));
test('finds a source that is not a part', (t) => assert.ok(afterEdit(t, F, '../originals/study/parts/001.md', 'https://example.com').includes('quote')));

test('finds a source without a footnote and a footnote without a source', (t) => {
  assert.ok(afterEdit(t, F, 'short.[^study]', 'short.').includes('footnote'));
  assert.ok(afterEdit(t, F, 'short.[^study]', 'short.[^study][^other]').includes('footnote'));
  assert.ok(afterEdit(t, F, '\n[^study]: Study', '').includes('footnote'));
});

test('finds a missing or empty section', (t) => {
  assert.ok(afterEdit(t, F, '# Why\nAn agent can stop early.', '').includes('section'));
  assert.ok(afterEdit(t, F, 'An agent can stop early.', '').includes('section'));
});

test('finds a changed part, a changed original, and a lost part', (t) => {
  for (const change of [
    (l) => edit(l, P, 'long files are not', 'long files are too'),
    (l) => edit(l, 'size/originals/study/.store/original.md', 'Study', 'study'),
    (l) => fs.rmSync(path.join(l, P)),
    (l) => fs.rmSync(path.join(l, 'size/originals/study/.store/original.md')),
    (l) => put(l, P, get(l, P).replaceAll('\n', '\r\n')),
  ]) {
    const { library } = smallLibrary(t);
    change(library);
    assert.ok(codes(errors(library)).includes('hash'));
  }
});

test('finds a changed download', (t) => {
  const { library } = smallLibrary(t);
  const file = 'size/originals/study/source.json';
  const card = JSON.parse(get(library, file));
  card.downloads = [{ file: '.store/a.pdf', sha256: 'x', bytes: 1 }];
  put(library, file, JSON.stringify(card));
  assert.ok(codes(errors(library)).includes('hash'));
  put(library, 'size/originals/study/.store/a.pdf', 'changed');
  assert.ok(codes(errors(library)).includes('hash'));
});

test('finds a leaf above the line limit and above the token limit', (t) => {
  assert.ok(afterEdit(t, F, '# Limits\n', `# Limits\n${'a\n'.repeat(100)}`).includes('size'));
  assert.ok(afterEdit(t, F, '# Limits\n', `# Limits\n${'word '.repeat(900)}\n`).includes('size'));
});

test('finds a map above the limit and says to open branch folders', (t) => {
  const { library } = smallLibrary(t);
  for (let i = 0; i < 41; i++) put(library, `size/leaves/idea-${i}.md`, leaf({ status: 'stable', title: `Idea ${i}` }));
  refreshMaps(library);
  const issue = errors(library).find((i) => i.code === 'size' && i.file === 'size/index.md');
  assert.match(issue.fix, /--open-branches/);
});

test('finds a map that is out of date, missing, or edited by hand', (t) => {
  const { library } = smallLibrary(t);
  edit(library, 'size/index.md', 'Short files', 'Small files');
  assert.ok(errors(library).some((i) => i.code === 'map' && i.file === 'size/index.md'));
  fs.rmSync(path.join(library, 'size/index.md'));
  assert.ok(errors(library).some((i) => i.code === 'map' && i.file === 'size/index.md'));
});

test('finds a stable leaf that nobody confirmed', (t) => {
  const { library } = smallLibrary(t);
  put(library, 'size/leaves/new-idea.md', leaf({ status: 'stable' }));
  refreshMaps(library);
  assert.ok(errors(library).some((i) => i.code === 'confirmation' && i.file.endsWith('new-idea.md')));
});

test('finds text that changed after the confirmation, also when the date did not change', (t) => {
  assert.deepEqual(afterEdit(t, F, 'Keep it short.', 'Keep it long.'), ['confirmation']);
  assert.deepEqual(afterEdit(t, F, '2026-12-01T10:00:00Z', new Date(Date.now() + 60000).toISOString()), ['confirmation']);
});

test('an empty line or a new link target does not cancel the confirmation', (t) => {
  assert.deepEqual(afterEdit(t, M, '# Why\n', '# Why\n\n'), []);
  assert.deepEqual(afterEdit(t, M, '(keep-files-short.md)', '(/size/leaves/keep-files-short.md)'), []);
});

test('finds an outdated leaf whose replacement is missing, draft, or itself', (t) => {
  const { library } = smallLibrary(t);
  const old = (to) => put(library, 'size/leaves/old.md', leaf({ status: 'deprecated', superseded_by: to }));
  const found = () => errors(library).some((i) => i.code === 'replacement' && i.file.endsWith('old.md'));
  old('keep-files-short.md');
  assert.equal(found(), false);
  old('nothing.md');
  assert.equal(found(), true);
  old('old.md');
  assert.equal(found(), true);
  put(library, 'size/leaves/new.md', leaf());
  old('new.md');
  assert.equal(found(), true);
  old('keep-files-short.md');
  edit(library, F, 'Keep it short.', 'Changed after the confirmation.');
  assert.equal(found(), true);
});

test('only the gate refuses a draft leaf and a part that is not finished', (t) => {
  const { library } = smallLibrary(t);
  put(library, 'size/leaves/new-idea.md', leaf());
  const file = 'size/originals/study/source.json';
  put(library, file, get(library, file).replace('"left_out": []', '"left_out": null'));
  refreshMaps(library);
  assert.deepEqual(codes(errors(library)), []);
  assert.deepEqual(codes(errors(library, { gate: true })).sort(), ['draft', 'part', 'test']);
});

test('the gate refuses a part that was read but has no leaf and no reason', (t) => {
  const { library } = smallLibrary(t);
  for (const f of [F, M]) fs.rmSync(path.join(library, f));
  refreshMaps(library);
  assert.ok(codes(errors(library, { gate: true })).includes('part'));
});

test('a leaf must be in the folder of its branch', (t) => {
  const { library } = smallLibrary(t);
  put(library, 'size/leaves/write-maps/wrong.md', leaf());
  assert.ok(errors(library).some((i) => i.code === 'place' && i.file.endsWith('wrong.md')));
  assert.ok(errors(library).some((i) => i.code === 'place' && i.file === F), 'a flat leaf in a root with branch folders');
});

test('checks the names of files and the card of the root', (t) => {
  const { library } = smallLibrary(t);
  put(library, 'size/leaves/Ação Nova.md', leaf());
  assert.ok(errors(library).some((i) => i.code === 'name'));
  put(library, 'size/root.md', labelled({ type: 'Root', title: 'T' }));
  assert.ok(errors(library).some((i) => i.code === 'label' && i.file === 'size/root.md'));
});

test('warns about a stale leaf, a pending conflict, a partial source, labels of a source, and unknown files', (t) => {
  const { library } = smallLibrary(t);
  edit(library, F, 'status: "stable"', 'status: "stable"\nstale_after: "2026-01-01"\nx-raiz-conflict: {"state":"pending","note":"n"}');
  const card = 'size/originals/study/source.json';
  put(library, card, get(library, card).replace('"state": "complete"', '"state": "partial"'));
  put(library, 'size/notes.txt', 'x');
  put(library, 'old-folder/a.md', 'x');
  refreshMaps(library);
  const issues = check(library);
  assert.deepEqual(codes(issues.filter((i) => i.level === 'error')), []);
  assert.deepEqual(codes(issues).sort(), ['conflict', 'partial', 'stale', 'unknown-file']);
});

test('checks only one root when asked', (t) => {
  const { library } = smallLibrary(t);
  put(library, 'other/root.md', rootCard({ title: 'Other' }));
  put(library, 'other/leaves/bad.md', 'no labels');
  refreshMaps(library);
  assert.deepEqual(show(check(library, { root: 'size' })), []);
  assert.ok(errors(library, { root: 'other' }).length);
  assert.throws(() => check(library, { root: 'none' }), /none/);
});

test('verify refuses a leaf with a wrong quote and changes nothing', (t) => {
  const { library } = smallLibrary(t);
  put(library, 'size/leaves/new-idea.md', leaf({}, BODY));
  edit(library, 'size/leaves/new-idea.md', QUOTES.files, 'This text is not in the part');
  const before = get(library, 'size/leaves/new-idea.md');
  assert.throws(() => verify(library, ['size/leaves/new-idea.md'], 'claude-code/x'), /quote/i);
  assert.equal(get(library, 'size/leaves/new-idea.md'), before);
});
