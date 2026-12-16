import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { harmsInbox } from '../lib/shell.mjs';
import { addIdea } from '../lib/inbox.mjs';
import { get, put, smallLibrary } from './helpers.mjs';

const LOCK = fileURLToPath(new URL('../lock.mjs', import.meta.url));
const ENTRY = fileURLToPath(new URL('../raiz.mjs', import.meta.url));
const LIB = 'D:/Knowledge/second-brain';

const REFUSED = [
  ['D:/x', 'rm -rf "D:/Knowledge/second-brain/.inbox"'],
  ['D:/x', 'Remove-Item -Recurse -Force D:\\Knowledge\\second-brain\\.inbox\\2026-12-16_14-32-08.md'],
  ['D:/x', 'cd /d/Knowledge/second-brain && rm .inbox/*'],
  ['D:/x', 'Set-Location "D:\\Knowledge\\second-brain"; del .inbox\\a.md'],
  [LIB, 'rm -rf .inbox'],
  [LIB, 'rm -rf .inbox/trash'],
  [`${LIB}/.inbox`, 'rm -r trash'],
  [`${LIB}/.inbox/trash`, 'Remove-Item *'],
  [`${LIB}/.inbox`, 'echo x > a.md'],
  [LIB, 'Remove-Item .inbox\\trash\\* -Force'],
  ['D:/x', 'rm "D:/Knowledge/second-brain/.inbox/trash/2026-12-16_14-32-08.md"'],
  ['D:/x', 'cd D:/Knowledge/second-brain/.inbox && rm -r trash'],
  ['D:/x', 'cd D:/Knowledge/second-brain/.inbox/trash && rm *.md'],
  ['D:/x', 'find D:/Knowledge/second-brain/.inbox/trash -delete'],
  [LIB, 'rm -rf ./.INBOX/'],
  [LIB, 'rm -rf .i*'],
  [LIB, 'Remove-Item * -Recurse'],
  [LIB, 'echo x > .inbox/a.md'],
  [LIB, 'sed -i s/a/b/ .inbox/a.md'],
  [LIB, 'mv .inbox/a.md size/a.md'],
  [LIB, 'git clean -fdx'],
  [LIB, 'git stash -u'],
  ['D:/x', 'git -C D:/Knowledge/second-brain clean -fdx'],
  ['D:/x', 'rm -rf /d/Knowledge/second-brain/'],
  ['D:/x', 'rm -rf D:/Knowledge'],
  ['D:/x', 'Remove-Item "D:\\Knowledge\\*" -Recurse'],
  ['D:/Knowledge', 'rm -r second-brain'],
  ['D:/Knowledge', 'mv second-brain old'],
  ['D:/Knowledge/videos', 'rm -rf ../second-brain'],
  ['D:/x', 'Move-Item -Destination D:\\old -Path D:\\Knowledge\\second-brain'],
  ['D:/x', 'mv "D:/Knowledge/second-brain" "D:/old place"'],
  ['D:/x', 'cmd /c rmdir /s /q D:\\Knowledge\\second-brain'],
  ['D:/x', `python -c "import shutil; shutil.rmtree('D:/Knowledge/second-brain')"`],
  ['D:/x', `node -e "require('fs').rmSync('D:/Knowledge/second-brain/.inbox',{recursive:true})"`],
  ['D:/x', 'find D:/Knowledge/second-brain -name "*.md" -delete'],
  ['D:/x', 'cd "$LIB" && rm -rf .inbox'],
  ['D:/x', 'rm -rf "$LIB/.inbox"'],
  ['D:/x', 'node raiz.mjs inbox && rm -rf D:/Knowledge/second-brain/.inbox'],
];
const ALLOWED = [
  [LIB, 'rm size/leaves/a.md'],
  [LIB, 'ls -la'],
  [LIB, 'git add -A && git commit -m "move"'],
  ['D:/x', 'rm D:/Knowledge/second-brain/size/leaves/a.md'],
  ['D:/x', 'cat D:/Knowledge/second-brain/index.md'],
  ['D:/x', 'cp -r D:/Knowledge/second-brain D:/backup && rm D:/x/old.md'],
  ['D:/x', 'mv D:/x/a.md D:/Knowledge/second-brain'],
  ['D:/x', 'mv "D:/x/a b.md" "D:/Knowledge/second-brain"'],
  ['D:/x', 'Move-Item -Path D:\\x\\a.md -Destination "D:\\Knowledge\\second-brain"'],
  ['D:/x', 'node "D:/p/raiz.mjs" move size new-size --yes --library D:/Knowledge/second-brain'],
  ['D:/x', 'node "D:/p/raiz.mjs" --library D:/Knowledge/second-brain move size new-size --yes'],
  ['D:/x', 'node raiz.mjs inbox add --by user --words user --why "Remove a tela" --from D:/t/idea.md'],
  ['D:/x', 'rm -rf .inbox'],
  [`${LIB}/.inbox`, 'node D:/p/raiz.mjs inbox'],
  ['D:/x', 'rm -rf D:/Knowledge/videos/old'],
  ['D:/Dev/apps', 'grep -rn ".inbox" . ; rm -rf ./tmp'],
  ['D:/Dev', 'rm -rf node_modules dist'],
  ['D:/Dev', 'git clean -fdx'],
  ['D:/Dev', ''],
];

test('a shell command cannot change the inbox or delete the library', () => {
  for (const [cwd, command] of REFUSED) assert.equal(harmsInbox(command, cwd, LIB), true, `must be refused: ${command} (in ${cwd})`);
});

test('normal work is not refused', () => {
  for (const [cwd, command] of ALLOWED) assert.equal(harmsInbox(command, cwd, LIB), false, `must be allowed: ${command} (in ${cwd})`);
});

test('a library with spaces and a library in the home folder are protected', () => {
  assert.equal(harmsInbox('rm -rf "C:/My Files/My Library/.inbox"', 'D:/x', 'C:/My Files/My Library'), true);
  assert.equal(harmsInbox('rm -rf ~/library', 'D:/x', 'C:/Users/ana/library', 'C:/Users/ana'), true);
  assert.equal(harmsInbox('Remove-Item -Recurse $env:USERPROFILE\\library', 'D:/x', 'C:/Users/ana/library', 'C:/Users/ana'), true);
});

/** Runs the real lock program, as Claude Code does. */
function world(t, { language = 'pt-BR' } = {}) {
  const { dir, library } = smallLibrary(t);
  const settings = put(dir, 'raiz.json', JSON.stringify({ library, language, human: 'Ana', git: 'no' }));
  const env = { ...process.env, RAIZ_SETTINGS: settings, RAIZ_STATE: path.join(dir, 'state') };
  const lock = (event) => {
    const input = typeof event === 'string' ? event : JSON.stringify({ session_id: 's1', cwd: dir, hook_event_name: 'PreToolUse', ...event });
    const r = spawnSync(process.execPath, [LOCK], { encoding: 'utf8', input, env });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput : null;
  };
  const raiz = (...args) => spawnSync(process.execPath, [ENTRY, ...args], { encoding: 'utf8', env });
  let n = 0;
  const add = (text, over = {}) =>
    addIdea(library, { by: 'user', words: 'user', why: 'App de entregas', file: put(dir, `i${n}.md`, text), now: new Date(2026, 11, 16, 14, 32, n++), ...over }).id;
  return { dir, library, settings, lock, raiz, add };
}

const skill = (over = {}) => ({ tool_name: 'Skill', tool_input: { skill: 'raiz-de-conhecimento:raiz-de-conhecimento', args: 'guarda isso: botão azul' }, ...over });
const typed = (over = {}) => ({ hook_event_name: 'UserPromptExpansion', command_name: 'raiz-de-conhecimento', ...over });
const bash = (command, over = {}) => ({ tool_name: 'Bash', tool_input: { command }, ...over });

test('the AI opens the skill: one window for each conversation', (t) => {
  const { lock } = world(t);
  const first = lock(skill());
  assert.equal(first.permissionDecision, 'ask');
  assert.match(first.permissionDecisionReason, /Raiz de Conhecimento/);
  assert.match(first.permissionDecisionReason, /guarda isso: botão azul/);
  assert.equal(lock(skill()).permissionDecision, 'ask', 'a window without a yes does not count');
  lock(skill({ hook_event_name: 'PostToolUse' }));
  assert.equal(lock(skill()), null);
  assert.equal(lock(skill({ session_id: 's2' })).permissionDecision, 'ask');
  assert.equal(lock({ tool_name: 'Skill', tool_input: { skill: 'other' } }), null);
});

test('a command that the user typed has no window', (t) => {
  const { lock } = world(t);
  assert.equal(lock(typed({ command_name: 'other' })), null);
  assert.equal(lock(skill()).permissionDecision, 'ask');
  assert.equal(lock(typed()), null);
  assert.equal(lock(skill()), null);
});

test('after the skill opens, the AI knows how many ideas wait, one time', (t) => {
  const { lock, add } = world(t);
  add('one');
  add('two');
  const r = lock(typed());
  assert.equal(r.hookEventName, 'UserPromptExpansion');
  assert.match(r.additionalContext, /2 ideas/);
  assert.equal(lock(typed()), null);
  assert.match(lock(skill({ hook_event_name: 'PostToolUse', session_id: 's2' })).additionalContext, /2 ideas/);
});

test('a full trash gives one warning in each conversation, also when the inbox is empty', (t) => {
  const { library, lock, raiz } = world(t);
  for (let i = 0; i < 999; i++) put(library, `.inbox/trash/${i}.md`, 'x');
  assert.equal(lock(typed()), null);
  assert.doesNotMatch(raiz('inbox').stdout, /trash/i);
  put(library, '.inbox/trash/999.md', 'x');
  const r = lock(typed({ session_id: 's2' }));
  assert.match(r.additionalContext, /trash.*1000 files/i);
  assert.match(r.additionalContext, /only the user/i);
  assert.equal(lock(typed({ session_id: 's2' })), null);
  assert.match(raiz('inbox').stdout, /trash.*1000 files/i);
});

test('the sorting window shows each idea, who added it, why and the place', (t) => {
  const { dir, library, lock, raiz, add } = world(t);
  const ideas = [add('Salvar no celular\nantes de enviar'), add('O botão é azul', { by: 'user', words: 'ai' }), add('Salvar antes', { by: 'ai', words: 'ai' })];
  add('Fica aqui');
  const project = put(dir, 'app/notes.md', 'O botão é azul');
  const plan = put(dir, 'my plan.json', JSON.stringify([
    { ideas: [ideas[0]], root: 'size', source: 'ideas' },
    { ideas: [ideas[1]], project },
    { ideas: [ideas[2]], trash: 'Repete a primeira' },
  ]));
  const command = `node "${ENTRY}" inbox sort --plan "${plan}"`;
  const r = lock(bash(command));
  assert.equal(r.permissionDecision, 'ask');
  const lines = r.permissionDecisionReason.split('\n');
  assert.match(lines[0], /Organizar 3 ideias/);
  assert.match(r.permissionDecisionReason, /Salvar no celular antes de enviar/);
  assert.match(r.permissionDecisionReason, /Ana, 16\/12 14:32\. App de entregas/);
  assert.match(r.permissionDecisionReason, /Ana, texto da IA, 16\/12/);
  assert.match(r.permissionDecisionReason, /IA, 16\/12/);
  assert.match(r.permissionDecisionReason, /Raiz size/);
  assert.match(r.permissionDecisionReason, /notes\.md/);
  assert.match(r.permissionDecisionReason, /lixeira: Repete a primeira/i);
  assert.match(lines.at(-1), /Ficam na caixa: 1/);
  assert.equal(raiz('inbox', 'sort', '--plan', plan).status, 0);
  assert.match(get(library, 'size/originals/ideas/parts/001.md'), /antes de enviar/);
});

test('the window is in English for other languages', (t) => {
  const { dir, lock, add } = world(t, { language: 'en' });
  const plan = put(dir, 'plan.json', JSON.stringify([{ ideas: [add('one')], trash: 'x' }]));
  assert.match(lock(bash(`node raiz.mjs inbox sort --plan ${plan.replaceAll('\\', '/')}`)).permissionDecisionReason, /^Sort 1 idea/);
  assert.match(lock(skill()).permissionDecisionReason, /^Use Raiz de Conhecimento/);
});

test('a relative plan path works, and a path with a variable is refused', (t) => {
  const { dir, lock, add } = world(t);
  put(dir, 'plan.json', JSON.stringify([{ ideas: [add('one')], trash: 'x' }]));
  assert.equal(lock(bash('node raiz.mjs inbox sort --plan plan.json')).permissionDecision, 'ask');
  assert.equal(lock(bash('node raiz.mjs inbox sort --plan=plan.json', { tool_name: 'PowerShell' })).permissionDecision, 'ask');
  const r = lock(bash('node raiz.mjs inbox sort --plan "$P"'));
  assert.equal(r.permissionDecision, 'deny');
  assert.match(r.permissionDecisionReason, /full path/);
});

test('a wrong plan gets no window, and the command shows the error', (t) => {
  const { dir, lock, raiz } = world(t);
  const plan = put(dir, 'plan.json', '[]');
  assert.equal(lock(bash(`node raiz.mjs inbox sort --plan "${plan}"`)), null);
  assert.match(raiz('inbox', 'sort', '--plan', plan).stderr, /empty/);
});

test('file tools and shells cannot write in the inbox', (t) => {
  const { library, lock } = world(t);
  const file = path.join(library, '.inbox', 'a.md');
  for (const [tool_name, tool_input] of [
    ['Write', { file_path: file }],
    ['Write', { file_path: path.join(library, '.inbox', 'trash', 'a.md') }],
    ['Edit', { file_path: file.toUpperCase() }],
    ['NotebookEdit', { notebook_path: file }],
    ['Bash', { command: `rm "${file}"` }],
    ['PowerShell', { command: `Remove-Item '${file}'` }],
    ['Monitor', { command: `rm '${file}'` }],
  ]) {
    const r = lock({ tool_name, tool_input });
    assert.equal(r?.permissionDecision, 'deny', tool_name);
    assert.match(r.permissionDecisionReason, /inbox add/);
  }
  assert.equal(lock({ tool_name: 'Write', tool_input: { file_path: path.join(library, 'size/leaves/a.md') } }), null);
  assert.equal(lock(bash('ls')), null);
});

test('a problem in the lock does not open the door and does not stop other work', (t) => {
  const { settings, lock } = world(t);
  fs.writeFileSync(settings, '{ broken');
  assert.equal(lock(skill()).permissionDecision, 'ask');
  assert.equal(lock(bash('rm -rf D:/lib/.inbox')).permissionDecision, 'deny');
  assert.equal(lock(bash('ls')), null);
  fs.rmSync(settings);
  assert.equal(lock(skill()).permissionDecision, 'ask');
  assert.equal(lock(bash('rm -rf D:/lib/.inbox')), null);
  assert.equal(lock('not json'), null);
});

test('the hook file of the plugin calls the lock for each event', () => {
  const root = new URL('../../../../', import.meta.url);
  const { hooks } = JSON.parse(fs.readFileSync(new URL('hooks/hooks.json', root), 'utf8'));
  const all = Object.values(hooks).flat().flatMap((h) => h.hooks);
  for (const h of all) {
    assert.equal(h.command, 'node');
    assert.ok(fs.existsSync(new URL(h.args[0].replace('${CLAUDE_PLUGIN_ROOT}/', ''), root)), h.args[0]);
  }
  const before = new RegExp(`^(${hooks.PreToolUse[0].matcher})$`);
  for (const tool of ['Skill', 'Bash', 'PowerShell', 'Monitor', 'Write', 'Edit', 'NotebookEdit']) assert.match(tool, before);
  assert.equal(hooks.PostToolUse[0].matcher, 'Skill');
  assert.ok(hooks.UserPromptExpansion);
});

test('a subagent cannot get work in the library, and other subagents are free', (t) => {
  const { library, lock } = world(t);
  const agent = (prompt, tool_name = 'Agent') => lock({ tool_name, tool_input: { description: 'x', prompt } });
  const slashes = library.replaceAll('\\', '/');
  for (const prompt of [
    `Compare the leaves in ${library}`,
    `Compare the leaves in "${slashes.toUpperCase()}/size/leaves"`,
    `Read ${slashes.replace(/^([A-Za-z]):/, (_, d) => `/${d.toLowerCase()}`)}/index.md`,
    'Run node "x/scripts/raiz.mjs" search trava',
  ]) {
    for (const tool of ['Agent', 'Task']) {
      const r = agent(prompt, tool);
      assert.equal(r?.permissionDecision, 'deny', prompt);
      assert.match(r.permissionDecisionReason, /one agent/i);
    }
  }
  assert.equal(agent('Review the code in D:/Dev/app'), null);
  assert.equal(agent(`Read ${slashes}-old/a.md`), null);
  assert.equal(agent(undefined), null);
});

test('the hook file sends subagents to the lock', () => {
  const { hooks } = JSON.parse(fs.readFileSync(new URL('../../../../hooks/hooks.json', import.meta.url), 'utf8'));
  for (const tool of ['Agent', 'Task']) assert.match(tool, new RegExp(`^(${hooks.PreToolUse[0].matcher})$`));
});
