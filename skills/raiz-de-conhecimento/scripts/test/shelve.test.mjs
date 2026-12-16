import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { shelve, shelveFailure } from '../lib/shelve.mjs';
import { readCard, describeParts, unreadParts } from '../lib/card.mjs';
import { sha256 } from '../lib/util.mjs';
import { tempDir, put, get, has, labelled } from './helpers.mjs';

function setup(t) {
  const dir = tempDir(t);
  const library = path.join(dir, 'lib');
  put(library, 'index.md', labelled({ okf_version: '0.3' }));
  put(library, 'topic/root.md', labelled({ type: 'Root', title: 'T', status: 'draft' }));
  return { dir, library };
}
const S = 'topic/originals/src';
const long = Array.from({ length: 300 }, (_, i) => `Parágrafo número ${i} com ação.\r\n\r\n`).join('');

test('the original is identical and the joined parts give the same hash', (t) => {
  const { dir, library } = setup(t);
  const file = put(dir, 'in.md', long);
  const r = shelve({ library, root: 'topic', source: 'src', file });
  const original = fs.readFileSync(path.join(library, S, '.store/original.md'));
  assert.ok(original.equals(fs.readFileSync(file)));
  const card = readCard(path.join(library, S));
  assert.ok(card.parts.length > 1);
  const joined = Buffer.concat(card.parts.map((p) => fs.readFileSync(path.join(library, S, p.file))));
  assert.equal(sha256(joined), card.original.sha256);
  assert.equal(r.parts, card.parts.length);
});

test('the card takes its data from the header of scraping-detalhado', (t) => {
  const { dir, library } = setup(t);
  const file = put(dir, 'in.md', labelled({ source_url: 'https://a.b/c', title: 'Title', fetched_at: '2026-12-15T10:00:00Z', method: 'jina', status: 'partial', missing: ['code: x'] }, '\nText\n'));
  shelve({ library, root: 'topic', source: 'src', file });
  const c = readCard(path.join(library, S));
  assert.equal(c.url, 'https://a.b/c');
  assert.equal(c.title, 'Title');
  assert.equal(c.collected_at, '2026-12-15T10:00:00Z');
  assert.equal(c.tool, 'scraping-detalhado (jina)');
  assert.equal(c.state, 'partial');
  assert.deepEqual(c.missing, ['code: x']);
});

test('given data wins over the header', (t) => {
  const { dir, library } = setup(t);
  const file = put(dir, 'in.md', labelled({ source_url: 'https://a.b/c', title: 'Old' }, 'Text\n'));
  shelve({ library, root: 'topic', source: 'src', file, title: 'New', author: 'Ana' });
  const c = readCard(path.join(library, S));
  assert.equal(c.title, 'New');
  assert.equal(c.author, 'Ana');
});

test('a download is stored unchanged, and its absence is recorded', (t) => {
  const { dir, library } = setup(t);
  const bytes = Buffer.from([0x25, 0x50, 0, 255, 13, 10]);
  const file = put(dir, 'in.md', 'Text\n');
  shelve({ library, root: 'topic', source: 'src', file, downloads: [put(dir, 'Paper Final.PDF', bytes)] });
  const c = readCard(path.join(library, S));
  assert.equal(c.downloads[0].file, '.store/Paper Final.PDF');
  assert.ok(fs.readFileSync(path.join(library, S, c.downloads[0].file)).equals(bytes));
  assert.equal(c.downloads[0].sha256, sha256(bytes));
  shelve({ library, root: 'topic', source: 'other', file });
  assert.deepEqual(readCard(path.join(library, 'topic/originals/other')).downloads, []);
});

test('keeps the invisible mark (BOM) at the start of a file', (t) => {
  const { dir, library } = setup(t);
  shelve({ library, root: 'topic', source: 'src', file: put(dir, 'a.md', '\uFEFFText\n') });
  assert.equal(get(library, `${S}/parts/001.md`), '\uFEFFText\n');
});

test('never replaces a source that is already there', (t) => {
  const { dir, library } = setup(t);
  shelve({ library, root: 'topic', source: 'src', file: put(dir, 'a.md', 'One\n') });
  assert.throws(() => shelve({ library, root: 'topic', source: 'src', file: put(dir, 'b.md', 'Two\n') }), /already/);
  assert.equal(get(library, `${S}/.store/original.md`), 'One\n');
});

test('refuses text that is not valid UTF-8, empty text, and binary text', (t) => {
  const { dir, library } = setup(t);
  const tryIt = (b) => () => shelve({ library, root: 'topic', source: 'src', file: put(dir, 'x.md', b) });
  assert.throws(tryIt(Buffer.from([0x61, 0xe7, 0x61])), /UTF-8/);
  assert.throws(tryIt(' \n'), /empty/);
  assert.throws(tryIt(Buffer.from('a\0b')), /binary/);
  assert.equal(has(library, S), false);
});

test('refuses a root without root.md and a bad name', (t) => {
  const { dir, library } = setup(t);
  const file = put(dir, 'a.md', 'One\n');
  assert.throws(() => shelve({ library, root: 'none', source: 'src', file }), /root\.md/);
  assert.throws(() => shelve({ library, root: 'topic', source: '../up', file }), /name/i);
  assert.throws(() => shelve({ library, root: 'topic', source: 'Olá', file }), /name/i);
});

test('a source that was not collected gets a card with the reason', (t) => {
  const { library } = setup(t);
  shelveFailure({ library, root: 'topic', source: 'src', url: 'https://x.y', title: 'Lost', reason: 'paywall' });
  const c = readCard(path.join(library, S));
  assert.equal(c.state, 'not-collected');
  assert.equal(c.reason, 'paywall');
  assert.deepEqual(c.parts, []);
});

test('a new version points to the old one, which must exist', (t) => {
  const { dir, library } = setup(t);
  const file = put(dir, 'a.md', 'One\n');
  assert.throws(() => shelve({ library, root: 'topic', source: 'src-v2', file, replaces: 'src' }), /src/);
  shelve({ library, root: 'topic', source: 'src', file });
  shelve({ library, root: 'topic', source: 'src-v2', file, replaces: 'src' });
  assert.equal(readCard(path.join(library, 'topic/originals/src-v2')).replaces, 'src');
});

test('a video becomes a transcript with time, speech and screen text', (t) => {
  const { dir, library } = setup(t);
  const manifest = put(dir, 'manifest.xml', `<video file="s.mp4" duration="70.0s" lang="en">
  <source url="https://v.id/1?a=1&amp;b=2" title="Video &quot;A&quot;" uploader="Jo" upload_date="20261012"/>
  <description>Line 1
Line 2 &amp; more</description>
  <scene id="1" start="0.0s" end="64.5s">
    <ocr>A | B</ocr>
    <speech>Hello &lt;you&gt;.</speech>
  </scene>
  <scene id="2" start="64.5s" end="70.0s">
    <speech>Bye.</speech>
  </scene>
</video>`);
  shelve({ library, root: 'topic', source: 'src', video: manifest });
  const text = get(library, `${S}/.store/original.md`);
  assert.match(text, /^# Video "A"/);
  assert.match(text, /Line 2 & more/);
  assert.match(text, /## \[00:00\] Scene 1\n\nSpeech: Hello <you>\.\n\nScreen: A \| B\n/);
  assert.match(text, /## \[01:04\] Scene 2\n\nSpeech: Bye\.\n/);
  const c = readCard(path.join(library, S));
  assert.equal(c.kind, 'video');
  assert.equal(c.url, 'https://v.id/1?a=1&b=2');
  assert.equal(c.published, '2026-10-12');
  assert.equal(c.downloads[0].file, '.store/manifest.xml');
});

test('refuses a video file without scenes', (t) => {
  const { dir, library } = setup(t);
  assert.throws(() => shelve({ library, root: 'topic', source: 'src', video: put(dir, 'manifest.xml', '<video></video>') }), /scene/);
});

test('describes parts and knows which ones were not read', (t) => {
  const { dir, library } = setup(t);
  shelve({ library, root: 'topic', source: 'src', file: put(dir, 'a.md', long) });
  const folder = path.join(library, S);
  const total = readCard(folder).parts.length;
  assert.equal(unreadParts(readCard(folder)).length, total);
  describeParts(folder, [{ part: 1, about: 'Start', left_out: [] }, { part: '002', about: 'More', left_out: [{ idea: 'X', reason: 'Y' }] }]);
  const c = readCard(folder);
  assert.equal(c.parts[0].about, 'Start');
  assert.deepEqual(c.parts[1].left_out, [{ idea: 'X', reason: 'Y' }]);
  assert.equal(unreadParts(c).length, total - 2);
});

test('refuses an incomplete description and saves nothing', (t) => {
  const { dir, library } = setup(t);
  shelve({ library, root: 'topic', source: 'src', file: put(dir, 'a.md', long) });
  const folder = path.join(library, S);
  const before = get(library, `${S}/source.json`);
  const ok = { part: 1, about: 'Start', left_out: [] };
  assert.throws(() => describeParts(folder, [ok, { part: 2, about: 'More' }]), /"left_out" is missing/);
  assert.throws(() => describeParts(folder, [ok, { part: 2, about: ' ', left_out: [] }]), /about/);
  assert.throws(() => describeParts(folder, [ok, { part: 999, about: 'a', left_out: [] }]), /999/);
  assert.throws(() => describeParts(folder, [ok, { part: 2, about: 'a', left_out: [{ idea: 'x' }] }]), /reason/);
  assert.equal(get(library, `${S}/source.json`), before);
});
