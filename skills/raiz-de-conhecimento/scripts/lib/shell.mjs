// Reads the text of a shell command. It answers one question: can this command damage the inbox?
// It finds usual commands. It cannot find a delete that is hidden in a separate program file.
import os from 'node:os';
import path from 'node:path';

const REMOVES = new RegExp(
  '(?<![\\w\\-./])(rm|rmdir|rd|del|erase|unlink|remove-item|ri|mv|move|move-item|mi|ren|rename|rename-item|rni|rimraf|shred|truncate|clear-content|robocopy)(?![\\w\\-.])' +
    '|/bin/(rm|mv|rmdir|unlink)\\b|rmtree|rmsync|rmdirsync|unlinksync|renamesync|fs\\.(rm|rename)|os\\.(remove|rename)|shutil\\.move|\\s-delete\\b',
);
const MOVES = /(?<![\w\-./])(mv|move|move-item|mi)(?![\w\-.])/;
const GOES_TO = /^\s*(cd|pushd|chdir|set-location|push-location|sl)\s+(.+?)\s*$/i;
const HOME = /^~(?=\/|$)|\$\{?home\}?|\$\{?userprofile\}?|\$env:userprofile|%userprofile%/g;

/** One form for all paths: "/" between folders, lowercase, /d/x as d:/x. */
export function simplePath(text, home = os.homedir()) {
  const user = home.replaceAll('\\', '/').toLowerCase();
  const p = text.replaceAll('\\', '/').toLowerCase().replace(HOME, user);
  return p.replace(/^\/([a-z])(?=\/|$)/, '$1:');
}

function resolve(base, text, home) {
  const p = simplePath(text, home);
  const full = /^([a-z]:|\/)/.test(p) ? p : `${base}/${p}`;
  const drive = /^[a-z]:/.exec(full)?.[0] ?? '';
  const rest = path.posix.normalize(`/${full.slice(drive.length)}`);
  return (drive + rest).replace(/\/+$/, '');
}

/** True if the path, which can have * and ?, is the target or a folder above it. */
function covers(pattern, target) {
  const [a, b] = [pattern.split('/'), target.split('/')];
  if (a.length > b.length) return false;
  return a.every((piece, i) => {
    if (!/[*?]/.test(piece)) return piece === b[i];
    const rule = piece.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*+/g, '.*').replace(/\?/g, '.');
    return new RegExp(`^${rule}$`).test(b[i]);
  });
}

/** Text between quotes stays complete. The pieces in the quotes are also tested, for code in one line. */
function words(segment) {
  const quoted = [...segment.matchAll(/"([^"]*)"|'([^']*)'/g)].map((m) => m[1] ?? m[2]);
  const inner = quoted.flatMap((q) => [...q.matchAll(/'([^']*)'/g)].map((m) => m[1]));
  const bare = segment.replace(/"[^"]*"|'[^']*'/g, (q) => (/\s/.test(q) ? ' ' : q)).split(/[\s"'()[\]{},;=<>]+/);
  const deep = quoted.filter((q) => /[('"]/.test(q)).flatMap((q) => q.split(/[\s"'()[\]{},;=<>]+/));
  return [...quoted, ...inner, ...bare, ...deep].filter(Boolean);
}

/** The place that receives a moved file: -Destination, or the last word. */
function destination(segment) {
  const piece = `"[^"]+"|'[^']+'|[^\\s"']+`;
  const found = new RegExp(`\\s-destination\\s+(${piece})`, 'i').exec(segment) ?? new RegExp(`(${piece})\\s*$`).exec(segment);
  return found?.[1].replace(/^["']|["']$/g, '');
}

/** home is only for the tests. */
export function harmsInbox(command, cwd, library, home) {
  const inbox = `${resolve('', library, home)}/.inbox`;
  let base = resolve('', cwd ?? '', home);
  for (const segment of command.split(/&&|\|\||[;|\n&]/)) {
    const low = segment.toLowerCase();
    const list = words(segment);
    const at = (w) => (base === null ? null : resolve(base, w, home));
    for (const w of list) {
      if (!/\.inbox(?![\w-])/i.test(w)) continue;
      // A folder that we cannot know, for example "$LIB/.inbox", counts as the library.
      if (base === null || /[$%`]/.test(simplePath(w, home))) return true;
      const full = at(w);
      if (full === inbox || full.startsWith(`${inbox}/`)) return true;
    }
    const goes = GOES_TO.exec(segment.replace(/\s\/d\s/i, ' '));
    if (goes) {
      const to = goes[2].replace(/^["']|["']$/g, '');
      base = /[$%`]/.test(simplePath(to, home)) ? null : resolve(base ?? '', to, home);
      continue;
    }
    if (base === null) continue;
    if ((base === inbox || base.startsWith(`${inbox}/`)) && segment.trim() && !/raiz\.mjs/.test(low)) return true;
    if (/\bgit\b/.test(low) && /\bclean\b|\bstash\b.*(\s-u|\s-a|--include-untracked|--all)/.test(low)) {
      const where = /\s-C\s+("[^"]+"|'[^']+'|\S+)/.exec(segment)?.[1].replace(/^["']|["']$/g, '');
      const repo = where ? at(where) : base;
      if (covers(repo, inbox) || repo.startsWith(inbox.slice(0, -'/.inbox'.length))) return true;
    }
    if (!REMOVES.test(low) || /raiz\.mjs/.test(low)) continue;
    const receives = MOVES.test(low) ? destination(segment) : undefined;
    const targets = list.filter((w) => w !== receives);
    if (targets.some((w) => covers(at(w), inbox))) return true;
  }
  return false;
}
