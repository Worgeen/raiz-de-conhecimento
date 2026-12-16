#!/usr/bin/env node
// Raiz de Conhecimento: one entry for all commands.
// Exit code: 0 = success, 1 = problems found, 2 = the command failed.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { RaizError } from './lib/util.mjs';
import { inLibrary, scan } from './lib/library.mjs';
import { describeParts, unreadParts } from './lib/card.mjs';
import { shelve, shelveFailure } from './lib/shelve.mjs';
import { refreshMaps } from './lib/maps.mjs';
import { check } from './lib/check.mjs';
import { search } from './lib/search.mjs';
import { retire, verify, verifyRoot } from './lib/confirm.mjs';
import { addQuestions, saveAnswers, testState, testerTasks } from './lib/blind.mjs';
import { applyMove, planBranches, planMove } from './lib/move.mjs';
import { addIdea, listIdeas, readPlan, sortIdeas, trashWarning } from './lib/inbox.mjs';
import { takeShown } from './lib/state.mjs';
import { createLibrary, readSettings, requireFreeFolder, requireLibraryPath, saveSettings, status } from './lib/setup.mjs';

const HELP = `node raiz.mjs <command> [options]

start                                   settings, general index, drafts, inbox
setup                                   show the settings as JSON
setup --library <folder> --language <pt-BR> --human <name> --git commit|ask|no
setup --create                          create the empty library
shelve --root <r> --source <s> --file <text.md> [--download <file>]...
       [--title --url --author --published --kind web|pdf|video|text|note]
       [--state partial --missing <what>]... [--replaces <old source>]
shelve --root <r> --source <s> --video <manifest.xml> [--download <note>]
shelve --root <r> --source <s> --title <t> --url <u> --not-collected <reason>
card [--root <r>] [--source <s>]        show the parts that were not read
card --root <r> --source <s> --from <file.json or ->
       [{"part":1,"about":"...","left_out":[{"idea":"...","reason":"..."}]}]
verify <leaf>... --by <who>             mark leaves as confirmed
verify <r>/root.md --by <who>           make a root stable, after the gate
retire <old leaf> --replacement <leaf>  connect an outdated leaf to the new one
move <from> <to> [--yes]                move or rename a leaf, source or root
move <r> --open-branches [--yes]        give each branch a folder and a map
maps                                    make all maps again
check [--root <r>] [--gate]             find errors
test --root <r>                         what the blind test needs, and the text for each tester
test --root <r> --add <file or ->       [{"question":"...","leaf":"leaves/a.md"},{"question":"...","leaf":null}]
test --root <r> --answers <file or ->   [{"n":1,"reached":"leaves/a.md"},{"n":2,"reached":null}]
search <words> [--root <r>] [--drafts]  search in all roots
inbox [<idea>...]                       list the saved ideas, or show complete ones
inbox add --by user|ai --words user|ai --why <one line> --from <file or ->
inbox sort --plan <file.json>           put ideas in their place, after the window
       [{"ideas":["..."],"root":"r","source":"s"},
        {"ideas":["..."],"project":"<full path>"},{"ideas":["..."],"trash":"<reason>"}]

All commands: --library <folder> uses another library for this command only.`;

const text = { type: 'string' };
const flag = { type: 'boolean' };
const many = { type: 'string', multiple: true };
const say = (...lines) => console.log(lines.join('\n'));
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function need(values, ...names) {
  const missing = names.filter((n) => !values[n]);
  if (missing.length) throw new RaizError(`Missing: ${missing.map((n) => `--${n}`).join(', ')}.`, { fix: 'Run "help" to see the options.' });
}

function readList(file, example) {
  try {
    return JSON.parse(fs.readFileSync(file === '-' ? 0 : file, 'utf8').replace(/^\uFEFF/, ''));
  } catch (e) {
    throw new RaizError(e.code === 'ENOENT' ? `The file "${file}" does not exist.` : 'The list is not valid JSON.', { fix: `Use ${example}` });
  }
}

const COMMANDS = {
  start: {
    options: {},
    run(_, __, library) {
      const now = status();
      if (now.missing.length || !now.libraryExists) {
        say(`The setup is not complete. Missing: ${[...now.missing, ...(now.libraryExists ? [] : ['the library folder'])].join(', ')}. Read references/setup.md.`);
        return 1;
      }
      const lib = scan(library);
      const drafts = lib.roots.filter((r) => r.labels.status !== 'stable').map((r) => r.id);
      const waiting = listIdeas(library).length;
      say(`Library: ${library}`, `Language of the user: ${now.language}. Name: ${now.human}. git: ${now.git}.`);
      if (drafts.length) say(`Draft roots: ${drafts.join(', ')}. They are not finished.`);
      if (waiting) say(`Inbox: ${plural(waiting, 'idea')} without a place.`);
      const full = trashWarning(library);
      if (full) say(full);
      say('', lib.index.body.trim() || 'The library has no finished root.');
      return 0;
    },
  },

  setup: {
    options: { language: text, human: text, git: text, create: flag },
    run({ library, language, human, git, create }) {
      const choices = { library, language, human, git };
      const folder = library ?? readSettings().library;
      if (create && !folder) throw new RaizError('There is no folder for the library.', { fix: 'Ask the user, then use --library <folder>.' });
      if (folder && path.isAbsolute(folder)) requireFreeFolder(folder);
      saveSettings(choices);
      if (create) createLibrary(folder);
      const now = status();
      say(JSON.stringify(now, null, 2));
      if (now.library && !now.libraryExists) say('The library does not exist yet. After a yes from the user, run: setup --create');
      return now.ready || !Object.values(choices).some(Boolean) ? 0 : 1;
    },
  },

  shelve: {
    options: {
      root: text, source: text, file: text, video: text, download: many, title: text, url: text, author: text, published: text,
      kind: text, tool: text, state: text, missing: many, replaces: text, 'not-collected': text,
    },
    run(v, _, library) {
      need(v, 'root', 'source');
      const data = { ...v, library };
      if (v['not-collected'] !== undefined) {
        need(v, 'title');
        shelveFailure({ ...data, reason: v['not-collected'] });
        say(`Recorded as not collected: ${v.root}/originals/${v.source}`);
      } else {
        if (Boolean(v.file) === Boolean(v.video)) throw new RaizError('Give --file or --video, one of the two.');
        if (v.state && !['complete', 'partial'].includes(v.state)) throw new RaizError('--state is "complete" or "partial".');
        const given = [v.file ?? v.video, ...(v.download ?? [])];
        for (const f of given) if (!fs.existsSync(f)) throw new RaizError('The file does not exist.', { file: f });
        const r = shelve({ ...data, downloads: v.download });
        say(`Shelved: ${v.root}/originals/${v.source}. ${plural(r.parts, 'part')}, about ${r.tokens} tokens. The joined parts are identical to the original.`);
        if (r.oversize.length) say(`Above the target, because a block cannot be cut: part ${r.oversize.join(', ')}.`);
      }
      refreshMaps(library);
      return 0;
    },
  },

  card: {
    options: { root: text, source: text, from: text },
    run(v, _, library) {
      if (v.from) {
        need(v, 'root', 'source');
        const items = readList(v.from, '[{"part":1,"about":"...","left_out":[]}]');
        describeParts(path.join(library, v.root, 'originals', v.source), items);
        refreshMaps(library);
      }
      const roots = scan(library).roots.filter((r) => !v.root || r.id === v.root);
      const sources = roots.flatMap((r) => r.sources).filter((s) => s.card && (!v.source || s.id === v.source));
      if ((v.root || v.source) && !sources.length) throw new RaizError('There is no such source.');
      let left = 0;
      for (const s of sources) {
        const unread = unreadParts(s.card);
        left += unread.length;
        if (!unread.length) continue;
        const size = unread.reduce((sum, p) => sum + p.tokens, 0);
        say(`${s.dir}: ${unread.length} of ${plural(s.card.parts.length, 'part')} not read, about ${size} tokens.`, ...unread.slice(0, 5).map((p) => `  ${s.dir}/${p.file}`));
        if (unread.length > 5) say(`  and ${unread.length - 5} more`);
      }
      if (!left) say('All parts were read.');
      return 0;
    },
  },

  verify: {
    options: { by: text },
    run(v, files, library) {
      need(v, 'by');
      if (!files.length) throw new RaizError('Give at least one leaf.', { fix: 'Example: verify my-root/leaves/one-idea.md --by claude-code/<model>' });
      const paths = files.map((f) => inLibrary(library, f));
      const root = paths.find((f) => /^[^/]+\/root\.md$/.test(f));
      if (root && paths.length > 1) throw new RaizError('Confirm the leaves first, then the root in another command.');
      if (root) verifyRoot(library, root.split('/')[0], v.by);
      else verify(library, paths, v.by);
      refreshMaps(library);
      say(...paths.map((f) => `Confirmed by ${v.by}: ${f}`));
      return 0;
    },
  },

  retire: {
    options: { replacement: text },
    run(v, files, library) {
      need(v, 'replacement');
      if (files.length !== 1) throw new RaizError('Give one outdated leaf.');
      const r = retire(library, files[0], v.replacement);
      refreshMaps(library);
      say(`Outdated: ${r.old}`, `Current:  ${r.current}`);
      if (r.citedBy.length) say('These leaves still link to the old one. Check if they must link to the new one:', ...r.citedBy.map((f) => `  ${f}`));
      return 0;
    },
  },

  move: {
    options: { 'open-branches': flag, yes: flag },
    run(v, files, library) {
      if (files.length !== (v['open-branches'] ? 1 : 2)) throw new RaizError('Use: move <from> <to>, or: move <root> --open-branches');
      const plan = v['open-branches'] ? planBranches(library, files[0]) : planMove(library, ...files);
      if (!plan.moves.length) say('Nothing to move.');
      else {
        say(...plan.moves.slice(0, 50).map(([a, b]) => `${a} -> ${b}`));
        if (plan.moves.length > 50) say(`and ${plan.moves.length - 50} more`);
        say(`${plural(plan.edits.length, 'file')} with links or labels to repair.`);
      }
      if (!v.yes) {
        if (plan.moves.length) say('Nothing changed yet. Add --yes to do it.');
        return 0;
      }
      applyMove(library, plan);
      refreshMaps(library);
      say('Done.');
      return 0;
    },
  },

  maps: {
    options: {},
    run(_, __, library) {
      const changed = refreshMaps(library);
      say(changed.length ? `Changed: ${changed.join(', ')}` : 'All maps were up to date.');
      return 0;
    },
  },

  check: {
    options: { root: text, gate: flag },
    run(v, _, library) {
      const issues = check(library, v);
      const shown = issues.slice(0, 30);
      for (const i of shown) say(`${i.level.toUpperCase()} ${i.file}`, `  ${i.message}`, `  Fix: ${i.fix}`);
      if (issues.length > shown.length) say(`and ${issues.length - shown.length} more. Correct these first.`);
      const errors = issues.filter((i) => i.level === 'error').length;
      say(`${plural(errors, 'error')}, ${plural(issues.length - errors, 'warning')}.`);
      return errors ? 1 : 0;
    },
  },

  test: {
    options: { root: text, add: text, answers: text },
    run(v, _, library) {
      need(v, 'root');
      if (v.add) addQuestions(library, v.root, readList(v.add, '[{"question":"...","leaf":"leaves/a.md"}]'));
      if (v.answers) {
        const r = saveAnswers(library, v.root, readList(v.answers, '[{"n":1,"reached":"leaves/a.md"}]'));
        const name = (leaf) => leaf ?? 'not in the library';
        say(`Passed: ${r.passed}. Failed: ${r.failed.length}.`, ...r.failed.map((q) => `${q.n}. ${q.question}\n  Expected: ${name(q.leaf)}. Reached: ${name(q.reached)}.`));
        if (r.failed.length) say('Correct the description, x-raiz-use-when or the branch of the leaf, confirm it, then use a new tester. Do not copy the question into the map.');
      }
      const lib = scan(library);
      const root = lib.roots.find((r) => r.id === v.root);
      if (!root) throw new RaizError(`There is no root "${v.root}".`);
      const s = testState(lib, root);
      if (!s.due.length && !s.missing.length) {
        say(`The blind test of ${v.root} is complete: ${plural(s.questions, 'question')}.`);
        return 0;
      }
      if (s.missing.length) say('Missing:', ...s.missing.map((m) => `- ${m}`));
      if (s.due.length) {
        say('To answer:', ...s.due.map((q) => `- ${q.n}: ${q.why}`), '', 'Give each task to a new agent, without the expected answer:');
        testerTasks(library, v.root, s.due).forEach((task, i) => say('', `Task ${i + 1}`, task));
        say('', `Then: test --root ${v.root} --answers <file or -> [{"n":1,"reached":"leaves/a.md"},{"n":2,"reached":null}]`);
      }
      return 1;
    },
  },

  search: {
    options: { root: text, drafts: flag },
    run(v, terms, library) {
      const r = search(library, terms.join(' '), v);
      const short = (s) => (s.length > 220 ? `${s.slice(0, 217)}...` : s);
      for (const x of r.results) {
        say(`${x.file} [${x.kind}, ${x.status}]`, `  ${x.title}. ${short(x.about)}`);
        if (x.status.startsWith('deprecated')) say(`  OUTDATED. Read instead: ${x.replacement ?? 'no confirmed replacement'}`);
      }
      if (!r.results.length) say('Nothing found. Try other words, also in English.');
      if (r.more) say(`${r.more} more results. Use more specific words.`);
      if (r.draftRoots || r.draftLeaves) say(`Not searched: ${plural(r.draftRoots, 'draft root')}, ${r.draftLeaves} draft leaves.`);
      return 0;
    },
  },

  inbox: {
    options: { by: text, words: text, why: text, from: text, plan: text },
    run(v, [action, ...rest], library) {
      if (action === 'add') return addToInbox(v, library);
      if (action === 'sort') return sortInbox(v, library);
      const ideas = listIdeas(library);
      const wanted = action ? [action, ...rest] : [];
      const none = wanted.find((id) => !ideas.some((i) => i.id === id));
      if (none) throw new RaizError(`There is no idea "${none}" in the inbox.`, { fix: 'Run "inbox" to see the ideas.' });
      if (!ideas.length) say('The inbox is empty.');
      else if (!wanted.length) say(`${plural(ideas.length, 'idea')} in the inbox:`);
      for (const i of ideas.filter((x) => !wanted.length || wanted.includes(x.id))) {
        const line = i.text.replace(/\s+/g, ' ').trim();
        say(`${i.id} (saved by: ${i.added_by}, words of: ${i.words_of}) ${i.problem ?? ''}`.trimEnd(), `  Why: ${i.why}`);
        say(wanted.length ? i.text : `  ${line.length > 160 ? `${line.slice(0, 157)}...` : line}`);
      }
      const full = trashWarning(library);
      if (full) say(full);
      return 0;
    },
  },
};

function addToInbox(v, library) {
  need(v, 'by', 'words', 'why', 'from');
  if (v.from !== '-' && !fs.existsSync(v.from)) throw new RaizError('The file does not exist.', { file: v.from });
  const r = addIdea(library, { by: v.by, words: v.words, why: v.why, file: v.from === '-' ? 0 : v.from });
  say(r.repeated ? `This text is already in the inbox: ${r.id}` : `Saved in the inbox: ${r.id}`);
  return 0;
}

function sortInbox(v, library) {
  need(v, 'plan');
  const plan = readPlan(library, v.plan);
  if (!takeShown(library, v.plan)) {
    throw new RaizError('The confirmation window was not shown for this plan. Nothing changed.', {
      file: v.plan,
      fix: 'Run exactly: node <path>/raiz.mjs inbox sort --plan <full path>. If no window appears, the lock of the plugin is not active: tell the user.',
    });
  }
  const done = sortIdeas(library, plan);
  refreshMaps(library);
  for (const s of done) {
    const ids = s.ideas.map((i) => i.id).join(', ');
    if (s.to === 'root') say(`${ids} -> ${s.root}/originals/${s.source}. The exact text is in the library. Next: read the parts and write the leaves (command "card").`);
    else say(`${ids} -> ${s.to === 'project' ? s.file : 'trash'}`);
  }
  say(`${plural(plan.staying.length, 'idea')} in the inbox.`);
  const full = trashWarning(library);
  if (full) say(full);
  return 0;
}

function main([name, ...args]) {
  if (!name || ['help', '--help', '-h'].includes(name)) {
    say(HELP);
    return 0;
  }
  const command = Object.hasOwn(COMMANDS, name) && COMMANDS[name];
  if (!command) throw new RaizError(`There is no command "${name}".`, { fix: `Commands: ${Object.keys(COMMANDS).join(', ')}.` });
  let parsed;
  try {
    parsed = parseArgs({ args, options: { ...command.options, library: text }, allowPositionals: true });
  } catch (e) {
    throw new RaizError(e.message.split('\n')[0], { fix: 'Run "help" to see the options.' });
  }
  const library = name === 'setup' || (name === 'start' && !readSettings().library) ? undefined : requireLibraryPath(parsed.values.library);
  return command.run(parsed.values, parsed.positionals, library);
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (e) {
  const known = e instanceof RaizError;
  console.error(`FAILED${e.file ? ` ${e.file}` : ''}\n  ${e.message}${e.fix ? `\n  Fix: ${e.fix}` : ''}`);
  if (!known && process.env.RAIZ_DEBUG) console.error(e.stack);
  process.exitCode = 2;
}
