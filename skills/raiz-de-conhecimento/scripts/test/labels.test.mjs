import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLabels, setLabels } from '../lib/labels.mjs';

test('reads labels and body', () => {
  const r = parseLabels('---\ntype: "Leaf"\nsources: [{"id":"a"}]\n---\n\n# Rule\n');
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.labels, { type: 'Leaf', sources: [{ id: 'a' }] });
  assert.equal(r.body, '\n# Rule\n');
});

test('reads a file with Windows line endings', () => {
  const r = parseLabels('---\r\ntype: "Leaf"\r\n---\r\nText\r\n');
  assert.deepEqual(r.labels, { type: 'Leaf' });
  assert.equal(r.body, 'Text\r\n');
});

test('reports the line of a value that is not JSON', () => {
  const r = parseLabels('---\ntype: "Leaf"\ntitle: no quotes\n---\n');
  assert.equal(r.errors.length, 1);
  assert.match(r.errors[0], /line 3/);
  assert.match(r.errors[0], /title/);
});

test('reports a repeated label', () => {
  const r = parseLabels('---\ntype: "Leaf"\ntype: "Root"\n---\n');
  assert.match(r.errors[0], /type.*two times/);
});

test('reports a file without labels', () => {
  assert.match(parseLabels('# Rule\n').errors[0], /no labels/);
});

test('reports labels that do not end', () => {
  assert.match(parseLabels('---\ntype: "Leaf"\n').errors[0], /not closed/);
});

test('changes only the given labels and keeps the other bytes', () => {
  const before = '---\ntype:   "Leaf"\nx-other: {"b": 1,  "a": 2}\nstatus: "draft"\n---\nBody\n';
  const after = setLabels(before, { status: 'stable', superseded_by: 'a.md' });
  assert.equal(after, '---\ntype:   "Leaf"\nx-other: {"b": 1,  "a": 2}\nstatus: "stable"\nsuperseded_by: "a.md"\n---\nBody\n');
});

test('removes a label when its new value is undefined', () => {
  assert.equal(setLabels('---\na: 1\nb: 2\n---\nX', { a: undefined }), '---\nb: 2\n---\nX');
});

test('keeps Windows line endings when it changes a label', () => {
  assert.equal(setLabels('---\r\na: 1\r\n---\r\nX', { a: 2, b: 3 }), '---\r\na: 2\r\nb: 3\r\n---\r\nX');
});
