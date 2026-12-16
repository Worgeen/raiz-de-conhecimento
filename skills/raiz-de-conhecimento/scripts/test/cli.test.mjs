import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { verify } from '../lib/confirm.mjs';
import { markShown } from '../lib/state.mjs';
import { PART_TEXT, get, has, leaf, put, rootCard, smallLibrary, tempDir } from './helpers.mjs';

const ENTRY = fileURLToPath(new URL('../raiz.mjs', import.meta.url));

function runner(settings, env = {}) {
  return (...args) => {
    const input = typeof args.at(-1) === 'object' ? args.pop().input : undefined;
    const r = spawnSync(process.execPath, [ENTRY, ...args], { encoding: 'utf8', input, env: { ...process.env, RAIZ_SETTINGS: settings, ...env } });
    return { code: r.status, out: r.stdout, err: r.stderr, all: r.stdout + r.stderr };
  };
}

test('without settings, every command asks for the setup', (t) => {
  const run = runner(path.join(tempDir(t), 'none.json'));
  const r = run('check');
  assert.equal(r.code, 2);
  assert.match(r.err, /setup/);
  assert.doesNotMatch(r.err, /at .*\.mjs/);
});

test('the setup shows what is missing, saves the choices, and creates the library only with --create', (t) => {
  const dir = tempDir(t);
  const settings = path.join(dir, 'conf/raiz.json');
  const run = runner(settings);
  const library = path.join(dir, 'My Library');
  const status = JSON.parse(run('setup').out);
  assert.equal(status.ready, false);
  assert.deepEqual(status.missing, ['library', 'language', 'human', 'git']);

  const r = run('setup', '--library', library, '--language', 'pt-BR', '--human', 'ana', '--git', 'ask');
  assert.equal(r.code, 1, r.all);
  assert.equal(has(library, 'index.md'), false);
  assert.match(r.out, /--create/);

  assert.equal(run('setup', '--create').code, 0);
  assert.equal(get(library, '.gitattributes'), '* -text\n');
  assert.match(get(library, 'index.md'), /^---\nokf_version: "0\.3"\n/);
  assert.equal(JSON.parse(run('setup').out).ready, true);
  assert.equal(run('check').code, 0);
});

test('start shows the settings, the general index, the drafts and the inbox in one answer', (t) => {
  const { dir, library } = smallLibrary(t);
  const settings = put(dir, 'raiz.json', JSON.stringify({ library, language: 'pt-BR', human: 'ana' }));
  const run = runner(settings);
  let r = run('start');
  assert.equal(r.code, 1);
  assert.match(r.out, /setup.*git/is);
  put(dir, 'raiz.json', JSON.stringify({ library, language: 'pt-BR', human: 'ana', git: 'ask' }));
  r = run('start');
  assert.equal(r.code, 0, r.all);
  assert.ok(r.out.includes(library), r.out);
  assert.match(r.out, /pt-BR/);
  assert.match(r.out, /git: ask/);
  assert.match(r.out, /draft roots: size/i);
  assert.doesNotMatch(r.out, /okf_version/);
  assert.doesNotMatch(r.out, /inbox/i);
  run('inbox', 'add', '--by', 'user', '--words', 'user', '--why', 'x', '--from', '-', { input: 'one idea' });
  verify(library, ['size/leaves/keep-files-short.md'], 'claude-code/x');
  run('card', '--root', 'size', '--source', 'study', '--from', '-', { input: '[{"part":1,"about":"Size","left_out":[]}]' });
  assert.equal(run('verify', 'size/root.md', '--by', 'claude-code/x').code, 0);
  r = run('start');
  assert.match(r.out, /\[File size\]\(size\/index\.md\)/);
  assert.doesNotMatch(r.out, /draft roots/i);
  assert.match(r.out, /inbox: 1 idea/i);
});

test('test shows the tasks, keeps the answers and says when the test is complete', (t) => {
  const { dir, library } = smallLibrary(t, { tested: false });
  const run = runner(put(dir, 'raiz.json', JSON.stringify({ library, language: 'pt-BR', human: 'ana', git: 'no' })));
  let r = run('test', '--root', 'size');
  assert.equal(r.code, 1);
  assert.match(r.out, /2 more questions with an answer/);
  const questions = ['leaves/keep-files-short.md', 'leaves/keep-maps-short.md', null, null].map((leaf, i) => ({ question: `Q${i + 1}?`, leaf }));
  r = run('test', '--root', 'size', '--add', '-', { input: JSON.stringify(questions) });
  assert.equal(r.code, 1);
  assert.match(r.out, /Task 1/);
  assert.match(r.out, /4\. Q4\?/);
  assert.match(r.out, /--answers/);
  r = run('test', '--root', 'size', '--answers', '-', { input: JSON.stringify(questions.map((q, i) => ({ n: i + 1, reached: i ? q.leaf : null }))) });
  assert.equal(r.code, 1);
  assert.match(r.out, /1\. Q1\?.*\n.*leaves\/keep-files-short\.md.*not in the library/);
  r = run('test', '--root', 'size', '--answers', put(dir, 'a.json', '[{"n":1,"reached":"leaves/keep-files-short.md"}]'));
  assert.equal(r.code, 0, r.all);
  assert.match(r.out, /complete/);
  assert.equal(run('test').code, 2);
  assert.equal(run('test', '--root', 'size', '--add', '-', { input: 'x' }).code, 2);
});

test('the setup does not create a library in a folder with other files, and refuses bad choices', (t) => {
  const dir = tempDir(t);
  const run = runner(path.join(dir, 'raiz.json'));
  put(dir, 'videos/film.txt', 'x');
  const r = run('setup', '--library', path.join(dir, 'videos'), '--create');
  assert.equal(r.code, 2);
  assert.match(r.err, /not empty/);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'videos')), ['film.txt']);
  assert.equal(run('setup', '--library', 'relative/path').code, 2);
  assert.equal(run('setup', '--git', 'always').code, 2);
  assert.equal(run('setup', '--human', 'Ana Maria').code, 2);
});

test('the setup keeps unknown settings and other choices', (t) => {
  const dir = tempDir(t);
  const settings = put(dir, 'raiz.json', '{"language":"en","other":1}');
  runner(settings)('setup', '--human', 'ana');
  assert.deepEqual(JSON.parse(fs.readFileSync(settings, 'utf8')), { language: 'en', other: 1, human: 'ana' });
});

test('a complete root, from an empty library to the gate', (t) => {
  const dir = tempDir(t);
  const library = path.join(dir, 'lib');
  const run = runner(path.join(dir, 'raiz.json'));
  run('setup', '--library', library, '--language', 'pt-BR', '--human', 'ana', '--git', 'no', '--create');
  put(library, 'size/root.md', rootCard());
  let r = run('shelve', '--root', 'size', '--source', 'study', '--file', put(dir, 'a b.md', PART_TEXT), '--title', 'Study');
  assert.equal(r.code, 0, r.all);
  assert.match(r.out, /1 part/);
  r = run('card');
  assert.match(r.out, /size\/originals\/study\/parts\/001\.md/);
  r = run('card', '--root', 'size', '--source', 'study', '--from', '-', { input: '[{"part":1,"about":"Tamanho é limitado","left_out":[]}]' });
  assert.equal(r.code, 0, r.all);
  assert.match(get(library, 'size/originals/study/index.md'), /Tamanho é limitado/);
  r = run('card', '--root', 'size', '--source', 'study', '--from', put(dir, 'list.json', '\uFEFF[{"part":1,"about":"Saved by Windows","left_out":[]}]'));
  assert.equal(r.code, 0, r.all);
  put(library, 'size/leaves/keep-files-short.md', leaf());
  assert.equal(run('check', '--root', 'size', '--gate').code, 1);
  r = run('verify', 'size/leaves/keep-files-short.md', '--by', 'claude-code/checker');
  assert.equal(r.code, 0, r.all);
  assert.equal(run('verify', 'size/root.md', '--by', 'claude-code/checker').code, 2, 'no blind test yet');
  const questions = ['leaves/keep-files-short.md', null, null].map((l, i) => ({ question: `Q${i + 1}?`, leaf: l }));
  run('test', '--root', 'size', '--add', '-', { input: JSON.stringify(questions) });
  r = run('test', '--root', 'size', '--answers', '-', { input: JSON.stringify(questions.map((q, i) => ({ n: i + 1, reached: q.leaf }))) });
  assert.equal(r.code, 0, r.all);
  r = run('check', '--root', 'size', '--gate');
  assert.equal(r.code, 0, r.all);

  r = run('verify', 'size/root.md', '--by', 'claude-code/checker');
  assert.equal(r.code, 0, r.all);
  assert.match(get(library, 'size/root.md'), /status: "stable"/);
  assert.match(get(library, 'index.md'), /File size/);
  r = run('search', 'files', 'short');
  assert.equal(r.code, 0);
  assert.match(r.out, /size\/leaves\/keep-files-short\.md/);
});

test('a root does not become stable when the gate finds a problem', (t) => {
  const { dir, library } = smallLibrary(t);
  put(library, 'size/leaves/draft.md', leaf({ title: 'Draft' }));
  const run = runner(put(dir, 'raiz.json', JSON.stringify({ library })));
  const r = run('verify', 'size/root.md', '--by', 'claude-code/x');
  assert.equal(r.code, 2);
  assert.match(get(library, 'size/root.md'), /status: "draft"/);
});

test('check prints the file, the problem and the correction, and returns 1', (t) => {
  const { dir, library } = smallLibrary(t);
  const run = runner(put(dir, 'raiz.json', JSON.stringify({ library })));
  put(library, 'size/leaves/bad.md', 'no labels');
  const r = run('check');
  assert.equal(r.code, 1);
  assert.match(r.out, /ERROR size\/leaves\/bad\.md\n {2}The file has no labels.*\n {2}Fix: /);
  assert.match(r.out, /\d+ errors?, \d+ warnings?/);
});

test('check with many problems stays short', (t) => {
  const { dir, library } = smallLibrary(t);
  const run = runner(put(dir, 'raiz.json', JSON.stringify({ library })));
  for (let i = 0; i < 80; i++) put(library, `size/leaves/bad-${i}.md`, 'no labels');
  const r = run('check');
  assert.ok(r.out.length < 9000, String(r.out.length));
  assert.match(r.out, /more/);
});

test('move shows the plan, and changes files only with --yes', (t) => {
  const { dir, library } = smallLibrary(t);
  const run = runner(put(dir, 'raiz.json', JSON.stringify({ library })));
  let r = run('move', 'size', '--open-branches');
  assert.equal(r.code, 0, r.all);
  assert.match(r.out, /--yes/);
  assert.ok(has(library, 'size/leaves/keep-files-short.md'));
  r = run('move', 'size', '--open-branches', '--yes');
  assert.equal(r.code, 0, r.all);
  assert.ok(has(library, 'size/leaves/write-files/keep-files-short.md'));
  assert.equal(run('check', '--gate').code, 0);
  r = run('move', 'size/leaves/write-files/keep-files-short.md', 'size/leaves/write-files/short.md', '--yes');
  assert.equal(r.code, 0, r.all);
});

test('retire works from the command line', (t) => {
  const { dir, library } = smallLibrary(t);
  const run = runner(put(dir, 'raiz.json', JSON.stringify({ library })));
  put(library, 'size/leaves/new.md', leaf({ title: 'New' }));
  run('verify', 'size/leaves/new.md', '--by', 'claude-code/x');
  const r = run('retire', 'size/leaves/keep-files-short.md', '--replacement', 'size/leaves/new.md');
  assert.equal(r.code, 0, r.all);
  assert.doesNotMatch(get(library, 'size/index.md'), /Keep files short/);
});

test('a failed source is recorded, and a partial one keeps what is missing', (t) => {
  const { dir, library } = smallLibrary(t);
  const run = runner(put(dir, 'raiz.json', JSON.stringify({ library })));
  let r = run('shelve', '--root', 'size', '--source', 'lost', '--title', 'Lost', '--url', 'https://x.y', '--not-collected', 'paywall');
  assert.equal(r.code, 0, r.all);
  assert.match(get(library, 'size/originals/index.md'), /Not collected: paywall/);
  r = run('shelve', '--root', 'size', '--source', 'half', '--file', put(dir, 'h.md', 'Half\n'), '--state', 'partial', '--missing', 'table 2', '--missing', 'figure 1');
  assert.equal(r.code, 0, r.all);
  assert.match(get(library, 'size/originals/index.md'), /Missing: table 2; figure 1\./);
});

test('--library uses another library for one command', (t) => {
  const { dir, library } = smallLibrary(t);
  const run = runner(path.join(dir, 'none.json'));
  assert.equal(run('check', '--library', library, '--gate').code, 0);
  assert.equal(has(dir, 'none.json'), false);
});

test('wrong use gives a short explanation', (t) => {
  const { dir, library } = smallLibrary(t);
  const run = runner(put(dir, 'raiz.json', JSON.stringify({ library })));
  for (const args of [['dance'], ['check', '--colour'], ['shelve', '--root', 'size'], ['verify'], ['card', '--root', 'size', '--source', 'study', '--from', '-', { input: '{bad' }], ['search']]) {
    const r = run(...args);
    assert.equal(r.code, 2, String(args));
    assert.ok(r.err.trim() && !/\n\s+at /.test(r.err), r.err);
  }
  assert.equal(run('help').code, 0);
  assert.match(run().out, /shelve[\s\S]*move/);
});

test('the inbox from the command line: add, show, and sort only after the window', (t) => {
  const { dir, library } = smallLibrary(t);
  const env = { RAIZ_STATE: path.join(dir, 'state') };
  const run = runner(path.join(dir, 'none.json'), env);
  const lib = ['--library', library];
  assert.match(run('inbox', ...lib).out, /empty/);
  const long = `Botão azul. ${'palavra '.repeat(60)}FIM`;
  let r = run('inbox', 'add', '--by', 'user', '--words', 'ai', '--why', 'App de entregas', '--from', '-', ...lib, { input: long });
  assert.equal(r.code, 0, r.all);
  const id = /\d{4}-\d\d-\d\d_[\d-]+/.exec(r.out)[0];
  assert.match(run('inbox', 'add', '--by', 'user', '--words', 'ai', '--why', 'x', '--from', '-', ...lib, { input: long }).out, /already/i);

  r = run('inbox', ...lib);
  assert.match(r.out, /1 idea/);
  assert.match(r.out, /saved by: user, words of: ai/i);
  assert.match(r.out, /App de entregas/);
  assert.doesNotMatch(r.out, /FIM/);
  assert.match(run('inbox', id, ...lib).out, /FIM/);
  assert.equal(run('inbox', '2020-01-01_00-00-00', ...lib).code, 2);

  const plan = put(dir, 'plan.json', JSON.stringify([{ ideas: [id], root: 'size', source: 'ideas' }]));
  r = run('inbox', 'sort', '--plan', plan, ...lib);
  assert.equal(r.code, 2);
  assert.match(r.err, /window/);
  assert.match(run('inbox', ...lib).out, /1 idea/);

  process.env.RAIZ_STATE = env.RAIZ_STATE;
  t.after(() => delete process.env.RAIZ_STATE);
  markShown(library, plan);
  r = run('inbox', 'sort', '--plan', plan, ...lib);
  assert.equal(r.code, 0, r.all);
  assert.match(r.out, /size\/originals\/ideas/);
  assert.match(r.out, /read the parts/);
  assert.match(run('inbox', ...lib).out, /empty/);
  assert.match(get(library, 'size/originals/index.md'), /ideas/);
  assert.equal(run('check', ...lib).code, 0);
});

test('one window is good for one plan only', (t) => {
  const { dir, library } = smallLibrary(t);
  process.env.RAIZ_STATE = path.join(dir, 'state');
  t.after(() => delete process.env.RAIZ_STATE);
  const run = runner(path.join(dir, 'none.json'));
  const add = (x) => /\d{4}-[\d_-]+/.exec(run('inbox', 'add', '--by', 'user', '--words', 'user', '--why', 'x', '--from', '-', '--library', library, { input: x }).out)[0];
  const [a, b] = [add('idea a'), add('idea b')];
  const plan = put(dir, 'plan.json', JSON.stringify([{ ideas: [a], trash: 'x' }]));
  markShown(library, plan);
  put(dir, 'plan.json', JSON.stringify([{ ideas: [a, b], trash: 'x' }]));
  assert.equal(run('inbox', 'sort', '--plan', plan, '--library', library).code, 2);
  put(dir, 'plan.json', JSON.stringify([{ ideas: [a], trash: 'x' }]));
  const idea = get(library, `.inbox/${a}.md`);
  assert.equal(run('inbox', 'sort', '--plan', plan, '--library', library).code, 0);
  put(library, `.inbox/${a}.md`, idea);
  const again = run('inbox', 'sort', '--plan', plan, '--library', library);
  assert.equal(again.code, 2);
  assert.match(again.err, /window/);
});
