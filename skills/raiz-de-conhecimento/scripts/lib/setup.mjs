// Settings and creation of an empty library. Every value comes from the user.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { RaizError, writeFile } from './util.mjs';
import { isLibrary } from './library.mjs';
import { refreshMaps } from './maps.mjs';

export const SETTINGS = process.env.RAIZ_SETTINGS || path.join(os.homedir(), '.claude', 'raiz-de-conhecimento.json');
const GIT = ['commit', 'ask', 'no'];

const RULES = {
  library: [(v) => path.isAbsolute(v), 'Use the full path of the folder, for example D:/Knowledge.'],
  language: [(v) => /^[a-z]{2,3}(-[A-Za-z0-9]+)*$/.test(v), 'Use a language code, for example pt-BR or en.'],
  human: [(v) => /^[\p{L}\p{N}._-]+$/u.test(v), 'Use one word without spaces, for example ana.'],
  git: [(v) => GIT.includes(v), 'Use "commit" (commit after each operation), "ask" (ask each time) or "no".'],
};

export function readSettings() {
  if (!fs.existsSync(SETTINGS)) return {};
  try {
    return JSON.parse(fs.readFileSync(SETTINGS, 'utf8'));
  } catch {
    throw new RaizError('The settings file is not valid JSON.', { file: SETTINGS, fix: 'Correct the file, or ask the user to do the setup again.' });
  }
}

export function saveSettings(choices) {
  const given = Object.entries(choices).filter(([, v]) => v !== undefined);
  for (const [name, value] of given) {
    const [ok, fix] = RULES[name];
    if (!ok(value)) throw new RaizError(`The value "${value}" for "${name}" is not valid.`, { fix });
  }
  if (!given.length) return;
  writeFile(SETTINGS, `${JSON.stringify({ ...readSettings(), ...Object.fromEntries(given) }, null, 2)}\n`);
}

export function status() {
  const s = readSettings();
  const missing = Object.keys(RULES).filter((k) => !s[k]);
  const exists = Boolean(s.library && isLibrary(s.library));
  return { ready: !missing.length && exists, missing, libraryExists: exists, settings: SETTINGS, ...Object.fromEntries(Object.keys(RULES).map((k) => [k, s[k] ?? null])) };
}

/** Refuses a folder that has other things in it. A Git folder is not a problem. */
export function requireFreeFolder(folder) {
  if (!fs.existsSync(folder) || isLibrary(folder)) return;
  if (fs.readdirSync(folder).some((f) => !['.git', '.gitattributes'].includes(f))) {
    throw new RaizError('The folder is not empty, and it is not a library.', { file: folder, fix: 'Ask the user for an empty folder.' });
  }
}

export function createLibrary(folder) {
  requireFreeFolder(folder);
  if (isLibrary(folder)) return false;
  const attributes = path.join(folder, '.gitattributes');
  if (!fs.existsSync(attributes)) writeFile(attributes, '* -text\n');
  const title = path.basename(folder).replace(/[-_]+/g, ' ');
  writeFile(path.join(folder, 'index.md'), `---\nokf_version: "0.3"\ntitle: ${JSON.stringify(title)}\ndescription: "General index. Each line is one root. Open the map of a root only if its line fits the question."\n---\n`);
  refreshMaps(folder);
  return true;
}

export function requireLibraryPath(given) {
  const folder = given ? path.resolve(given) : readSettings().library;
  if (!folder) throw new RaizError('The setup is not done.', { file: SETTINGS, fix: 'Run "setup", and ask the user for each missing value.' });
  return folder;
}
