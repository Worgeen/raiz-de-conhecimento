// Move or rename leaves, sources and roots, and repair all links.
// First make a plan (nothing changes), then apply it.
import fs from 'node:fs';
import path from 'node:path';
import { RaizError, rename, requireName, writeFile } from './util.mjs';
import { setLabels } from './labels.mjs';
import { allLeaves, branchList, findLeaf, inLibrary, scan, sourceList } from './library.mjs';
import { relativeLink, replaceLinks, resolveLink } from './markdown.mjs';
import { questionFile, readQuestions } from './blind.mjs';

const LEAF = /^([^/]+)\/leaves\/(?:([^/]+)\/)?([^/]+)\.md$/;
const SOURCE = /^([^/]+)\/originals\/([^/]+)$/;
const ROOT = /^[^/]+$/;

const kindOf = (p) => (LEAF.test(p) && !p.endsWith('/index.md') ? 'leaf' : SOURCE.test(p) ? 'source' : ROOT.test(p) ? 'root' : null);

/** Where a path is after the moves. */
function mover(moves) {
  return (p) => {
    for (const [from, to] of moves) {
      if (p === from) return to;
      if (p.startsWith(`${from}/`)) return to + p.slice(from.length);
    }
    return p;
  };
}

/** The questions of the blind test follow their leaves. In another root, they need a new test. */
function questionEdits(lib, after) {
  const lists = new Map();
  for (const root of lib.roots) {
    try {
      lists.set(after(root.id), { root, before: readQuestions(lib.library, root.id), now: [] });
    } catch {
      // "check" reports a file that is not valid.
    }
  }
  for (const [home, { root, before, now }] of lists) {
    for (const q of before) {
      const to = q.leaf === null ? null : after(`${root.id}/${q.leaf}`);
      const other = to && lists.get(to.split('/')[0]);
      if (!to || to.startsWith(`${home}/`) || !other) now.push(to?.startsWith(`${home}/`) ? { ...q, leaf: to.slice(home.length + 1), ...(typeof q.reached === 'string' && { reached: after(`${root.id}/${q.reached}`).slice(home.length + 1) }) } : q);
      else other.now.push({ question: q.question, leaf: to.split('/').slice(1).join('/') });
    }
  }
  return [...lists]
    .filter(([, { before, now }]) => JSON.stringify(before) !== JSON.stringify(now))
    .map(([home, { now }]) => ({ file: questionFile(home), text: `${JSON.stringify(now, null, 1)}\n` }));
}

function plan(lib, moves) {
  const after = mover(moves);
  const edits = [];
  for (const item of [...lib.roots, ...allLeaves(lib)]) {
    const file = after(item.file);
    const fix = (target) => {
      const to = resolveLink(item.file, target);
      if (to.kind !== 'inside' || /^[?#]/.test(target)) return target;
      const path_ = after(to.path);
      if (path_ === to.path && (file === item.file || target.startsWith('/'))) return target;
      const tail = /[?#].*$/s.exec(target)?.[0] ?? '';
      return (target.startsWith('/') ? `/${encodeURI(path_)}` : relativeLink(file, path_)) + tail;
    };
    const labels = {};
    if (typeof item.labels.superseded_by === 'string') labels.superseded_by = fix(item.labels.superseded_by);
    if (sourceList(item).length) labels.sources = item.labels.sources.map((s) => (typeof s?.resource === 'string' ? { ...s, resource: fix(s.resource) } : s));
    const branch = file !== item.file && LEAF.exec(file)?.[2];
    if (branch) labels['x-raiz-branch'] = branch;
    const changed = Object.fromEntries(Object.entries(labels).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(item.labels[k])));

    const head = item.lines.slice(0, item.end + 1).join('');
    const text = (Object.keys(changed).length ? setLabels(head, changed) : head) + replaceLinks(item.body, fix);
    if (text !== item.text) edits.push({ file, text });
  }
  // A card names the old version of its source.
  for (const root of lib.roots) {
    for (const s of root.sources) {
      const old = s.card?.replaces && `${root.id}/originals/${s.card.replaces}`;
      if (!old || !SOURCE.test(after(old)) || path.posix.basename(after(old)) === s.card.replaces) continue;
      edits.push({ file: `${after(s.dir)}/source.json`, text: `${JSON.stringify({ ...s.card, replaces: path.posix.basename(after(old)) }, null, 2)}\n` });
    }
  }
  return { moves, edits: [...edits, ...questionEdits(lib, after)] };
}

export function planMove(library, fromGiven, toGiven) {
  const lib = scan(library);
  const from = inLibrary(library, fromGiven);
  const to = inLibrary(library, toGiven);
  const kind = kindOf(from);
  if (!kind || kind !== kindOf(to)) {
    throw new RaizError(`"${from}" cannot go to "${to}".`, { fix: 'Move a leaf (root/leaves/a.md), a source (root/originals/name) or a root (name) to a path of the same kind. Parts and maps do not move.' });
  }
  if (kind === 'leaf') findLeaf(lib, from);
  else if (!lib.files.some((f) => f.startsWith(`${from}/`))) throw new RaizError(`"${from}" does not exist.`);
  if (lib.files.some((f) => f === to || f.startsWith(`${to}/`))) throw new RaizError(`"${to}" is already there. Nothing was replaced.`);

  requireName(path.posix.basename(to, '.md'), kind);
  if (kind !== 'root') {
    const root = lib.roots.find((r) => r.id === to.split('/')[0]);
    if (!root) throw new RaizError(`There is no root "${to.split('/')[0]}".`);
    const branch = LEAF.exec(to)?.[2];
    if (branch && !branchList(root).some((b) => b?.id === branch)) {
      throw new RaizError(`The branch "${branch}" is not in ${root.file}.`, { fix: 'Add the branch to root.md first.' });
    }
  }
  return plan(lib, [[from, to]]);
}

/** Put each leaf in the folder of its branch. */
export function planBranches(library, id) {
  const lib = scan(library);
  const root = lib.roots.find((r) => r.id === id);
  if (!root) throw new RaizError(`There is no root "${id}".`);
  const known = new Set(branchList(root).map((b) => b?.id));
  const moves = [];
  for (const leaf of root.leaves) {
    const branch = leaf.labels['x-raiz-branch'];
    if (!known.has(branch)) throw new RaizError(`The branch "${branch}" is not in ${root.file}.`, { file: leaf.file, fix: 'Correct the label x-raiz-branch, or add the branch to root.md.' });
    const to = `${id}/leaves/${branch}/${path.posix.basename(leaf.file)}`;
    if (to === leaf.file) continue;
    if (lib.all.has(to) || moves.some((m) => m[1] === to)) throw new RaizError(`"${to}" is already there. Nothing was moved.`, { file: leaf.file, fix: 'Rename one of the two leaves first.' });
    moves.push([leaf.file, to]);
  }
  return plan(lib, moves);
}

/** Remove folders of leaves that are empty, or that contain only an old map. */
function removeEmpty(library, dirs) {
  for (const dir of dirs) {
    const full = path.join(library, dir);
    if (!/\/leaves\/[^/]+$/.test(dir) || !fs.existsSync(full)) continue;
    if (fs.readdirSync(full).every((f) => f === 'index.md')) fs.rmSync(full, { recursive: true });
  }
}

/** Do all moves and edits. If one fails, put everything back. */
export function applyMove(library, { moves, edits }) {
  const at = (p) => path.join(library, p);
  const undo = [];
  try {
    for (const [from, to] of moves) {
      fs.mkdirSync(path.dirname(at(to)), { recursive: true });
      rename(at(from), at(to));
      undo.push(() => rename(at(to), at(from)));
    }
    for (const { file, text } of edits) {
      const before = fs.existsSync(at(file)) ? fs.readFileSync(at(file)) : null;
      writeFile(at(file), text);
      undo.push(() => (before ? writeFile(at(file), before) : fs.rmSync(at(file))));
    }
  } catch (e) {
    for (const step of undo.reverse()) step();
    removeEmpty(library, moves.map((m) => path.posix.dirname(m[1])));
    throw e;
  }
  removeEmpty(library, moves.map((m) => path.posix.dirname(m[0])));
}
