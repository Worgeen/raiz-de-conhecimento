import test from 'node:test';
import assert from 'node:assert/strict';
import { addQuestions, readQuestions, saveAnswers, testState, testerTasks } from '../lib/blind.mjs';
import { check } from '../lib/check.mjs';
import { retire, verify, verifyRoot } from '../lib/confirm.mjs';
import { applyMove, planBranches, planMove } from '../lib/move.mjs';
import { scan } from '../lib/library.mjs';
import { refreshMaps } from '../lib/maps.mjs';
import { edit, get, has, leaf, put, rootCard, smallLibrary } from './helpers.mjs';

const FILES = 'leaves/keep-files-short.md';
const MAPS = 'leaves/keep-maps-short.md';
const FOUR = [
  { question: 'Qual o tamanho de um arquivo?', leaf: FILES },
  { question: 'Como escrevo um mapa?', leaf: MAPS },
  { question: 'Qual banco de dados usar?', leaf: null },
  { question: 'Quanto custa um domínio?', leaf: null },
];
const RIGHT = [{ n: 1, reached: FILES }, { n: 2, reached: MAPS }, { n: 3, reached: null }, { n: 4, reached: null }];
const state = (library, id = 'size') => {
  const lib = scan(library);
  return testState(lib, lib.roots.find((r) => r.id === id));
};
const tested = (t) => {
  const x = smallLibrary(t, { tested: false });
  addQuestions(x.library, 'size', FOUR);
  saveAnswers(x.library, 'size', RIGHT);
  return x;
};
const testIssues = (library, o) => check(library, o).filter((i) => i.code === 'test');

test('a root without questions is not tested', (t) => {
  const { library } = smallLibrary(t, { tested: false });
  const s = state(library);
  assert.equal(s.due.length, 0);
  assert.match(s.missing.join('\n'), /2 more questions with an answer/);
  assert.match(s.missing.join('\n'), /2 more questions without an answer/);
});

test('the number of questions follows the number of leaves, up to the limit', (t) => {
  const { library } = smallLibrary(t, { tested: false });
  const many = Array.from({ length: 13 }, (_, i) => `size/leaves/idea-${i}.md`);
  for (const [i, f] of many.entries()) put(library, f, leaf({ title: `Idea ${i}` }));
  verify(library, many, 'claude-code/x');
  assert.match(state(library).missing.join('\n'), /10 more questions with an answer/);
});

test('new questions are due, and correct answers make them pass', (t) => {
  const { library } = smallLibrary(t, { tested: false });
  addQuestions(library, 'size', FOUR);
  assert.deepEqual(state(library).due.map((q) => q.n), [1, 2, 3, 4]);
  const r = saveAnswers(library, 'size', RIGHT);
  assert.equal(r.failed.length, 0);
  assert.deepEqual(state(library), { questions: 4, due: [], missing: [] });
});

test('the answer can have the complete path or the path from the library', (t) => {
  const { library } = smallLibrary(t, { tested: false });
  addQuestions(library, 'size', FOUR);
  const r = saveAnswers(library, 'size', [{ n: 1, reached: `${library}/size/${FILES}` }, { n: 2, reached: `size/${MAPS}` }]);
  assert.equal(r.failed.length, 0);
  assert.deepEqual(state(library).due.map((q) => q.n), [3, 4]);
});

test('a wrong answer stays due until a new tester gives the right one', (t) => {
  const { library } = smallLibrary(t, { tested: false });
  addQuestions(library, 'size', FOUR);
  const r = saveAnswers(library, 'size', [{ n: 1, reached: MAPS }, { n: 2, reached: null }, { n: 3, reached: FILES }, { n: 4, reached: null }]);
  assert.deepEqual(r.failed.map((q) => q.n), [1, 2, 3]);
  assert.match(state(library).due[0].why, /failed/);
  saveAnswers(library, 'size', RIGHT.slice(0, 3));
  assert.equal(state(library).due.length, 0);
});

test('a question is due again when the text of its leaf changes', (t) => {
  const { library } = tested(t);
  edit(library, `size/${FILES}`, 'Short files are read in full.', 'Short files are read.');
  verify(library, [`size/${FILES}`], 'claude-code/x');
  const s = state(library);
  assert.deepEqual(s.due.map((q) => q.n), [1]);
  assert.match(s.due[0].why, /changed/);
});

test('a second confirmation of the same text does not ask for a new test', (t) => {
  const { library } = tested(t);
  verify(library, [`size/${FILES}`], 'human:ana');
  assert.deepEqual(state(library), { questions: 4, due: [], missing: [] });
});

const addLeaf = (library, name, over = {}) => {
  put(library, `size/leaves/${name}.md`, leaf({ title: name, ...over }));
  verify(library, [`size/leaves/${name}.md`], 'claude-code/x');
};

test('a question follows the leaf that replaced the old one', (t) => {
  const { library } = tested(t);
  addLeaf(library, 'keep-files-medium');
  retire(library, `size/${FILES}`, 'size/leaves/keep-files-medium.md');
  const s = state(library);
  assert.equal(s.due[0].n, 1);
  assert.equal(s.due[0].leaf, 'leaves/keep-files-medium.md');
  saveAnswers(library, 'size', [{ n: 1, reached: 'leaves/keep-files-medium.md' }]);
  assert.deepEqual(state(library), { questions: 4, due: [], missing: [] });
  assert.equal(readQuestions(library, 'size')[0].leaf, 'leaves/keep-files-medium.md');
});

test('a new leaf needs a question, also in a root that has many questions', (t) => {
  const { library } = smallLibrary(t, { tested: false });
  const names = Array.from({ length: 12 }, (_, i) => `idea-${i}`);
  for (const n of names) addLeaf(library, n);
  const qs = [...FOUR, ...names.slice(0, 8).map((n) => ({ question: `About ${n}?`, leaf: `leaves/${n}.md` }))];
  addQuestions(library, 'size', qs);
  saveAnswers(library, 'size', qs.map((q, i) => ({ n: i + 1, reached: q.leaf })));
  assert.deepEqual(state(library), { questions: 12, due: [], missing: [] });
  addLeaf(library, 'put-the-date-first');
  assert.match(state(library).missing.join('\n'), /put-the-date-first\.md/);
  assert.doesNotMatch(state(library).missing.join('\n'), /idea-9/);
  addQuestions(library, 'size', [{ question: 'Onde vai a data?', leaf: 'leaves/put-the-date-first.md' }]);
  saveAnswers(library, 'size', [{ n: 13, reached: 'leaves/put-the-date-first.md' }]);
  assert.deepEqual(state(library), { questions: 13, due: [], missing: [] });
});

test('a question about a leaf that does not exist is a problem', (t) => {
  const { library } = tested(t);
  edit(library, 'size/.tests/questions.json', MAPS, 'leaves/gone.md');
  assert.match(state(library).missing.join('\n'), /"Como escrevo um mapa\?".*gone\.md/);
});

test('the same question is not added two times, and a new leaf for it needs a new test', (t) => {
  const { library } = tested(t);
  addQuestions(library, 'size', [{ question: 'qual o  tamanho de um arquivo?', leaf: FILES }]);
  assert.deepEqual(state(library), { questions: 4, due: [], missing: [] });
  addQuestions(library, 'size', [{ question: 'Quanto custa um domínio?', leaf: MAPS }]);
  assert.equal(readQuestions(library, 'size').length, 4);
  assert.deepEqual(state(library).due.map((q) => q.n), [4]);
});

test('wrong questions and wrong answers are refused, and nothing changes', (t) => {
  const { library } = smallLibrary(t, { tested: false });
  assert.throws(() => addQuestions(library, 'size', [FOUR[0], { question: 'x?', leaf: 'leaves/none.md' }]), /none\.md/);
  assert.throws(() => addQuestions(library, 'size', [{ question: '', leaf: null }]), /question/);
  assert.throws(() => addQuestions(library, 'size', [{ question: 'Without leaf?' }]), /leaf/);
  assert.throws(() => addQuestions(library, 'size', {}), /list/);
  assert.throws(() => addQuestions(library, 'nothing', FOUR), /There is no root/);
  assert.ok(!has(library, 'size/.tests/questions.json'));
  addQuestions(library, 'size', FOUR);
  const before = get(library, 'size/.tests/questions.json');
  assert.throws(() => saveAnswers(library, 'size', [RIGHT[0], { n: 9, reached: null }]), /9/);
  assert.throws(() => saveAnswers(library, 'size', [{ n: 1 }]), /reached/);
  assert.equal(get(library, 'size/.tests/questions.json'), before);
});

test('the task for the tester has the questions and not the answers', (t) => {
  const { library } = smallLibrary(t, { tested: false });
  addQuestions(library, 'size', [...FOUR, { question: 'Posso escrever muito?', leaf: FILES }]);
  const tasks = testerTasks(library, 'size', state(library).due);
  assert.equal(tasks.length, 2);
  assert.ok(tasks[0].includes(`${library.replaceAll('\\', '/')}/size/index.md`));
  assert.match(tasks[0], /1\. Qual o tamanho de um arquivo\?/);
  assert.match(tasks[1], /5\. Posso escrever muito\?/);
  assert.doesNotMatch(tasks.join('\n'), /keep-files-short/);
});

test('a root does not become stable without the blind test', (t) => {
  const { library } = smallLibrary(t, { tested: false });
  assert.throws(() => verifyRoot(library, 'size', 'claude-code/x'), /question|test/i);
  addQuestions(library, 'size', FOUR);
  assert.throws(() => verifyRoot(library, 'size', 'claude-code/x'), /4 questions/);
  saveAnswers(library, 'size', RIGHT);
  verifyRoot(library, 'size', 'claude-code/x');
  assert.match(get(library, 'size/root.md'), /status: "stable"/);
});

test('check speaks about the test in the gate and in a stable root, not in a draft', (t) => {
  const { library } = smallLibrary(t, { tested: false });
  assert.equal(testIssues(library).length, 0);
  assert.ok(testIssues(library, { root: 'size', gate: true }).every((i) => i.level === 'error'));
  put(library, 'size/root.md', rootCard({ status: 'stable' }));
  const [w] = testIssues(library);
  assert.equal(w.level, 'warning');
  assert.match(w.fix, /test --root size/);
});

test('a file of questions that is not valid is an issue, not a crash', (t) => {
  const { library } = tested(t);
  put(library, 'size/.tests/questions.json', '[{"question":');
  assert.match(testIssues(library, { gate: true }).map((i) => i.message).join('\n'), /not valid/);
  assert.throws(() => addQuestions(library, 'size', FOUR), /not valid/);
});

test('move and rename keep the questions and their results', (t) => {
  const { library } = tested(t);
  applyMove(library, planMove(library, `size/${FILES}`, 'size/leaves/short-files.md'));
  assert.deepEqual(state(library), { questions: 4, due: [], missing: [] });
  applyMove(library, planBranches(library, 'size'));
  refreshMaps(library);
  assert.equal(readQuestions(library, 'size')[0].leaf, 'leaves/write-files/short-files.md');
  assert.deepEqual(state(library), { questions: 4, due: [], missing: [] });
  applyMove(library, planMove(library, 'size', 'file-size'));
  assert.deepEqual(state(library, 'file-size'), { questions: 4, due: [], missing: [] });
});

test('a leaf that goes to another root takes its questions with it', (t) => {
  const { library } = tested(t);
  put(library, 'other/root.md', rootCard({ title: 'Other' }));
  applyMove(library, planMove(library, `size/${MAPS}`, 'other/leaves/keep-maps-short.md'));
  assert.deepEqual(readQuestions(library, 'size').map((q) => q.question), [FOUR[0], FOUR[2], FOUR[3]].map((q) => q.question));
  const [q] = readQuestions(library, 'other');
  assert.equal(q.leaf, MAPS);
  assert.deepEqual(state(library, 'other').due.map((x) => x.n), [1]);
});

test('a move that fails puts the questions back', (t) => {
  const { library } = tested(t);
  const before = get(library, 'size/.tests/questions.json');
  const plan = planMove(library, `size/${FILES}`, 'size/leaves/short-files.md');
  assert.throws(() => applyMove(library, { ...plan, edits: [...plan.edits, { file: 'size/leaves', text: 'x' }] }));
  assert.equal(get(library, 'size/.tests/questions.json'), before);
  assert.ok(has(library, `size/${FILES}`));
});
