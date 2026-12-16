// Put a source on the shelf: copy it, cut it, and make its card.
import fs from 'node:fs';
import path from 'node:path';
import { LIMITS, RaizError, readExactText, rename, requireName, sha256, tokens } from './util.mjs';
import { parseLabels } from './labels.mjs';
import { cut } from './cut.mjs';
import { saveCard } from './card.mjs';
import { transcript } from './video.mjs';

const text = (v) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

/** Data that scraping-detalhado writes at the top of the file. */
function headerData(content) {
  const { labels } = parseLabels(content.replace(/^\uFEFF/, ''));
  if (!text(labels.source_url)) return {};
  return {
    url: text(labels.final_url) ?? labels.source_url,
    title: text(labels.title),
    collected_at: text(labels.fetched_at),
    tool: `scraping-detalhado${labels.method ? ` (${labels.method})` : ''}`,
    state: labels.status === 'partial' ? 'partial' : 'complete',
    missing: Array.isArray(labels.missing) ? labels.missing : [],
  };
}

function place({ library, root, source, replaces }) {
  requireName(root, 'root');
  requireName(source, 'source');
  const rootDir = path.join(library, root);
  if (!fs.existsSync(path.join(rootDir, 'root.md'))) {
    throw new RaizError(`The root "${root}" has no root.md.`, { fix: `Write ${root}/root.md first, with status "draft".` });
  }
  const folder = path.join(rootDir, 'originals', source);
  if (fs.existsSync(folder)) {
    throw new RaizError(`The source "${source}" is already on the shelf. An original never changes.`, {
      file: folder,
      fix: `For a new version, use a new name (${source}-v2) and --replaces ${source}.`,
    });
  }
  if (replaces && !fs.existsSync(path.join(rootDir, 'originals', replaces, 'source.json'))) {
    throw new RaizError(`The old source "${replaces}" does not exist in this root.`);
  }
  return folder;
}

/** Make the folder under a temporary name, so that an interruption does not leave half a source. */
function build(folder, fill) {
  const temp = path.join(path.dirname(folder), `.tmp-${process.pid}-${path.basename(folder)}`);
  fs.rmSync(temp, { recursive: true, force: true });
  fs.mkdirSync(temp, { recursive: true });
  try {
    fill(temp);
    rename(temp, folder);
  } catch (e) {
    fs.rmSync(temp, { recursive: true, force: true });
    throw e;
  }
}

function card(o, found, rest) {
  const now = new Date().toISOString();
  return {
    kind: o.kind ?? found.kind ?? 'text',
    title: o.title ?? found.title ?? o.source,
    url: o.url ?? found.url ?? null,
    author: o.author ?? found.author ?? null,
    published: o.published ?? found.published ?? null,
    collected_at: found.collected_at ?? now,
    shelved_at: now,
    tool: o.tool ?? found.tool ?? null,
    state: o.state ?? found.state ?? 'complete',
    missing: o.missing?.length ? o.missing : (found.missing ?? []),
    reason: null,
    replaces: o.replaces ?? null,
    downloads: [],
    original: null,
    parts: [],
    ...rest,
  };
}

/**
 * o: { library, root, source, file | video, downloads, kind, title, url, author, published, tool, state, missing, replaces }
 */
export function shelve(o) {
  const folder = place(o);
  let bytes, content, found;
  const downloads = [...(o.downloads ?? [])];
  if (o.video) {
    const made = transcript(readExactText(o.video).text);
    if (!made) throw new RaizError('The video file has no scene.', { file: o.video, fix: 'Give the manifest.xml of video-learn.' });
    content = made.text;
    bytes = Buffer.from(content);
    found = { ...made.meta, kind: 'video', tool: 'video-learn' };
    downloads.unshift(o.video);
  } else {
    ({ bytes, text: content } = readExactText(o.file));
    found = headerData(content);
    if (found.url) found.kind = /\.pdf($|[?#])|arxiv\.org\/pdf\//i.test(found.url) ? 'pdf' : 'web';
  }
  if (new Set(downloads.map((d) => path.basename(d).toLowerCase())).size !== downloads.length) {
    throw new RaizError('Two downloaded files have the same name.', { fix: 'Rename one of them.' });
  }
  const { parts, oversize } = cut(content, LIMITS.part.tokens);
  if (sha256(Buffer.from(parts.join(''))) !== sha256(bytes)) throw new Error('The joined parts are different from the original. Nothing was saved.');

  build(folder, (temp) => {
    fs.mkdirSync(path.join(temp, '.store'));
    fs.mkdirSync(path.join(temp, 'parts'));
    fs.writeFileSync(path.join(temp, '.store/original.md'), bytes);
    const stored = downloads.map((d) => {
      const name = `.store/${path.basename(d) === 'original.md' ? 'download-original.md' : path.basename(d)}`;
      fs.copyFileSync(d, path.join(temp, name));
      const data = fs.readFileSync(path.join(temp, name));
      return { file: name, sha256: sha256(data), bytes: data.length };
    });
    const list = parts.map((p, i) => {
      const file = `parts/${String(i + 1).padStart(3, '0')}.md`;
      fs.writeFileSync(path.join(temp, file), p);
      return { file, sha256: sha256(Buffer.from(p)), tokens: tokens(p), about: null, left_out: null };
    });
    const original = { file: '.store/original.md', sha256: sha256(bytes), bytes: bytes.length, tokens: tokens(content) };
    saveCard(temp, card(o, found, { downloads: stored, original, parts: list }));
  });
  return { folder, parts: parts.length, tokens: tokens(content), oversize: oversize.map((i) => i + 1) };
}

/** A source that could not be collected also gets a card. */
export function shelveFailure(o) {
  if (!text(o.reason)) throw new RaizError('Give the reason why the source was not collected.');
  const folder = place(o);
  build(folder, (temp) => saveCard(temp, card(o, {}, { state: 'not-collected', reason: o.reason, collected_at: null })));
  return { folder, parts: 0, tokens: 0, oversize: [] };
}
