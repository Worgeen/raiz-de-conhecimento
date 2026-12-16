// Search words in all roots. Reads the files each time, so there is no index that gets out of date.
import fs from 'node:fs';
import path from 'node:path';
import { LIMITS, RaizError } from './util.mjs';
import { scan } from './library.mjs';
import { replacement } from './rules.mjs';

const COMMON = new Set(
  'a o as os um uma de do da dos das em no na nos nas e ou que para por com como se ao the an of in on to and or is are for with how what when it'.split(' '),
);
const WEIGHT = { title: 8, keywords: 8, when: 5, description: 5, name: 4, body: 1 };
const OUTDATED = 0.3;

/** Lowercase words without accents. */
const words = (text) =>
  String(text ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) ?? [];

/** How many words start with the term. More than 3 in one field do not count more. */
const hits = (list, term) => Math.min(3, list.filter((w) => w.startsWith(term)).length);

function leafItem(lib, leaf) {
  const l = leaf.labels;
  return {
    result: {
      file: leaf.file,
      kind: 'leaf',
      title: l.title,
      about: `${l.description ?? ''} Use when: ${l['x-raiz-use-when'] ?? ''}`,
      status: l['x-raiz-conflict'] ? `${l.status}, PENDING CONFLICT` : l.status,
      replacement: l.status === 'deprecated' ? replacement(lib, leaf)?.file : undefined,
    },
    factor: l.status === 'deprecated' ? OUTDATED : 1,
    fields: {
      title: words(l.title),
      keywords: words([l['x-raiz-keywords'] ?? []].flat().join(' ')),
      when: words(l['x-raiz-use-when']),
      description: words(l.description),
      name: words(path.posix.basename(leaf.file, '.md')),
      body: words(leaf.body),
    },
  };
}

function partItems(lib, source) {
  return (source.card?.parts ?? []).flatMap((p) => {
    const file = `${source.dir}/${p.file}`;
    if (!lib.all.has(file)) return [];
    const text = fs.readFileSync(path.join(lib.library, file), 'utf8');
    return [
      {
        result: { file, kind: 'part', title: source.card.title, about: p.about ?? 'Not read yet.', status: source.card.state },
        factor: 1,
        fields: { title: words(source.card.title), description: words(p.about), body: words(text) },
      },
    ];
  });
}

/** Rare words count more. Items that have more of the words come first. */
function rank(items, terms) {
  const found = items.map((item) => terms.map((t) => Object.entries(item.fields).reduce((sum, [name, list]) => sum + WEIGHT[name] * hits(list, t), 0)));
  const rarity = terms.map((_, i) => Math.log(1 + items.length / (1 + found.filter((f) => f[i]).length)));
  return items
    .map((item, n) => {
      const matched = found[n].filter(Boolean).length;
      const sum = found[n].reduce((s, value, i) => s + value * rarity[i], 0);
      return { ...item.result, score: sum * (matched / terms.length) ** 2 * item.factor };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || (a.file < b.file ? -1 : 1));
}

/** o: { root, drafts }. Returns { results, more, draftRoots, draftLeaves }. */
export function search(library, query, { root, drafts = false } = {}) {
  const all = [...new Set(words(query))];
  if (!all.length) throw new RaizError('Give at least one word to search.');
  const useful = all.filter((w) => !COMMON.has(w));
  const terms = useful.length ? useful : all;

  const lib = scan(library);
  const inScope = lib.roots.filter((r) => !root || r.id === root);
  if (root && !inScope.length) throw new RaizError(`There is no root "${root}".`, { fix: `Roots: ${lib.roots.map((r) => r.id).join(', ') || 'none'}.` });
  const roots = inScope.filter((r) => drafts || r.labels.status === 'stable');
  const leaves = roots.flatMap((r) => r.leaves);
  const open = leaves.filter((l) => drafts || ['stable', 'deprecated'].includes(l.labels.status));

  const leafResults = rank(open.map((l) => leafItem(lib, l)), terms);
  const partResults = rank(roots.flatMap((r) => r.sources.flatMap((s) => partItems(lib, s))), terms);
  const forParts = Math.min(LIMITS.search.parts, partResults.length);
  const shownLeaves = leafResults.slice(0, LIMITS.search.results - forParts);
  const results = [...shownLeaves, ...partResults.slice(0, LIMITS.search.results - shownLeaves.length)];
  return {
    results,
    more: leafResults.length + partResults.length - results.length,
    draftRoots: inScope.length - roots.length,
    draftLeaves: leaves.length - open.length,
  };
}
