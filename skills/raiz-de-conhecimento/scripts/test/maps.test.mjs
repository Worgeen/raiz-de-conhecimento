import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { refreshMaps } from '../lib/maps.mjs';
import { describeParts } from '../lib/card.mjs';
import { shelveFailure } from '../lib/shelve.mjs';
import { smallLibrary, get, put, has, edit, leaf, rootCard } from './helpers.mjs';

test('the map of a root groups the leaves by branch, in the order of the card', (t) => {
  const { library } = smallLibrary(t);
  assert.equal(get(library, 'size/index.md'), `# Write files
* [Keep files short](leaves/keep-files-short.md) - Short files are read in full. Use when: You write a file for an AI.

# Write maps
* [Keep maps short](leaves/keep-maps-short.md) - A map points to files. Use when: You write a map.

# Sources
* [Sources of this root](originals/index.md) - 1 source.
`);
});

test('the general index keeps its labels and shows only stable roots', (t) => {
  const { library } = smallLibrary(t);
  assert.match(get(library, 'index.md'), /^---\nokf_version: "0.3"\ntitle: "Library"\n/);
  assert.doesNotMatch(get(library, 'index.md'), /File size/);
  edit(library, 'size/root.md', '"draft"', '"stable"');
  refreshMaps(library);
  assert.match(get(library, 'index.md'), /\n# Roots\n\* \[File size\]\(size\/index\.md\) - Limits for files that an AI reads\. Use when: You decide the size of a file\.\n$/);
});

test('draft and deprecated leaves are not in the map', (t) => {
  const { library } = smallLibrary(t);
  put(library, 'size/leaves/new-idea.md', leaf({ title: 'New idea' }));
  put(library, 'size/leaves/old-idea.md', leaf({ title: 'Old idea', status: 'deprecated' }));
  refreshMaps(library);
  assert.doesNotMatch(get(library, 'size/index.md'), /New idea|Old idea/);
});

test('a pending conflict is visible in the map', (t) => {
  const { library } = smallLibrary(t);
  edit(library, 'size/leaves/keep-files-short.md', 'status: "stable"', 'status: "stable"\nx-raiz-conflict: {"state":"pending","note":"60 or 200 lines"}');
  refreshMaps(library);
  assert.match(get(library, 'size/index.md'), /\[Keep files short\]\([^)]*\) - \[PENDING\] Short/);
});

test('a leaf with an unknown branch is not lost', (t) => {
  const { library } = smallLibrary(t);
  edit(library, 'size/leaves/keep-files-short.md', '"write-files"', '"unknown"');
  refreshMaps(library);
  assert.match(get(library, 'size/index.md'), /# Other\n\* \[Keep files short\]/);
});

test('branch folders get their own map', (t) => {
  const { library } = smallLibrary(t);
  for (const [branch, name] of [['write-files', 'keep-files-short'], ['write-maps', 'keep-maps-short']]) {
    put(library, `size/leaves/${branch}/${name}.md`, get(library, `size/leaves/${name}.md`));
    fs.rmSync(path.join(library, `size/leaves/${name}.md`));
  }
  refreshMaps(library);
  assert.match(get(library, 'size/index.md'), /^# Branches\n\* \[Write files\]\(leaves\/write-files\/index\.md\) - Rules to write a file\. 1 leaf\.\n/);
  assert.match(get(library, 'size/leaves/write-maps/index.md'), /^# Write maps\n\* \[Keep maps short\]\(keep-maps-short\.md\) - /);
});

test('the list of parts shows what is in each part, its use, and the ideas left out', (t) => {
  const { library } = smallLibrary(t);
  describeParts(path.join(library, 'size/originals/study'), [{ part: 1, about: 'Size', left_out: [{ idea: 'Old test', reason: 'Not useful' }] }]);
  shelveFailure({ library, root: 'size', source: 'lost', title: 'Lost page', reason: 'paywall' });
  refreshMaps(library);
  assert.equal(get(library, 'size/originals/study/index.md'), `# Parts
* [Part 001](parts/001.md) - Size. Used by 2 leaves.

# Ideas left out
* Part 001: Old test. Reason: Not useful.
`);
  assert.equal(get(library, 'size/originals/index.md'), `# Sources
* [Lost page](lost/index.md) - Not collected: paywall.
* [Study](study/index.md) - Complete. 1 part.
`);
  assert.match(get(library, 'size/index.md'), /2 sources, 1 not collected\./);
});

test('a second run changes nothing, and a map of an empty branch folder goes away', (t) => {
  const { library } = smallLibrary(t);
  assert.deepEqual(refreshMaps(library), []);
  put(library, 'size/leaves/write-maps/index.md', '# Write maps\n');
  assert.deepEqual(refreshMaps(library), ['size/leaves/write-maps/index.md']);
  assert.equal(has(library, 'size/leaves/write-maps'), false);
});

test('brackets in a title do not break the link', (t) => {
  const { library } = smallLibrary(t);
  put(library, 'size/root.md', rootCard({ status: 'stable', title: 'Size [v2]' }));
  refreshMaps(library);
  assert.match(get(library, 'index.md'), /\[Size \\\[v2\\\]\]\(size\/index\.md\)/);
});
