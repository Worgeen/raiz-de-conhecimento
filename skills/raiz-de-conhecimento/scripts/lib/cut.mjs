// Cut a text into parts. The joined parts are always identical to the text.
// Cuts happen only before a heading or after an empty line, never in a table.
// A code block is cut only if it is larger than two parts: some pages arrive as one code block.

const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const HEADING = /^ {0,3}(#{1,6})(\s|$)/;
const INDENTED = /^( {4}|\t)/;
const LIST = /^\s*([-*+]|\d+[.)])\s/;

const size = (text) => text.length / 4;

/** For each line: the index of the last line of a protected area that starts there. */
function protectedEnds(lines) {
  const bare = lines.map((l) => l.replace(/\r?\n$/, ''));
  const ends = new Map();
  let i = 0;
  if (bare[0]?.replace('\uFEFF', '') === '---') {
    const close = bare.findIndex((l, n) => n > 0 && n < 100 && l === '---');
    if (close > 0) ends.set(0, (i = close));
  }
  for (; i < bare.length; i++) {
    let close = -1;
    const fence = FENCE.exec(bare[i]);
    const html = /^\s*<(table|pre)[\s>]/i.exec(bare[i]);
    if (fence && !(fence[1][0] === '`' && fence[2].includes('`'))) {
      close = bare.findIndex((l, n) => {
        const m = n > i && FENCE.exec(l);
        return m && m[1][0] === fence[1][0] && m[1].length >= fence[1].length && !m[2].trim();
      });
    } else if (html) {
      const tag = new RegExp(`</${html[1]}>`, 'i');
      close = bare.findIndex((l, n) => n >= i && tag.test(l));
    }
    if (close >= 0) {
      ends.set(i, close);
      i = close;
    }
  }
  return ends;
}

/** Split into the smallest pieces that a part can contain. */
function blocks(text, target) {
  const lines = text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const ends = protectedEnds(lines);
  const out = [];
  let current = null;
  let last = '';
  const open = (level = 0) => (current = { text: '', level, content: false, soft: [] });
  const close = () => {
    if (current?.text) out.push(current);
    open();
  };
  open();
  for (let i = 0; i < lines.length; i++) {
    const heading = HEADING.exec(lines[i]);
    if (ends.has(i)) {
      const area = lines.slice(i, ends.get(i) + 1);
      const large = size(area.join('')) > 2 * target && !/^\s*<table/i.test(area[0]);
      for (const [n, line] of area.entries()) {
        current.text += line;
        if (large && !line.trim() && area[n + 1]?.trim()) current.soft.push(current.text.length);
      }
      current.content = true;
      i = ends.get(i);
      continue;
    }
    if (heading) {
      // Headings that follow each other stay together with the text after them.
      if (current.content) close();
      if (!current.level) current.level = heading[1].length;
      current.text += lines[i];
      continue;
    }
    current.text += lines[i];
    if (lines[i].trim()) {
      current.content = true;
      current.list ||= LIST.test(lines[i]);
      last = lines[i];
      continue;
    }
    let next = i + 1;
    while (next < lines.length && !lines[next].trim()) current.text += lines[(i = next++)];
    if (!current.content) continue;
    // An indented line after an empty line can continue a code block or a list. After a normal paragraph it cannot.
    const continues = next < lines.length && INDENTED.test(lines[next]) && (INDENTED.test(last) || current.list);
    if (continues) current.soft.push(current.text.length);
    else close();
  }
  close();
  return out;
}

function splitSoft(block, target) {
  if (size(block.text) <= target || !block.soft.length) return [block];
  const cuts = [0, ...block.soft, block.text.length];
  return cuts.slice(1).map((end, i) => ({ text: block.text.slice(cuts[i], end), level: i ? 0 : block.level }));
}

/** Returns { parts, oversize }. oversize lists the parts above the target. */
export function cut(text, target) {
  const parts = [];
  let current = '';
  for (const block of blocks(text, target).flatMap((b) => splitSoft(b, target))) {
    const full = size(current) + size(block.text) > target;
    const newChapter = block.level > 0 && block.level <= 2 && size(current) > target / 2;
    if (current && (full || newChapter)) {
      parts.push(current);
      current = '';
    }
    current += block.text;
  }
  if (current) parts.push(current);
  return { parts, oversize: parts.flatMap((p, i) => (size(p) > target ? [i] : [])) };
}
