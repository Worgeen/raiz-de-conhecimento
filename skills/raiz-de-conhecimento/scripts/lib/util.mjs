// Small helpers that all modules use.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const LIMITS = JSON.parse(fs.readFileSync(new URL('../limits.json', import.meta.url), 'utf8'));

/** An error that the user can correct. `fix` says how. */
export class RaizError extends Error {
  constructor(message, { file, fix } = {}) {
    super(message);
    this.file = file;
    this.fix = fix;
  }
}

/** Estimate: 4 characters are about 1 token. */
export const tokens = (text) => Math.ceil(text.length / 4);

export const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');

export const posix = (p) => p.split(path.sep).join('/');

const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const isName = (name) => NAME.test(name) && name.length <= LIMITS.name.characters;

export function requireName(name, what) {
  if (isName(name ?? '')) return name;
  throw new RaizError(`The ${what} name "${name}" is not valid.`, {
    fix: `Use lowercase letters without accents, numbers and hyphens, ${LIMITS.name.characters} characters maximum.`,
  });
}

/** Write to a temporary file, then rename it. An interruption does not leave half a file. */
export function writeFile(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = path.join(path.dirname(file), `.tmp-${process.pid}-${path.basename(file)}`);
  fs.writeFileSync(temp, data);
  rename(temp, file);
}

/** Windows can hold a new file for a moment (antivirus). Try again before the command fails. */
export function rename(from, to) {
  for (let attempt = 0; ; attempt++) {
    try {
      return fs.renameSync(from, to);
    } catch (e) {
      if (attempt >= 5 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100 * (attempt + 1));
    }
  }
}

/** Text of a file, only if the bytes are valid UTF-8. Keeps all characters. File 0 is the standard input. */
export function readExactText(file, { ifEmpty = 'Record the source with --not-collected and the reason.' } = {}) {
  const bytes = fs.readFileSync(file);
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new RaizError('The text is not valid UTF-8, so characters can be lost.', {
      file,
      fix: 'Tell the user. Get the text again, or save the file as UTF-8 with their permission.',
    });
  }
  if (text.includes('\0')) throw new RaizError('The file is binary, not text.', { file, fix: 'Give the text with --file and the binary file with --download.' });
  if (!text.trim()) throw new RaizError('The file is empty.', { file, fix: ifEmpty });
  return { bytes, text };
}
