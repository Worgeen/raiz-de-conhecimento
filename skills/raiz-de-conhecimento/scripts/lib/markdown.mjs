// Read links, footnotes and sections of a Markdown text. Code is ignored.
import path from 'node:path';

const blank = (s) => s.replace(/[^\n]/g, ' ');

/** The same text with spaces in place of code. All positions stay the same. */
export function withoutCode(text) {
  let fence = null;
  const lines = text.split('\n').map((line) => {
    const m = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (m && m[1][0] === fence[0] && m[1].length >= fence.length && !m[2].trim()) fence = null;
      return blank(line);
    }
    if (m && !(m[1][0] === '`' && m[2].includes('`'))) {
      fence = m[1];
      return blank(line);
    }
    return line;
  });
  return lines.join('\n').replace(/(?<!`)(`+)(?!`)([\s\S]*?[^`])\1(?!`)/g, blank);
}

/** All link targets: [{ start, end, target }]. start and end are positions in the text. */
export function links(text) {
  const t = withoutCode(text);
  const found = [];
  const add = (index, raw) => {
    const angle = raw.startsWith('<') ? 1 : 0;
    const start = index + angle;
    const end = index + raw.length - angle;
    found.push({ start, end, target: t.slice(start, end) });
  };
  for (const m of t.matchAll(/\]\((\s*)(<[^>\n]*>|[^()\s]*(?:\([^()\s]*\)[^()\s]*)*)(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/g)) {
    add(m.index + 2 + m[1].length, m[2]);
  }
  for (const m of t.matchAll(/^ {0,3}\[(?!\^)[^\]\n]+\]:[ \t]*(\S+)/gm)) add(m.index + m[0].length - m[1].length, m[1]);
  return found.sort((a, b) => a.start - b.start);
}

export const wikiLinks = (text) => [...withoutCode(text).matchAll(/\[\[[^\]\n]+\]\]/g)].map((m) => m[0]);

/** Replace link targets. change(target) returns the new target, or the same one. */
export function replaceLinks(text, change) {
  let out = '';
  let last = 0;
  for (const { start, end, target } of links(text)) {
    out += text.slice(last, start) + change(target);
    last = end;
  }
  return out + text.slice(last);
}

export function footnotes(text) {
  const t = withoutCode(text);
  const defined = new Set([...t.matchAll(/^ {0,3}\[\^([^\]\s]+)\]:/gm)].map((m) => m[1]));
  const used = new Set([...t.matchAll(/\[\^([^\]\s]+)\](?!:)/g)].map((m) => m[1]));
  return { defined, used };
}

/** Text of each "# Heading" of level 1. Footnotes at the end do not count as text. */
export function sections(text) {
  const heads = [...withoutCode(text).matchAll(/^# +(.+?)\s*$/gm)];
  return new Map(
    heads.map((h, i) => {
      const content = text.slice(h.index + h[0].length, heads[i + 1]?.index);
      return [h[1], content.replace(/^ {0,3}\[\^[^\]]+\]:.*$/gm, '').trim()];
    }),
  );
}

/**
 * Where a link goes. from: the file with the link, as a path in the library.
 * kind: "web", "inside" (path is set) or "outside".
 */
export function resolveLink(from, target) {
  if (/^[a-z]:[\\/]|^file:|^\/\//i.test(target) || target.includes('\\')) return { kind: 'outside' };
  if (/^[a-z][a-z0-9+.-]*:/i.test(target)) return { kind: 'web' };
  let clean = target.replace(/[?#].*$/s, '');
  try {
    clean = decodeURIComponent(clean);
  } catch {
    return { kind: 'outside' };
  }
  if (!clean) return { kind: 'inside', path: from };
  const joined = clean.startsWith('/') ? clean.slice(1) : path.posix.join(path.posix.dirname(from), clean);
  const full = path.posix.normalize(joined);
  return full === '..' || full.startsWith('../') ? { kind: 'outside' } : { kind: 'inside', path: full };
}

export const relativeLink = (from, to) => encodeURI(path.posix.relative(path.posix.dirname(from), to));
