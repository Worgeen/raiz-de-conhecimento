// source.json: the catalog card of one source.
import fs from 'node:fs';
import path from 'node:path';
import { RaizError, writeFile } from './util.mjs';

export const STATES = ['complete', 'partial', 'not-collected'];

export function readCard(folder) {
  const file = path.join(folder, 'source.json');
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new RaizError(e.code === 'ENOENT' ? 'The source has no card (source.json).' : 'The card is not valid JSON.', { file });
  }
}

export const saveCard = (folder, card) => writeFile(path.join(folder, 'source.json'), `${JSON.stringify(card, null, 2)}\n`);

/** A part without a description, or without the list of ideas left out, was not read yet. */
export const isRead = (part) => Boolean(part.about) && Array.isArray(part.left_out);
export const unreadParts = (card) => card.parts.filter((p) => !isRead(p));

const oneLine = (v) => typeof v === 'string' && v.trim() !== '' && !/[\r\n]/.test(v);

/** items: [{ part, about, left_out: [{ idea, reason }] }]. Saves all of them or none. */
export function describeParts(folder, items) {
  const card = readCard(folder);
  if (!Array.isArray(items) || !items.length) throw new RaizError('Expected a list: [{"part":1,"about":"...","left_out":[]}]');
  for (const item of items) {
    const part = card.parts.find((p) => Number(path.basename(p.file, '.md')) === Number(item.part));
    if (!part) throw new RaizError(`Part ${item.part} does not exist in this source.`, { fix: `Use 1 to ${card.parts.length}.` });
    const where = `Part ${item.part}`;
    if (!oneLine(item.about)) throw new RaizError(`${where}: "about" must be one line of text.`);
    if (!Array.isArray(item.left_out)) throw new RaizError(`${where}: "left_out" is missing.`, { fix: 'Use [] if no idea was left out.' });
    for (const x of item.left_out) {
      if (!oneLine(x?.idea) || !oneLine(x?.reason)) throw new RaizError(`${where}: each entry of "left_out" needs "idea" and "reason", one line each.`);
    }
    part.about = item.about.trim();
    part.left_out = item.left_out.map(({ idea, reason }) => ({ idea: idea.trim(), reason: reason.trim() }));
  }
  saveCard(folder, card);
  return card;
}
