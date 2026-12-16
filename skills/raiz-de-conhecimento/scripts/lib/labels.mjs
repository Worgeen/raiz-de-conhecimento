// Labels at the top of a file. Each label is on one line and its value is JSON.
// JSON is also valid YAML, so other OKF tools can read the same file.

const LINE = /^([A-Za-z_][\w-]*):[ \t]*(.*)$/;

/** Returns { labels, errors, body, start, end }. Lines between start and end contain the labels. */
export function parseLabels(text) {
  const lines = text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const bare = (i) => lines[i]?.replace(/\r?\n$/, '');
  const result = { labels: {}, errors: [], body: text, lines, end: -1 };
  if (bare(0) !== '---') {
    result.errors.push('The file has no labels. The first line must be ---');
    return result;
  }
  const end = lines.findIndex((_, i) => i > 0 && bare(i) === '---');
  if (end < 0) {
    result.errors.push('The labels are not closed. Add a line with ---');
    return result;
  }
  for (let i = 1; i < end; i++) {
    const line = bare(i);
    if (!line.trim()) continue;
    const m = LINE.exec(line);
    if (!m) {
      result.errors.push(`line ${i + 1}: expected "label: value" on one line`);
      continue;
    }
    if (Object.hasOwn(result.labels, m[1])) {
      result.errors.push(`line ${i + 1}: "${m[1]}" is there two times`);
      continue;
    }
    try {
      result.labels[m[1]] = JSON.parse(m[2]);
    } catch {
      result.errors.push(`line ${i + 1}: the value of "${m[1]}" is not valid JSON. Put text in double quotes`);
    }
  }
  result.end = end;
  result.body = lines.slice(end + 1).join('');
  return result;
}

/** Change some labels. All other bytes of the file stay the same. undefined removes a label. */
export function setLabels(text, changes) {
  const { lines, end, errors } = parseLabels(text);
  if (end < 0) throw new Error(errors[0]);
  const eol = lines[0].endsWith('\r\n') ? '\r\n' : '\n';
  const left = new Map(Object.entries(changes));
  const head = [lines[0]];
  for (const line of lines.slice(1, end)) {
    const key = LINE.exec(line.replace(/\r?\n$/, ''))?.[1];
    if (!left.has(key)) {
      head.push(line);
      continue;
    }
    if (left.get(key) !== undefined) head.push(`${key}: ${JSON.stringify(left.get(key))}${eol}`);
    left.delete(key);
  }
  for (const [key, value] of left) if (value !== undefined) head.push(`${key}: ${JSON.stringify(value)}${eol}`);
  return head.join('') + lines.slice(end).join('');
}
