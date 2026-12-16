// Find errors in the library. Reads only.
import fs from 'node:fs';
import path from 'node:path';
import { LIMITS, RaizError, isName, sha256, tokens } from './util.mjs';
import { parseLabels } from './labels.mjs';
import { partUse, scan } from './library.mjs';
import { testState } from './blind.mjs';
import { leafProblems, replacement, rootProblems, time, validConfirmations } from './rules.mjs';
import { STATES, isRead } from './card.mjs';
import { buildMaps, oldMaps } from './maps.mjs';

const RESTORE = 'An original never changes. Get the last good version from Git.';

/** Collects issues. add(level, code, file, message, fix) */
function collector() {
  const list = [];
  return { list, add: (level, code, file, message, fix) => list.push({ level, code, file, message, fix }) };
}

function leafState(lib, root, leaf, gate, now) {
  const { list, add } = collector();
  const l = leaf.labels;
  const conflict = l['x-raiz-conflict'];
  if (l.status === 'stable' && !validConfirmations(leaf).length) {
    add('error', 'confirmation', leaf.file, 'The leaf is "stable", but nobody confirmed its current text.', 'Compare it with the source, then run "verify".');
  }
  if (l.status === 'draft') add(gate ? 'error' : 'warning', 'draft', leaf.file, 'The leaf is a draft.', 'Compare it with the source, then run "verify".');
  if (time(l.stale_after) <= now) add('warning', 'stale', leaf.file, `The review date passed (${l.stale_after}).`, 'Check the source again. The content is not necessarily wrong.');
  if (conflict) add('warning', 'conflict', leaf.file, `Conflict without a decision: ${conflict.note}`, 'Show both sides to the user and ask for a decision.');
  if (l.status === 'deprecated' && l.superseded_by !== undefined && !replacement(lib, leaf)) {
    add('error', 'replacement', leaf.file, 'The replacement is missing or not confirmed.', 'Confirm the new leaf with "verify", then run "retire".');
  }
  const hasFolders = root.leaves.some((x) => x.folder);
  if (leaf.folder ? leaf.folder !== l['x-raiz-branch'] : hasFolders) {
    add('error', 'place', leaf.file, 'The leaf is not in the folder of its branch.', `Run: move ${root.id} --open-branches`);
  }
  return list;
}

function sourceState(lib, s, use, gate) {
  const { list, add } = collector();
  const cardFile = `${s.dir}/source.json`;
  const c = s.card;
  if (!c || !STATES.includes(c.state) || !Array.isArray(c.parts) || (c.state !== 'not-collected' && !c.original)) {
    add('error', 'card', cardFile, s.problem ?? 'The card of the source is not valid.', 'Get the last good version from Git.');
    return list;
  }
  if (c.state === 'not-collected') return list;

  const same = (file, hash) => {
    const full = path.join(lib.library, s.dir, file);
    if (!fs.existsSync(full)) {
      add('error', 'hash', `${s.dir}/${file}`, 'The file is missing.', RESTORE);
      return null;
    }
    const data = fs.readFileSync(full);
    if (sha256(data) !== hash) add('error', 'hash', `${s.dir}/${file}`, 'The content changed.', RESTORE);
    return data;
  };
  same(c.original.file, c.original.sha256);
  for (const d of c.downloads ?? []) same(d.file, d.sha256);
  const parts = c.parts.map((p) => same(p.file, p.sha256));
  if (parts.every(Boolean) && sha256(Buffer.concat(parts)) !== c.original.sha256) {
    add('error', 'hash', cardFile, 'The joined parts are different from the original.', RESTORE);
  }

  if (c.state === 'partial') {
    const missing = c.missing?.length ? ` Missing: ${c.missing.join('; ')}` : '';
    add('warning', 'partial', cardFile, `The source is not complete.${missing}`, 'Tell the user. Collect it again if the missing piece is important.');
  }
  const level = gate ? 'error' : 'warning';
  const unread = c.parts.filter((p) => !isRead(p)).length;
  const unused = c.parts.filter((p) => isRead(p) && !p.left_out.length && !use.get(`${s.dir}/${p.file}`)).length;
  if (unread) add(level, 'part', cardFile, `${unread} of ${c.parts.length} parts were not read.`, 'Run "card" to see them.');
  if (unused) add(level, 'part', cardFile, `${unused} of ${c.parts.length} parts were read, but have no leaf and no reason.`, 'Write a leaf, or add the idea and the reason to "left_out".');
  for (const p of c.parts) {
    if (p.tokens > LIMITS.part.tokens) add('warning', 'part-size', `${s.dir}/${p.file}`, `The part has about ${p.tokens} tokens, because it has a block that cannot be cut.`, 'No action is necessary.');
  }
  const first = parts[0]?.toString('utf8').replace('﻿', '') ?? '';
  if (/^---\r?\n/.test(first)) {
    const head = parseLabels(first);
    if (head.errors.length || head.labels.type) {
      add('warning', 'foreign-labels', `${s.dir}/${c.parts[0].file}`, 'The source starts with its own labels. Other OKF tools can read them incorrectly.', 'No action is necessary. The exact original wins.');
    }
  }
  return list;
}

/** The blind test counts for a finished root, and for a root that wants to be finished. */
function blindState(lib, root, gate) {
  const { list, add } = collector();
  if (!gate && root.labels.status !== 'stable') return list;
  const { due, missing } = testState(lib, root);
  const level = gate ? 'error' : 'warning';
  const fix = `Run: test --root ${root.id}`;
  if (due.length) add(level, 'test', root.file, `The blind test is not up to date: ${due.length} question${due.length === 1 ? '' : 's'} to answer.`, fix);
  for (const m of missing) add(level, 'test', root.file, `The blind test is not complete. ${m}`, fix);
  return list;
}

function mapSize(lib, file, content, add) {
  const lines = content.split('\n');
  const n = lines.length - 1;
  const items = lines.filter((l) => l.startsWith('* ') && !l.startsWith('* [Sources of this root]')).length;
  const size = tokens(content);
  const max = LIMITS.map;
  if (n <= max.lines && size <= max.tokens && items <= max.items) return;
  const message = `The map has ${n} lines, about ${size} tokens and ${items} items. Limit: ${max.lines} lines, ${max.tokens} tokens, ${max.items} items.`;
  const root = lib.roots.find((r) => file === `${r.id}/index.md`);
  if (file.includes('/originals/')) add('warning', 'list-size', file, message, 'No action is necessary. This list is not part of a normal consultation.');
  else if (file === 'index.md') add('error', 'size', file, message, 'Propose folders by area to the user. The scripts do not have this function yet.');
  else if (root && !root.leaves.some((l) => l.folder)) add('error', 'size', file, message, `Run: move ${root.id} --open-branches`);
  else add('error', 'size', file, message, 'Make the descriptions shorter, or propose to the user to split the branch or the root.');
}

function mapState(lib) {
  const { list, add } = collector();
  const maps = buildMaps(lib);
  for (const [file, content] of maps) {
    const full = path.join(lib.library, file);
    if (!fs.existsSync(full)) add('error', 'map', file, 'The map is missing.', 'Run "maps".');
    else if (fs.readFileSync(full, 'utf8') !== content) add('error', 'map', file, 'The map is out of date or was edited by hand.', 'Run "maps". Correct the labels, not the map.');
    mapSize(lib, file, content, add);
  }
  for (const file of oldMaps(lib, maps)) add('error', 'map', file, 'This map has no leaves.', 'Run "maps".');
  return list;
}

const KNOWN = /^[^/]+\/(root\.md|index\.md|leaves\/.+\.md|originals\/index\.md|originals\/[^/]+\/(index\.md|source\.json|parts\/\d+\.md))$/;

function fileState(lib) {
  const { list, add } = collector();
  const ids = new Set(lib.roots.map((r) => r.id));
  const strange = new Set();
  for (const file of lib.files) {
    if (file === 'index.md') continue;
    const top = file.split('/')[0];
    if (file.includes('/') && !ids.has(top)) strange.add(top);
    else if (!KNOWN.test(file)) add('warning', 'unknown-file', file, 'This file is not part of the structure. Nobody finds it.', 'Ask the user: make a source from it, or move it out of the library.');
    if (path.join(lib.library, file).length > 240) add('warning', 'long-path', file, 'The path is longer than 240 characters. Some Windows programs cannot open it.', 'Use a shorter name.');
  }
  for (const f of strange) add('warning', 'unknown-file', f, 'This folder has no root.md, so it is not a root.', 'Add root.md, or ask the user where the folder belongs.');

  const name = (file, n) => {
    if (!isName(n)) add('error', 'name', file, `The name "${n}" is not valid.`, 'Use lowercase letters without accents, numbers and hyphens. Run "move" to rename.');
  };
  for (const r of lib.roots) {
    name(r.id, r.id);
    for (const l of r.leaves) name(l.file, path.posix.basename(l.file, '.md'));
    for (const s of r.sources) name(s.dir, s.id);
  }
  return list;
}

/** o: { root, gate, now }. Returns [{ level, code, file, message, fix }], errors first. */
export function check(library, { root, gate = false, now = Date.now() } = {}) {
  const lib = scan(library);
  if (root && !lib.roots.some((r) => r.id === root)) {
    throw new RaizError(`There is no root "${root}".`, { fix: `Roots: ${lib.roots.map((r) => r.id).join(', ') || 'none'}.` });
  }
  const use = partUse(lib);
  const out = [...fileState(lib), ...mapState(lib)];
  for (const r of lib.roots) {
    out.push(...rootProblems(lib, r).map((p) => ({ ...p, file: r.file })));
    if (gate && !r.leaves.some((l) => l.labels.status === 'stable')) {
      out.push({ level: 'error', code: 'draft', file: r.file, message: 'The root has no confirmed leaf.', fix: 'Write and confirm the leaves first.' });
    }
    for (const l of r.leaves) {
      out.push(...leafProblems(lib, l, now).map((p) => ({ ...p, file: l.file })), ...leafState(lib, r, l, gate, now));
    }
    for (const s of r.sources) out.push(...sourceState(lib, s, use, gate));
    out.push(...blindState(lib, r, gate));
  }
  return out
    .filter((i) => !root || i.file === 'index.md' || i.file === root || i.file.startsWith(`${root}/`))
    .sort((a, b) => (a.level === 'error' ? 0 : 1) - (b.level === 'error' ? 0 : 1));
}
