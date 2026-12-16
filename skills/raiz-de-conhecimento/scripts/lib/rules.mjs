// Rules for the text of a leaf and the card of a root. Returns problems. Changes nothing.
import fs from 'node:fs';
import path from 'node:path';
import { LIMITS, isName, sha256, tokens } from './util.mjs';
import { allLeaves, branchList, sourceList } from './library.mjs';
import { footnotes, links, replaceLinks, resolveLink, sections, wikiLinks } from './markdown.mjs';

const DATE = /^\d{4}-\d\d-\d\d(T\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d))?$/;
const CLOCK_TOLERANCE = 5 * 60000;
const ONE_LINE = 'Each label is on one line and its value is JSON.';

export const time = (v) => (typeof v === 'string' && DATE.test(v) ? Date.parse(v) : NaN);
export const isActor = (v) => typeof v === 'string' && /^([a-z]+:\S+|[^\s/:]+\/\S+)$/.test(v);
const isText = (v) => typeof v === 'string' && v.trim() !== '' && !/[\r\n]/.test(v);
const problem = (code, message, fix) => ({ level: 'error', code, message, fix });

/** Links go to files that exist in the library and that an AI can read. */
function linkProblems(lib, file, body) {
  const out = wikiLinks(body).map((w) => problem('link', `${w} is not a link.`, 'Use [text](file.md).'));
  for (const { target } of links(body)) {
    const to = resolveLink(file, target);
    if (to.kind === 'web') continue;
    if (to.kind === 'outside') {
      out.push(problem('link', `The link "${target}" goes out of the library.`, 'Copy the material into the library, or write the name without a link.'));
    } else if (to.path.split('/').some((p) => p.startsWith('.'))) {
      out.push(problem('link', `The link "${target}" goes to a hidden folder.`, 'Link to the file in "parts".'));
    } else if (!lib.all.has(to.path)) {
      out.push(problem('link', `The link "${target}" goes to a file that does not exist.`, 'Correct the path. Capital letters count.'));
    }
  }
  return out;
}

/** The fingerprint of the content that was confirmed. Spaces and link targets do not count. */
export function contentHash(leaf) {
  const l = leaf.labels;
  const squeeze = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
  const sources = sourceList(leaf).flatMap((s) => [s?.id, s?.['x-raiz-quote']]);
  const content = [l.title, l.description, l['x-raiz-use-when'], ...sources, replaceLinks(leaf.body, () => '')];
  return sha256(JSON.stringify(content.map(squeeze))).slice(0, 16);
}

/** The confirmations that are still valid: not older than the content, and for this exact content. */
export function validConfirmations(leaf) {
  const written = time(leaf.labels.generated?.at);
  const hash = contentHash(leaf);
  return [leaf.labels.verified ?? []].flat().filter((v) => isActor(v?.by) && time(v.at) >= written && v['x-raiz-content'] === hash);
}

/** Follow superseded_by to the leaf that is current. null if the chain is broken. */
export function replacement(lib, leaf) {
  const seen = new Set();
  let here = leaf;
  while (here?.labels.status === 'deprecated') {
    if (seen.has(here.file) || typeof here.labels.superseded_by !== 'string') return null;
    seen.add(here.file);
    const to = resolveLink(here.file, here.labels.superseded_by).path;
    here = allLeaves(lib).find((l) => l.file === to);
  }
  return here?.labels.status === 'stable' && validConfirmations(here).length ? here : null;
}

function labelProblems(leaf, root, now) {
  const l = leaf.labels;
  const out = leaf.errors.map((e) => problem('label', e, ONE_LINE));
  if (leaf.end < 0) return out;
  const need = (ok, name, fix) => ok || out.push(problem('label', `The label "${name}" is missing or not valid.`, fix));
  need(l.type === 'Leaf', 'type', 'Use "Leaf".');
  for (const name of ['title', 'description', 'x-raiz-use-when']) need(isText(l[name]), name, 'Use one line of text.');
  need(['draft', 'stable', 'deprecated'].includes(l.status), 'status', 'Use "draft", "stable" or "deprecated".');

  const branches = branchList(root).map((b) => b?.id);
  need(branches.includes(l['x-raiz-branch']), 'x-raiz-branch', `Use a branch of root.md: ${branches.join(', ') || 'none is there yet'}.`);

  const made = time(l.generated?.at);
  need(isActor(l.generated?.by) && !Number.isNaN(made), 'generated', 'Use {"by":"claude-code/<model>","at":"2026-12-15T18:00:00Z"}.');
  if (made > now + CLOCK_TOLERANCE) out.push(problem('label', 'The date in "generated" is in the future.', 'Use the current time in UTC.'));

  const words = l['x-raiz-keywords'];
  if (words !== undefined) need(Array.isArray(words) && words.every(isText), 'x-raiz-keywords', 'Use a list of words.');
  if (l.stale_after !== undefined) need(!Number.isNaN(time(l.stale_after)), 'stale_after', 'Use a date, for example "2027-06-30", or remove the label.');
  const c = l['x-raiz-conflict'];
  if (c !== undefined) need(c?.state === 'pending' && isText(c.note), 'x-raiz-conflict', 'Use {"state":"pending","note":"..."}. Remove the label after the decision.');
  if (l.superseded_by !== undefined) need(l.status === 'deprecated', 'superseded_by', 'Use it only with the status "deprecated".');
  return out;
}

function quoteProblem(lib, leaf, s) {
  const to = typeof s.resource === 'string' ? resolveLink(leaf.file, s.resource) : {};
  const isPart = to.kind === 'inside' && /^[^/]+\/originals\/[^/]+\/parts\/\d+\.md$/.test(to.path) && lib.all.has(to.path);
  if (!isPart) return problem('quote', `The source "${s.id}" does not point to a part that exists.`, 'Example: "../originals/<source>/parts/001.md".');
  const quote = s['x-raiz-quote'];
  if (typeof quote !== 'string' || quote.trim().length < LIMITS.quote.minCharacters) {
    return problem('quote', `The quote of "${s.id}" is missing or too short.`, `Copy at least ${LIMITS.quote.minCharacters} characters from the part.`);
  }
  if (fs.readFileSync(path.join(lib.library, to.path), 'utf8').includes(quote)) return null;
  return problem('quote', `The quote of "${s.id}" is not in ${to.path}.`, 'Copy the exact characters from the part.');
}

function sourceProblems(lib, leaf) {
  const out = [];
  const ids = new Set();
  const sources = sourceList(leaf);
  if (!sources.length) out.push(problem('label', 'The leaf has no source.', 'Add "sources" with id, resource, title and x-raiz-quote.'));
  for (const s of sources) {
    if (!isText(s?.id) || /[\s\]]/.test(s.id) || ids.has(s.id)) {
      out.push(problem('label', `The source id "${s?.id}" is missing, repeated or has spaces.`, 'Use a short id, different for each source.'));
      continue;
    }
    ids.add(s.id);
    const bad = quoteProblem(lib, leaf, s);
    if (bad) out.push(bad);
  }
  const { defined, used } = footnotes(leaf.body);
  for (const id of ids) {
    if (used.has(id) && defined.has(id)) continue;
    out.push(problem('footnote', `The source "${id}" has no complete footnote.`, `Put [^${id}] after the claim and "[^${id}]: title" at the end.`));
  }
  for (const id of new Set([...defined, ...used])) {
    if (!ids.has(id)) out.push(problem('footnote', `The footnote "${id}" has no source.`, 'Add it to "sources" or remove the footnote.'));
  }
  return out;
}

export function leafProblems(lib, leaf, now = Date.now()) {
  const root = lib.roots.find((r) => r.id === leaf.root);
  const out = labelProblems(leaf, root, now);
  if (leaf.end < 0) return out;
  out.push(...sourceProblems(lib, leaf), ...linkProblems(lib, leaf.file, leaf.body));
  const body = sections(leaf.body);
  for (const name of ['Rule', 'Why', 'Limits']) {
    if (!body.get(name)) out.push(problem('section', `The section "# ${name}" is missing or empty.`, 'Write it. If the source says nothing about it, say so.'));
  }
  const lines = leaf.lines.length;
  const size = tokens(leaf.text);
  const max = LIMITS.leaf;
  if (lines > max.lines || size > max.tokens) {
    out.push(problem('size', `The leaf has ${lines} lines and about ${size} tokens. Limit: ${max.lines} lines, ${max.tokens} tokens.`, 'Look for a second idea and split the leaf. Do not remove necessary content.'));
  }
  return out;
}

export function rootProblems(lib, root) {
  const l = root.labels;
  const out = root.errors.map((e) => problem('label', e, ONE_LINE));
  const need = (ok, name, fix) => ok || out.push(problem('label', `The label "${name}" is missing or not valid.`, fix));
  need(l.type === 'Root', 'type', 'Use "Root".');
  for (const name of ['title', 'description', 'x-raiz-use-when']) need(isText(l[name]), name, 'Use one line of text.');
  need(['draft', 'stable'].includes(l.status), 'status', 'Use "draft" or "stable".');
  const b = l['x-raiz-branches'];
  const good =
    Array.isArray(b) && b.every((x) => isName(x?.id ?? '') && isText(x.title) && isText(x.description)) && new Set(b.map((x) => x.id)).size === b.length;
  need(good, 'x-raiz-branches', 'Use [{"id":"write-files","title":"Write files","description":"..."}]. Use [] before the first leaf.');
  return [...out, ...linkProblems(lib, root.file, root.body)];
}
