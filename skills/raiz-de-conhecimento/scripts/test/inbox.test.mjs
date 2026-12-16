import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { addIdea, listIdeas, readPlan, sortIdeas, trashState } from '../lib/inbox.mjs';
import { check } from '../lib/check.mjs';
import { search } from '../lib/search.mjs';
import { refreshMaps } from '../lib/maps.mjs';
import { get, has, put, smallLibrary } from './helpers.mjs';

const AT = new Date(2026, 11, 16, 14, 32, 8);
const later = (seconds) => new Date(AT.getTime() + seconds * 1000);

function box(t) {
  const { dir, library } = smallLibrary(t);
  let n = 0;
  const add = (text, over = {}) =>
    addIdea(library, { by: 'user', words: 'user', why: 'Delivery app, screen without internet', file: put(dir, `idea-${n}.md`, text), now: later(n++), ...over });
  const plan = (steps) => put(dir, 'plan.json', JSON.stringify(steps));
  return { dir, library, add, plan, sort: (steps) => sortIdeas(library, readPlan(library, plan(steps))) };
}

test('an idea gets a file with date and time, who added it, why, and the exact text', (t) => {
  const { library, add } = box(t);
  const text = '  Salvar no celular\tantes de enviar…\r\n\r\n```\n---\n```\nfim sem linha nova';
  assert.equal(add(text, { by: 'ai' }).id, '2026-12-16_14-32-08');
  const file = get(library, '.inbox/2026-12-16_14-32-08.md');
  assert.ok(file.endsWith(`---\n${text}`));
  const [idea] = listIdeas(library);
  assert.equal(idea.text, text);
  assert.equal(idea.added_by, 'ai');
  assert.equal(idea.words_of, 'user');
  assert.equal(idea.why, 'Delivery app, screen without internet');
  assert.match(idea.saved_at, /^2026-12-16T14:32:08[+-]\d\d:\d\d$/);
});

test('two ideas in the same second get two files', (t) => {
  const { library, add } = box(t);
  add('first idea', { now: AT });
  assert.equal(add('second idea', { now: AT }).id, '2026-12-16_14-32-08-2');
  assert.deepEqual(listIdeas(library).map((i) => i.text), ['first idea', 'second idea']);
});

test('the same text is not saved two times, also with other line endings', (t) => {
  const { library, add } = box(t);
  const first = add('line 1\nline 2');
  const again = add('line 1\r\nline 2\r\n');
  assert.deepEqual([again.id, again.repeated], [first.id, true]);
  assert.equal(listIdeas(library).length, 1);
});

test('an idea needs an author, the owner of the words, and a short reason', (t) => {
  const { library, add } = box(t);
  assert.throws(() => add('x', { by: 'ana' }), /--by/);
  assert.throws(() => add('x', { words: undefined }), /--words/);
  assert.throws(() => add('x', { why: ' ' }), /--why/);
  assert.throws(() => add('x', { why: 'a\nb' }), /--why/);
  assert.throws(() => add('x', { why: 'a'.repeat(201) }), /--why/);
  assert.throws(() => add(' \n'), /empty/);
  assert.equal(listIdeas(library).length, 0);
});

test('the inbox is not visible in the search, the maps and the check', (t) => {
  const { library, add } = box(t);
  add('zebra idea');
  refreshMaps(library);
  assert.equal(search(library, 'zebra', { drafts: true }).results.length, 0);
  assert.doesNotMatch(get(library, 'index.md'), /inbox/);
  assert.equal(check(library).filter((i) => i.level === 'error').length, 0);
});

test('sorting into a root keeps the exact text in one original and then removes the ideas', (t) => {
  const { library, add, sort } = box(t);
  const texts = ['Primeira ideia\r\ncom duas linhas', '# Título da Ana\n\nsegunda  ideia'];
  const ideas = texts.map((x) => add(x).id);
  const stays = add('third idea').id;
  const [r] = sort([{ ideas, root: 'size', source: 'ideas-2026-12-16' }]);
  assert.equal(r.parts, 1);
  const part = get(library, 'size/originals/ideas-2026-12-16/parts/001.md');
  const card = JSON.parse(get(library, 'size/originals/ideas-2026-12-16/source.json'));
  for (const x of texts) assert.ok(part.includes(x), x);
  assert.match(part, /2026-12-16 14:32:08/);
  assert.match(part, /Delivery app, screen without internet/);
  assert.equal(card.kind, 'note');
  assert.equal(card.parts[0].about, null);
  assert.deepEqual(listIdeas(library).map((i) => i.id), [stays]);
});

test('an idea stays when a part on the disk does not contain its text', (t) => {
  const { library, add, sort } = box(t);
  const id = add('one idea').id;
  const saved = get(library, `.inbox/${id}.md`);
  const steps = [{ ideas: [id], root: 'size', source: 'ideas' }];
  sort(steps);
  put(library, `.inbox/${id}.md`, saved);
  put(library, 'size/originals/ideas/parts/001.md', 'changed');
  assert.throws(() => sort(steps), /already on the shelf/);
  assert.equal(listIdeas(library)[0].text, 'one idea');
});

test('the same plan can run again after an interruption', (t) => {
  const { library, add, sort } = box(t);
  const id = add('one idea').id;
  const saved = get(library, `.inbox/${id}.md`);
  const steps = [{ ideas: [id], root: 'size', source: 'ideas' }];
  sort(steps);
  put(library, `.inbox/${id}.md`, saved);
  sort(steps);
  assert.equal(listIdeas(library).length, 0);
  put(library, `.inbox/${id}.md`, saved.replace('one idea', 'other idea'));
  assert.throws(() => sort(steps), /already on the shelf/);
  assert.equal(listIdeas(library).length, 1);
});

test('an idea of a project leaves the inbox only if the project file has the exact text', (t) => {
  const { dir, library, add, sort } = box(t);
  const id = add('O botão é azul.\nSempre.').id;
  const project = put(dir, 'app/notes.md', '# Notes\r\nO botão é verde.\r\n');
  const steps = [{ ideas: [id], project }];
  assert.throws(() => sort(steps), /exact text/);
  assert.equal(listIdeas(library).length, 1);
  fs.appendFileSync(project, 'O botão é azul.\r\nSempre.\r\n');
  sort(steps);
  assert.equal(listIdeas(library).length, 0);
  assert.throws(() => sort([{ ideas: [add('x y').id], project: 'notes.md' }]), /full path/);
  assert.throws(() => sort([{ ideas: [listIdeas(library)[0].id], project: path.join(library, 'index.md') }]), /library/);
});

test('trash moves the idea and keeps the file', (t) => {
  const { library, add, sort } = box(t);
  const id = add('repeated idea').id;
  const before = get(library, `.inbox/${id}.md`);
  assert.throws(() => sort([{ ideas: [id], trash: '' }]), /reason/);
  sort([{ ideas: [id], trash: 'Repeats another idea' }]);
  assert.equal(listIdeas(library).length, 0);
  assert.equal(get(library, `.inbox/trash/${id}.md`), before);
});

test('the trash is full at the limit of files or of size', (t) => {
  const { library } = box(t);
  assert.deepEqual(trashState(library), { files: 0, megabytes: 0, full: false });
  for (let i = 0; i < 3; i++) put(library, `.inbox/trash/${i}.md`, 'a'.repeat(1024 * 1024));
  assert.deepEqual(trashState(library, { files: 4, megabytes: 4 }), { files: 3, megabytes: 3, full: false });
  assert.equal(trashState(library, { files: 3, megabytes: 4 }).full, true);
  assert.equal(trashState(library, { files: 4, megabytes: 3 }).full, true);
  assert.equal(trashState(library).full, false);
});

test('a wrong plan changes nothing', (t) => {
  const { dir, library, add, sort } = box(t);
  const [a, b] = [add('idea a').id, add('idea b').id];
  const good = { ideas: [a], root: 'size', source: 'ideas' };
  const empty = put(dir, 'app/notes.md', 'nothing');
  for (const [steps, message] of [
    [[good, { ideas: ['2020-01-01_00-00-00'], trash: 'x' }], /no idea/],
    [[good, { ideas: [a], trash: 'x' }], /two times/],
    [[good, { ideas: [b], root: 'none', source: 'ideas' }], /root/],
    [[good, { ideas: [b], root: 'size', source: 'ideas' }], /same source/],
    [[good, { ideas: [b], root: 'size' }], /source/],
    [[good, { ideas: [b], root: 'size', source: 'other', trash: 'x' }], /one place/],
    [[good, { ideas: [b] }], /one place/],
    [[good, { ideas: [b], project: empty }], /exact text/],
    [[good, { ideas: [] , trash: 'x' }], /ideas/],
    [[good, { ideas: ['../index'], trash: 'x' }], /no idea/],
    [[], /empty/],
    [{}, /list/],
  ]) {
    assert.throws(() => sort(steps), message, JSON.stringify(steps));
    assert.equal(listIdeas(library).length, 2);
    assert.equal(has(library, 'size/originals/ideas'), false);
  }
});

test('a damaged idea is shown and never removed', (t) => {
  const { library, add, sort } = box(t);
  add('good idea');
  put(library, '.inbox/2026-12-16_15-00-00.md', 'no labels');
  const bad = listIdeas(library)[1];
  assert.ok(bad.problem);
  assert.throws(() => sort([{ ideas: [bad.id], trash: 'x' }]), /damaged/);
});

test('the files of the inbox are read-only', (t) => {
  const { library, add } = box(t);
  const id = add('one idea').id;
  assert.equal(fs.statSync(path.join(library, '.inbox', `${id}.md`)).mode & 0o222, 0);
});
