// Confirm leaves and roots, and connect an outdated leaf to its replacement.
import path from 'node:path';
import { RaizError, writeFile } from './util.mjs';
import { setLabels } from './labels.mjs';
import { allLeaves, findLeaf, scan } from './library.mjs';
import { links, relativeLink, resolveLink } from './markdown.mjs';
import { contentHash, isActor, leafProblems, time, validConfirmations } from './rules.mjs';
import { check } from './check.mjs';
import { refreshMaps } from './maps.mjs';

function requireActor(by) {
  if (isActor(by)) return;
  throw new RaizError(`"${by ?? ''}" is not a valid name.`, { fix: 'Use claude-code/<model> for an AI. Use human:<name> only if the person really confirmed it.' });
}

/** Marks leaves as confirmed by someone who compared them with the source. All of them or none. */
export function verify(library, files, by) {
  requireActor(by);
  const lib = scan(library);
  const now = Date.now();
  const ready = files.map((given) => {
    const leaf = findLeaf(lib, given);
    if (leaf.labels.status === 'deprecated') {
      throw new RaizError('An outdated leaf cannot be confirmed.', { file: leaf.file, fix: 'Confirm the leaf that replaces it.' });
    }
    const [bad] = leafProblems(lib, leaf, now);
    if (bad) throw new RaizError(bad.message, { file: leaf.file, fix: bad.fix });
    const at = new Date(Math.max(now, time(leaf.labels.generated.at))).toISOString();
    const others = validConfirmations(leaf).filter((v) => v.by !== by);
    const verified = [...others, { by, at, 'x-raiz-content': contentHash(leaf) }];
    return { file: leaf.file, text: setLabels(leaf.text, { verified, status: 'stable' }) };
  });
  for (const { file, text } of ready) writeFile(path.join(library, file), text);
  return ready.map((r) => r.file);
}

/** A root becomes stable only when the gate has no errors. The gate includes the result of the blind test. */
export function verifyRoot(library, id, by) {
  requireActor(by);
  refreshMaps(library);
  const errors = check(library, { root: id, gate: true }).filter((i) => i.level === 'error');
  if (errors.length) {
    throw new RaizError(`The root has ${errors.length} problem(s), so it stays a draft. First: ${errors[0].message}`, { file: errors[0].file, fix: `Run: check --root ${id} --gate` });
  }
  const root = scan(library).roots.find((r) => r.id === id);
  writeFile(path.join(library, root.file), setLabels(root.text, { verified: [{ by, at: new Date().toISOString() }], status: 'stable' }));
}

/** The old leaf stays in its place and points to the new one. */
export function retire(library, oldFile, newFile) {
  const lib = scan(library);
  const old = findLeaf(lib, oldFile);
  const current = findLeaf(lib, newFile);
  if (old === current) throw new RaizError('The two paths are the same leaf.', { file: old.file });
  if (current.labels.status !== 'stable' || !validConfirmations(current).length) {
    throw new RaizError('The replacement is not confirmed. Newer does not mean confirmed.', { file: current.file, fix: 'Compare it with the source, then run "verify".' });
  }
  writeFile(path.join(library, old.file), setLabels(old.text, { status: 'deprecated', superseded_by: relativeLink(old.file, current.file) }));
  const citedBy = allLeaves(lib)
    .filter((l) => l !== old && l !== current && links(l.body).some((x) => resolveLink(l.file, x.target).path === old.file))
    .map((l) => l.file);
  return { old: old.file, current: current.file, citedBy };
}
