import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { applyMove, planBranches, planMove } from '../lib/move.mjs';
import { refreshMaps } from '../lib/maps.mjs';
import { check } from '../lib/check.mjs';
import { retire, verify } from '../lib/confirm.mjs';
import { readCard } from '../lib/card.mjs';
import { shelve } from '../lib/shelve.mjs';
import { smallLibrary, get, has, put, edit, leaf, rootCard } from './helpers.mjs';

const F = 'size/leaves/keep-files-short.md';
const M = 'size/leaves/keep-maps-short.md';

/** Issues that are not about the blind test: the test of these leaves is not the subject here. */
const notBlind = (list) => list.filter((x) => !x.startsWith('error test '));

function go(library, plan) {
  applyMove(library, plan);
  refreshMaps(library);
  return check(library, { gate: true }).map((i) => `${i.level} ${i.code} ${i.file} ${i.message}`);
}

test('a plan changes nothing on disk', (t) => {
  const { library } = smallLibrary(t);
  const plan = planMove(library, F, 'size/leaves/short-files.md');
  assert.deepEqual(plan.moves, [[F, 'size/leaves/short-files.md']]);
  assert.deepEqual(plan.edits.map((e) => e.file), [M, 'size/.tests/questions.json']);
  assert.ok(has(library, F));
  assert.match(get(library, M), /\(keep-files-short\.md\)/);
});

test('renames a leaf and repairs the links to it, without a new confirmation', (t) => {
  const { library } = smallLibrary(t);
  assert.deepEqual(go(library, planMove(library, F, 'size/leaves/short-files.md')), []);
  assert.equal(has(library, F), false);
  assert.match(get(library, M), /\[short files\]\(short-files\.md\)/);
});

test('opens branch folders with no broken link and no lost confirmation', (t) => {
  const { library } = smallLibrary(t);
  assert.deepEqual(go(library, planBranches(library, 'size')), []);
  const moved = get(library, 'size/leaves/write-maps/keep-maps-short.md');
  assert.match(moved, /\(\.\.\/write-files\/keep-files-short\.md\)/);
  assert.match(moved, /"resource":"\.\.\/\.\.\/originals\/study\/parts\/001\.md"/);
  assert.match(get(library, 'size/index.md'), /^# Branches\n/);
  assert.deepEqual(planBranches(library, 'size').moves, []);
});

test('keeps anchors, links from the top, code, and web links', (t) => {
  const { library } = smallLibrary(t);
  edit(library, M, '(keep-files-short.md)', '(keep-files-short.md#rule) [b](/size/leaves/keep-files-short.md) [c](https://x.y/keep-files-short.md) `(keep-files-short.md)`');
  applyMove(library, planMove(library, F, 'size/leaves/short-files.md'));
  assert.match(get(library, M), /\(short-files\.md#rule\) \[b\]\(\/size\/leaves\/short-files\.md\) \[c\]\(https:\/\/x\.y\/keep-files-short\.md\) `\(keep-files-short\.md\)`/);
});

test('repairs the pointer of an outdated leaf', (t) => {
  const { library } = smallLibrary(t);
  put(library, 'size/leaves/new.md', leaf({ title: 'New' }));
  verify(library, ['size/leaves/new.md'], 'claude-code/x');
  retire(library, F, 'size/leaves/new.md');
  assert.deepEqual(notBlind(go(library, planMove(library, 'size/leaves/new.md', 'size/leaves/newer.md'))), []);
  assert.match(get(library, F), /superseded_by: "newer\.md"/);
});

test('renames a source and repairs the leaves and the card of the new version', (t) => {
  const { dir, library } = smallLibrary(t);
  shelve({ library, root: 'size', source: 'study-v2', file: put(dir, 'v2.md', 'New text\n'), replaces: 'study' });
  applyMove(library, planMove(library, 'size/originals/study', 'size/originals/first-study'));
  assert.equal(readCard(path.join(library, 'size/originals/study-v2')).replaces, 'first-study');
  assert.match(get(library, F), /originals\/first-study\/parts/);
  refreshMaps(library);
  assert.deepEqual(check(library).filter((i) => i.level === 'error'), []);
});

test('renames a root, and links from other roots continue to work', (t) => {
  const { library } = smallLibrary(t);
  put(library, 'other/root.md', rootCard({ title: 'Other' }));
  put(library, 'other/leaves/a.md', leaf({ sources: [{ id: 'study', resource: '../../size/originals/study/parts/001.md', title: 'S', 'x-raiz-quote': 'Short files are read in full' }] }).replace('Keep it short.', 'See [x](../../size/leaves/keep-files-short.md).'));
  verify(library, ['other/leaves/a.md'], 'claude-code/x');
  assert.deepEqual(notBlind(go(library, planMove(library, 'size', 'file-size'))), []);
  assert.match(get(library, 'other/leaves/a.md'), /\(\.\.\/\.\.\/file-size\/leaves\/keep-files-short\.md\)/);
});

test('moves a leaf to another branch folder and changes its branch', (t) => {
  const { library } = smallLibrary(t);
  go(library, planBranches(library, 'size'));
  const plan = planMove(library, 'size/leaves/write-files/keep-files-short.md', 'size/leaves/write-maps/keep-files-short.md');
  assert.deepEqual(go(library, plan), []);
  assert.match(get(library, 'size/leaves/write-maps/keep-files-short.md'), /x-raiz-branch: "write-maps"/);
  assert.equal(has(library, 'size/leaves/write-files'), false);
});

test('refuses a bad move', (t) => {
  const { library } = smallLibrary(t);
  const no = (from, to, why) => assert.throws(() => planMove(library, from, to), why);
  no(F, M, /already/);
  no('size/leaves/none.md', 'size/leaves/a.md', /not exist|no leaf/i);
  no(F, 'size/leaves/Ação.md', /name/i);
  no(F, '../out.md', /library/);
  no(F, 'none/leaves/a.md', /none/);
  no('size/originals/study/parts/001.md', 'size/originals/study/parts/002.md', /cannot/i);
  no('size/originals/study', 'size/leaves/study', /cannot/i);
  no(F, 'size/leaves/unknown/a.md', /branch/);
  assert.ok(has(library, F) && has(library, M));
});

test('refuses to open folders when a leaf has an unknown branch', (t) => {
  const { library } = smallLibrary(t);
  edit(library, F, '"write-files"', '"unknown"');
  assert.throws(() => planBranches(library, 'size'), /branch/);
});

test('a failure in the middle puts everything back', (t) => {
  const { library } = smallLibrary(t);
  const before = [get(library, F), get(library, M)];
  const plan = planBranches(library, 'size');
  plan.edits.push({ file: 'size/leaves', text: 'a folder is here, so this write fails' });
  assert.throws(() => applyMove(library, plan));
  assert.deepEqual([get(library, F), get(library, M)], before);
  assert.equal(fs.existsSync(path.join(library, 'size/leaves/write-files')), false);
  refreshMaps(library);
  assert.deepEqual(check(library, { gate: true }), []);
});
