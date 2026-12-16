import test from 'node:test';
import assert from 'node:assert/strict';
import { cut } from '../lib/cut.mjs';

const para = (word, n) => `${Array(n).fill(word).join(' ')}\n\n`;
const join = (r) => r.parts.join('');

test('a short text stays in one part', () => {
  assert.deepEqual(cut('# A\n\nText.\n', 100).parts, ['# A\n\nText.\n']);
});

test('joined parts are identical: accents, Windows endings, no final newline', () => {
  const t = `\uFEFF# Título\r\n\r\n${'Ação é útil 🌱.\r\n\r\n'.repeat(80)}fim`;
  const r = cut(t, 50);
  assert.ok(r.parts.length > 3);
  assert.equal(join(r), t);
});

test('no part passes the target when the paragraphs are small', () => {
  const r = cut(para('word', 20).repeat(40), 100);
  assert.ok(r.parts.every((p) => p.length / 4 <= 100));
  assert.deepEqual(r.oversize, []);
});

test('a heading stays with the paragraph after it', () => {
  const r = cut(`${para('aaaa', 70)}## Next\n\n${para('bbbb', 40)}`, 100);
  assert.equal(r.parts.length, 2);
  assert.ok(r.parts[1].startsWith('## Next'));
});

test('a code block with empty lines and # lines is not cut below two parts', () => {
  const code = '```py\n' + '# note\n\nx = 1\n\n'.repeat(60) + '```\n\n';
  const r = cut(`${para('aaaa', 30)}${code}${para('bbbb', 30)}`, 150);
  assert.equal(r.parts.filter((p) => p.includes('```py') && p.includes('```\n')).length, 1);
  assert.equal(r.parts.filter((p) => p.includes('# note')).length, 1);
  assert.deepEqual(r.oversize, [r.parts.findIndex((p) => p.includes('```py'))]);
});

test('a longer fence is not closed by a shorter one', () => {
  const code = '````md\n```js\na\n```\n\n' + 'line\n\n'.repeat(100) + '````\n\n';
  const r = cut(code + para('b', 100), 100);
  assert.equal(r.parts.filter((p) => p.includes('line')).length, 1);
});

test('a fence that never closes does not keep the rest in one part', () => {
  const r = cut('```\n' + para('word', 20).repeat(40), 100);
  assert.ok(r.parts.length > 5);
});

test('a table is never cut', () => {
  const table = '| a | b |\n|---|---|\n' + '| value | value |\n'.repeat(80) + '\n';
  const r = cut(para('x', 50) + table + para('y', 50), 100);
  assert.equal(r.parts.filter((p) => p.includes('| value |')).length, 1);
});

test('an HTML table or pre block with empty lines is never cut', () => {
  const html = '<table>\n' + '<tr><td>v</td></tr>\n\n'.repeat(50) + '</table>\n\n';
  const r = cut(para('x', 50) + html + para('y', 50), 100);
  assert.equal(r.parts.filter((p) => p.includes('<tr>')).length, 1);
});

test('an indented code block with empty lines is not cut when it fits', () => {
  const code = '    a = 1\n\n    b = 2\n\n';
  // The first line of the code still fits in part 1, but the complete code does not.
  const r = cut(para('aaaa', 77) + code + para('bbbb', 60), 100);
  assert.equal(r.parts.length, 2);
  assert.ok(r.parts[1].startsWith(code));
});

test('a heading directly after a text, without an empty line, can start a new part', () => {
  const r = cut(`${'aaaa '.repeat(70)}\n## Next\n${'bbbb '.repeat(40)}\n`, 100);
  assert.equal(r.parts.length, 2);
  assert.ok(r.parts[1].startsWith('## Next'));
});

test('an indented paragraph of a list item stays with the item', (t) => {
  const item = '- item one\n\n    more about item one\n\n';
  const r = cut(para('aaaa', 77) + item + para('bbbb', 60), 100);
  assert.ok(r.parts[1].startsWith(item));
});

test('a long text where all lines are indented is still cut', () => {
  const r = cut(`        ${para('word', 20)}`.repeat(40), 100);
  assert.ok(r.parts.length > 5);
  assert.deepEqual(r.oversize, []);
});

test('the labels at the top of a source stay together', () => {
  const r = cut(`---\n# comment\na: 1\n---\n\n${para('x', 300)}`, 50);
  assert.ok(r.parts[0].startsWith('---\n# comment\na: 1\n---\n'));
});

test('a page that came as one very large code block is cut at empty lines, and nothing is lost', () => {
  for (const [open, close] of [['```', '```'], ['<pre>', '</pre>']]) {
    const text = `Intro\n\n${open}\n${Array.from({ length: 60 }, (_, i) => `${i}. ${'word '.repeat(30)}\n`).join('\n')}${close}\n\nEnd\n`;
    const r = cut(text, 400);
    assert.equal(r.parts.join(''), text);
    assert.deepEqual(r.oversize, []);
    assert.ok(r.parts.length > 4);
  }
});

test('a code block that is only a little too large stays complete', () => {
  const block = `\`\`\`\n${Array.from({ length: 6 }, () => `${'x'.repeat(390)}\n`).join('\n')}\`\`\`\n`;
  const r = cut(`A\n\n${block}\nB\n`, 400);
  assert.ok(r.parts.some((p) => p.includes(block)));
});
