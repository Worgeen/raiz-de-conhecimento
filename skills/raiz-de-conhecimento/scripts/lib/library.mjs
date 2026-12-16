// Read the complete library from disk. Paths in the result start at the library and use "/".
import fs from 'node:fs';
import path from 'node:path';
import { RaizError, posix } from './util.mjs';
import { parseLabels } from './labels.mjs';
import { readCard } from './card.mjs';
import { resolveLink } from './markdown.mjs';

/** Files that an AI can read. Names that start with a dot are skipped. */
function visibleFiles(library) {
  const files = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(path.join(library, dir), { withFileTypes: true })) {
      if (e.name.startsWith('.')) continue;
      const rel = dir ? `${dir}/${e.name}` : e.name;
      if (e.isDirectory()) walk(rel);
      else if (e.isFile()) files.push(rel);
    }
  };
  walk('');
  return files.sort();
}

export function isLibrary(folder) {
  try {
    return Boolean(parseLabels(fs.readFileSync(path.join(folder, 'index.md'), 'utf8')).labels.okf_version);
  } catch {
    return false;
  }
}

function readSource(library, dir) {
  const id = path.posix.basename(dir);
  try {
    return { id, dir, card: readCard(path.join(library, dir)) };
  } catch (e) {
    return { id, dir, card: null, problem: e.message };
  }
}

function sourceFolders(library, root) {
  const base = path.join(library, root, 'originals');
  if (!fs.existsSync(base)) return [];
  return fs
    .readdirSync(base, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
    .map((e) => `${root}/originals/${e.name}`)
    .sort();
}

export function scan(library) {
  if (!isLibrary(library)) {
    throw new RaizError('This folder is not a library of Raiz de Conhecimento.', { file: library, fix: 'Run "setup" and ask the user for the folder.' });
  }
  const files = visibleFiles(library);
  const read = (file) => {
    const text = fs.readFileSync(path.join(library, file), 'utf8');
    return { file, text, ...parseLabels(text) };
  };
  const roots = files
    .filter((f) => /^[^/]+\/root\.md$/.test(f))
    .map((f) => {
      const id = path.posix.dirname(f);
      const leaves = files
        .filter((x) => x.startsWith(`${id}/leaves/`) && x.endsWith('.md') && path.posix.basename(x) !== 'index.md')
        // folder: the path between "leaves" and the file. Empty for a root without branch folders.
        .map((x) => ({ root: id, folder: path.posix.relative(`${id}/leaves`, path.posix.dirname(x)), ...read(x) }));
      return { id, ...read(f), leaves, sources: sourceFolders(library, id).map((dir) => readSource(library, dir)) };
    });
  return { library, files, all: new Set(files), index: read('index.md'), roots };
}

export const allLeaves = (lib) => lib.roots.flatMap((r) => r.leaves);
export const sourceList = (leaf) => (Array.isArray(leaf.labels.sources) ? leaf.labels.sources : []);
export const branchList = (root) => (Array.isArray(root.labels['x-raiz-branches']) ? root.labels['x-raiz-branches'] : []);

/** Which leaves use each part. */
export function partUse(lib) {
  const use = new Map();
  for (const leaf of allLeaves(lib)) {
    for (const s of sourceList(leaf)) {
      const to = typeof s?.resource === 'string' ? resolveLink(leaf.file, s.resource).path : undefined;
      if (to) use.set(to, (use.get(to) ?? new Set()).add(leaf.file));
    }
  }
  return use;
}

/** A path that the user or the AI typed, as a path in the library. */
export function inLibrary(library, given) {
  const rel = path.relative(library, path.resolve(library, given));
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new RaizError(`"${given}" is not in the library.`, { fix: 'Use a path that starts at the library folder.' });
  }
  return posix(rel);
}

export function findLeaf(lib, given) {
  const rel = inLibrary(lib.library, given);
  const leaf = allLeaves(lib).find((l) => l.file === rel);
  if (!leaf) throw new RaizError(`There is no leaf "${rel}".`, { fix: 'Example: my-root/leaves/one-idea.md' });
  return leaf;
}
