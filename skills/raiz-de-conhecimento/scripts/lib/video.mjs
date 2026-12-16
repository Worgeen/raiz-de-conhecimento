// Turn the manifest.xml of video-learn into a transcript. No word is changed.

const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s) =>
  s.replace(/&(?:#x([\da-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi, (_, hex, dec, name) =>
    name ? ENTITY[name.toLowerCase()] : String.fromCodePoint(hex ? parseInt(hex, 16) : Number(dec)),
  );

const attributes = (tag) => Object.fromEntries([...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map((m) => [m[1], decode(m[2])]));
const inner = (xml, name) => {
  const m = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(xml);
  return m ? decode(m[1]).trim() : '';
};

function clock(value) {
  const s = Math.floor(parseFloat(value) || 0);
  const two = (n) => String(n).padStart(2, '0');
  return `${s >= 3600 ? `${two(Math.floor(s / 3600))}:` : ''}${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}`;
}

/** Returns { text, meta } or null if the file has no scenes. */
export function transcript(xml) {
  const scenes = [...xml.matchAll(/<scene\b([^>]*)>([\s\S]*?)<\/scene>/g)];
  if (!scenes.length) return null;
  const video = attributes(/<video\b([^>]*)>/.exec(xml)?.[1] ?? '');
  const source = attributes(/<source\b([^>]*)\/>/.exec(xml)?.[1] ?? '');
  const title = source.title || video.file || 'Video';
  const description = inner(xml.slice(0, scenes[0].index), 'description');
  const out = [`# ${title}`];
  if (description) out.push('## Description', description);
  for (const [, tag, content] of scenes) {
    const a = attributes(tag);
    const speech = inner(content, 'speech');
    const screen = inner(content, 'ocr');
    out.push(`## [${clock(a.start)}] Scene ${a.id}`);
    if (speech) out.push(`Speech: ${speech}`);
    if (screen) out.push(`Screen: ${screen}`);
  }
  const d = /^(\d{4})(\d{2})(\d{2})$/.exec(source.upload_date ?? '');
  return {
    text: `${out.join('\n\n')}\n`,
    meta: { title, url: source.url, author: source.uploader, published: d ? `${d[1]}-${d[2]}-${d[3]}` : undefined },
  };
}
