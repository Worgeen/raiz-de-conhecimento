// The inbox: ideas that were saved during a conversation and do not have a place yet.
// An idea leaves the inbox only after its exact text is safe in another file.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LIMITS, RaizError, readExactText, rename, requireName } from './util.mjs';
import { parseLabels } from './labels.mjs';
import { inLibrary, isLibrary } from './library.mjs';
import { readCard } from './card.mjs';
import { shelve } from './shelve.mjs';

export const INBOX = '.inbox';
const WHO = ['user', 'ai'];
const PLACES = ['root', 'project', 'trash'];
const ID = /^\d{4}-\d\d-\d\d_\d\d-\d\d-\d\d(-\d+)?$/;

const folder = (library) => path.join(library, INBOX);
const fileOf = (library, id) => path.join(folder(library), `${id}.md`);
const pad = (n) => String(n).padStart(2, '0');
const isText = (v) => typeof v === 'string' && Boolean(v.trim());

/** Line endings and empty lines at the two ends are not a difference between ideas. */
const plain = (text) => text.replace(/\r\n/g, '\n').trim();

function localTime(now) {
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const time = [now.getHours(), now.getMinutes(), now.getSeconds()].map(pad);
  const offset = -now.getTimezoneOffset();
  const zone = `${offset < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`;
  return { id: `${date}_${time.join('-')}`, saved_at: `${date}T${time.join(':')}${zone}` };
}

/** "date_time" comes before "date_time-2". */
const byTime = (a, b) => a.slice(0, 19).localeCompare(b.slice(0, 19)) || Number(a.slice(20)) - Number(b.slice(20));

export function listIdeas(library) {
  if (!fs.existsSync(folder(library))) return [];
  return fs
    .readdirSync(folder(library))
    .filter((f) => f.endsWith('.md') && ID.test(f.slice(0, -3)))
    .map((f) => f.slice(0, -3))
    .sort(byTime)
    .map((id) => {
      const { labels, errors, body } = parseLabels(fs.readFileSync(fileOf(library, id), 'utf8'));
      const good = !errors.length && WHO.includes(labels.added_by) && WHO.includes(labels.words_of) && isText(body);
      return { id, ...labels, text: body, problem: good ? undefined : 'The file is damaged.' };
    });
}

const trash = (library) => path.join(folder(library), 'trash');

/** Only the user empties the trash. The skill only says when it is full. */
export function trashState(library, limit = LIMITS.trash) {
  const names = fs.existsSync(trash(library)) ? fs.readdirSync(trash(library)) : [];
  const bytes = names.reduce((sum, f) => sum + (fs.statSync(path.join(trash(library), f), { throwIfNoEntry: false })?.size ?? 0), 0);
  const megabytes = Math.round(bytes / 1024 / 1024);
  return { files: names.length, megabytes, full: names.length >= limit.files || megabytes >= limit.megabytes };
}

export function trashWarning(library) {
  const t = trashState(library);
  if (!t.full) return undefined;
  return `The trash of the inbox is full: ${t.files} files, ${t.megabytes} MB. Tell the user. Only the user can empty it, in Windows Explorer: ${trash(library)}`;
}

/** o: { by, words, why, file, now }. File 0 is the standard input. */
export function addIdea(library, { by, words, why, file, now = new Date() }) {
  if (!isLibrary(library)) throw new RaizError('The library does not exist.', { file: library, fix: 'Run "setup".' });
  if (!WHO.includes(by)) throw new RaizError('--by is "user" or "ai": who wanted to save the idea.');
  if (!WHO.includes(words)) throw new RaizError('--words is "user" or "ai": who wrote the text.');
  if (!isText(why) || /[\r\n]/.test(why) || why.length > 200) {
    throw new RaizError('--why is one line with 200 characters maximum.', { fix: 'Say where the idea comes from, for example: Delivery app, screen without internet.' });
  }
  const { text } = readExactText(file, { ifEmpty: 'Give the text of the idea.' });
  const same = listIdeas(library).find((i) => plain(i.text) === plain(text));
  if (same) return { id: same.id, repeated: true };

  const { id: base, saved_at } = localTime(now);
  const labels = { saved_at, added_by: by, words_of: words, why: why.trim() };
  const head = Object.entries(labels).map(([k, v]) => `${k}: ${JSON.stringify(v)}\n`);
  fs.mkdirSync(folder(library), { recursive: true });
  for (let n = 1; ; n++) {
    const id = n === 1 ? base : `${base}-${n}`;
    try {
      // "wx" stops if the file exists, so two conversations cannot write over each other.
      fs.writeFileSync(fileOf(library, id), `---\n${head.join('')}---\n${text}`, { flag: 'wx' });
    } catch (e) {
      if (e.code === 'EEXIST') continue;
      throw e;
    }
    fs.chmodSync(fileOf(library, id), 0o444);
    return { id, repeated: false };
  }
}

const wrong = (n, message, fix) => new RaizError(`Plan, line ${n}: ${message}`, { fix });

function readStep(library, step, n, known, used) {
  const places = PLACES.filter((p) => step?.[p] !== undefined);
  if (!Array.isArray(step?.ideas) || !step.ideas.length) throw wrong(n, '"ideas" must be a list of ideas.');
  if (places.length !== 1) throw wrong(n, 'give one place: "root", "project" or "trash".');
  const ideas = step.ideas.map((id) => {
    const idea = known.get(id);
    if (!idea) throw wrong(n, `there is no idea "${id}" in the inbox.`, 'Run "inbox" to see the ideas.');
    if (used.has(id)) throw wrong(n, `the idea "${id}" is in the plan two times.`);
    if (idea.problem) throw wrong(n, `the file of "${id}" is damaged.`, 'Show it to the user.');
    used.add(id);
    return idea;
  });
  const to = places[0];
  if (to === 'root') {
    requireName(step.root, 'root');
    requireName(step.source, 'source');
    if (!fs.existsSync(path.join(library, step.root, 'root.md'))) {
      throw wrong(n, `the root "${step.root}" does not exist.`, 'Leave the idea in the inbox, or make the root first.');
    }
    return { to, ideas, root: step.root, source: step.source };
  }
  if (to === 'trash') {
    if (!isText(step.trash)) throw wrong(n, '"trash" must give the reason.');
    return { to, ideas, reason: step.trash.trim() };
  }
  if (!isText(step.project) || !path.isAbsolute(step.project)) throw wrong(n, '"project" must be the full path of a file.');
  if (isInside(library, step.project)) throw wrong(n, '"project" is a file of a project, not of the library.');
  return { to, ideas, file: step.project };
}

function isInside(library, file) {
  try {
    return Boolean(inLibrary(library, file));
  } catch {
    return false;
  }
}

/** Reads and tests the plan. It changes nothing. */
export function readPlan(library, file) {
  let given;
  try {
    given = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch (e) {
    throw new RaizError(e.code === 'ENOENT' ? 'The plan file does not exist.' : 'The plan is not valid JSON.', { file });
  }
  if (!Array.isArray(given)) throw new RaizError('The plan must be a list.', { file });
  if (!given.length) throw new RaizError('The plan is empty.', { file });
  const all = listIdeas(library);
  const known = new Map(all.map((i) => [i.id, i]));
  const used = new Set();
  const steps = given.map((step, i) => readStep(library, step, i + 1, known, used));
  const sources = steps.filter((s) => s.to === 'root').map((s) => `${s.root}/${s.source}`);
  if (new Set(sources).size !== sources.length) throw new RaizError('Two lines of the plan use the same source.', { file, fix: 'Put the ideas in one line.' });
  for (const s of steps) {
    if (s.to === 'root' && fs.existsSync(sourceFolder(library, s)) && !shelfHas(library, s)) {
      throw new RaizError(`The source "${s.source}" is already on the shelf. An original never changes.`, { fix: 'Use a new name for the source.' });
    }
    if (s.to === 'project') requireInProject(s);
  }
  return { steps, staying: all.filter((i) => !used.has(i.id)) };
}

const sourceFolder = (library, { root, source }) => path.join(library, root, 'originals', source);

/** True if the original and the joined parts, read again from the disk, have the exact text of all the ideas. */
function shelfHas(library, step) {
  const dir = sourceFolder(library, step);
  try {
    const original = fs.readFileSync(path.join(dir, '.store/original.md'), 'utf8');
    const parts = readCard(dir).parts.map((p) => fs.readFileSync(path.join(dir, p.file), 'utf8')).join('');
    return step.ideas.every((i) => original.includes(i.text) && parts.includes(i.text));
  } catch {
    return false;
  }
}

function requireInProject({ ideas, file }) {
  const text = fs.existsSync(file) ? plain(fs.readFileSync(file, 'utf8')) : '';
  for (const i of ideas) {
    if (!text.includes(plain(i.text))) {
      throw new RaizError(`The project file does not have the exact text of "${i.id}".`, { file, fix: 'Write the text in the project file first. Then run the plan again.' });
    }
  }
}

function putOnShelf(library, step) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'raiz-inbox-'));
  try {
    const file = path.join(temp, 'ideas.md');
    const entries = step.ideas.map((i) => `# ${i.saved_at.slice(0, 19).replace('T', ' ')}\n\nSaved by: ${i.added_by}. Words of: ${i.words_of}. Why: ${i.why}\n\n${i.text}`);
    fs.writeFileSync(file, `${entries.join('\n\n')}\n`);
    const days = step.ideas.map((i) => i.saved_at.slice(0, 10));
    return shelve({ library, root: step.root, source: step.source, file, kind: 'note', title: `Ideas from ${[...new Set([days[0], days.at(-1)])].join(' to ')}` });
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

function remove(library, id) {
  fs.chmodSync(fileOf(library, id), 0o666);
  fs.rmSync(fileOf(library, id));
}

/** Does the plan, one line at a time. If a line fails, its ideas and the next ones stay in the inbox. */
export function sortIdeas(library, { steps }) {
  return steps.map((s) => {
    let made = {};
    if (s.to === 'root') {
      if (!shelfHas(library, s)) made = putOnShelf(library, s);
      if (!shelfHas(library, s)) throw new Error(`The exact text is not in ${s.root}/originals/${s.source}. The ideas stay in the inbox.`);
      for (const i of s.ideas) remove(library, i.id);
    } else if (s.to === 'project') {
      requireInProject(s);
      for (const i of s.ideas) remove(library, i.id);
    } else {
      fs.mkdirSync(trash(library), { recursive: true });
      for (const i of s.ideas) rename(fileOf(library, i.id), path.join(trash(library), `${i.id}.md`));
    }
    return { ...s, ...made };
  });
}
