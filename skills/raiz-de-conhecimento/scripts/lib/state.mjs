// Short memory that the lock and the commands share: which windows were shown.
// It is not in the temporary folder, because a hook and a shell can have different ones.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { sha256, writeFile } from './util.mjs';

const WEEK = 7 * 24 * 60 * 60 * 1000;
const folder = () => process.env.RAIZ_STATE || path.join(os.homedir(), '.claude', 'raiz-de-conhecimento-state');
const planFile = (library, plan) => path.join(folder(), `plan-${sha256(Buffer.concat([Buffer.from(`${path.resolve(library).toLowerCase()}\n`), fs.readFileSync(plan)]))}`);
const sessionFile = (id) => path.join(folder(), `session-${sha256(String(id)).slice(0, 32)}`);

function note(file) {
  writeFile(file, '');
  for (const f of fs.readdirSync(folder())) {
    const old = path.join(folder(), f);
    if (Date.now() - fs.statSync(old, { throwIfNoEntry: false })?.mtimeMs > WEEK) fs.rmSync(old, { force: true });
  }
}

/** The window for this exact plan was shown. */
export const markShown = (library, plan) => note(planFile(library, plan));

/** True only one time for each window. */
export function takeShown(library, plan) {
  const file = planFile(library, plan);
  if (!fs.existsSync(file)) return false;
  fs.rmSync(file);
  return true;
}

/** The user agreed to use the skill in this conversation. */
export const markOpen = (session) => note(sessionFile(session));
export const isOpen = (session) => fs.existsSync(sessionFile(session));
