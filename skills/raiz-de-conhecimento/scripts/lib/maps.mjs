// Make every index.md from the labels and the cards. The same files always give the same maps.
import fs from 'node:fs';
import path from 'node:path';
import { writeFile } from './util.mjs';
import { branchList, partUse, scan } from './library.mjs';
import { isRead } from './card.mjs';

const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const sentence = (v) => (/[.!?…]$/.test(clean(v)) || !clean(v) ? clean(v) : `${clean(v)}.`);
const link = (title, target) => `[${clean(title).replace(/[[\]\\]/g, '\\$&')}](${encodeURI(target)})`;
const section = (title, lines) => `# ${clean(title)}\n${lines.join('\n')}\n`;
const page = (blocks) => blocks.filter(Boolean).join('\n');
const stable = (root) => root.leaves.filter((l) => l.labels.status === 'stable');

function entry(item, target) {
  const l = item.labels;
  const pending = l['x-raiz-conflict'] ? '[PENDING] ' : '';
  return `* ${link(l.title || path.posix.basename(item.file, '.md'), target)} - ${pending}${sentence(l.description)} Use when: ${sentence(l['x-raiz-use-when'])}`;
}

function generalIndex(lib) {
  const roots = lib.roots.filter((r) => r.labels.status === 'stable');
  const head = lib.index.lines.slice(0, lib.index.end + 1).join('');
  return `${head}\n${section('Roots', roots.map((r) => entry(r, `${r.id}/index.md`)))}`;
}

/** Branches in the order of root.md. Leaves of an unknown branch go to "Other", so that none is lost. */
function groups(root, leaves) {
  const branches = branchList(root);
  const known = new Set(branches.map((b) => b?.id));
  const list = branches.map((b) => ({ title: b?.title, leaves: leaves.filter((l) => l.labels['x-raiz-branch'] === b?.id) }));
  list.push({ title: 'Other', leaves: leaves.filter((l) => !known.has(l.labels['x-raiz-branch'])) });
  return list.filter((g) => g.leaves.length);
}

/** Folders of branches, in the order of root.md. */
function branchFolders(root) {
  const used = new Set(stable(root).filter((l) => l.folder).map((l) => l.folder));
  const ordered = branchList(root).map((b) => b?.id).filter((id) => used.has(id));
  return [...ordered, ...[...used].filter((f) => !ordered.includes(f)).sort()].map((folder) => ({
    folder,
    title: folder,
    ...branchList(root).find((b) => b?.id === folder),
    leaves: stable(root).filter((l) => l.folder === folder),
  }));
}

function rootIndex(root) {
  const folders = branchFolders(root).map(
    (b) => `* ${link(b.title, `leaves/${b.folder}/index.md`)} - ${sentence(b.description)} ${count(b.leaves.length, 'leaf', 'leaves')}.`,
  );
  const flat = groups(root, stable(root).filter((l) => !l.folder));
  const lost = root.sources.filter((s) => s.card?.state === 'not-collected').length;
  const total = `${count(root.sources.length, 'source')}${lost ? `, ${lost} not collected` : ''}.`;
  return page([
    folders.length && section('Branches', folders),
    ...flat.map((g) => section(g.title, g.leaves.map((l) => entry(l, l.file.slice(root.id.length + 1))))),
    root.sources.length && section('Sources', [`* [Sources of this root](originals/index.md) - ${total}`]),
  ]);
}

function sourceLine(s) {
  const c = s.card;
  let state = 'The card has an error.';
  if (c?.state === 'not-collected') state = `Not collected: ${sentence(c.reason)}`;
  else if (c) {
    const missing = c.missing?.length ? ` Missing: ${sentence(c.missing.join('; '))}` : '';
    state = `${c.state === 'partial' ? 'Partial' : 'Complete'}. ${count(c.parts.length, 'part')}.${missing}`;
  }
  return `* ${link(c?.title ?? s.id, `${s.id}/index.md`)} - ${state}`;
}

function sourceIndex(s, use) {
  if (s.card.state === 'not-collected') return section('Not collected', [`* ${sentence(s.card.reason)}`]);
  const name = (p) => path.posix.basename(p.file, '.md');
  const parts = s.card.parts.map((p) => {
    const leaves = use.get(`${s.dir}/${p.file}`)?.size ?? 0;
    let state = 'No leaf.';
    if (!isRead(p)) state = 'NOT READ.';
    else if (leaves) state = `Used by ${count(leaves, 'leaf', 'leaves')}.`;
    return `* [Part ${name(p)}](${p.file}) - ${[sentence(p.about), state].filter(Boolean).join(' ')}`;
  });
  const left = s.card.parts.flatMap((p) => (p.left_out ?? []).map((x) => `* Part ${name(p)}: ${sentence(x.idea)} Reason: ${sentence(x.reason)}`));
  return page([section('Parts', parts), left.length && section('Ideas left out', left)]);
}

/** Map of path to content, for all index.md files of the library. */
export function buildMaps(lib) {
  const maps = new Map([['index.md', generalIndex(lib)]]);
  const use = partUse(lib);
  for (const root of lib.roots) {
    maps.set(`${root.id}/index.md`, rootIndex(root));
    for (const b of branchFolders(root)) {
      maps.set(`${root.id}/leaves/${b.folder}/index.md`, section(b.title, b.leaves.map((l) => entry(l, path.posix.basename(l.file)))));
    }
    if (root.sources.length) maps.set(`${root.id}/originals/index.md`, section('Sources', root.sources.map(sourceLine)));
    for (const s of root.sources) if (s.card) maps.set(`${s.dir}/index.md`, sourceIndex(s, use));
  }
  return maps;
}

/** Maps that are not necessary. Only in folders of leaves, because only this skill makes them there. */
export const oldMaps = (lib, maps) => lib.files.filter((f) => /^[^/]+\/leaves\/(.+\/)?index\.md$/.test(f) && !maps.has(f));

/** Write the maps that changed. Returns their paths. */
export function refreshMaps(library) {
  const lib = scan(library);
  const maps = buildMaps(lib);
  const changed = [];
  for (const [file, content] of maps) {
    const full = path.join(library, file);
    if (fs.existsSync(full) && fs.readFileSync(full, 'utf8') === content) continue;
    writeFile(full, content);
    changed.push(file);
  }
  for (const file of oldMaps(lib, maps)) {
    const full = path.join(library, file);
    fs.rmSync(full);
    const dir = path.dirname(full);
    if (path.basename(dir) !== 'leaves' && !fs.readdirSync(dir).length) fs.rmdirSync(dir);
    changed.push(file);
  }
  return changed;
}
