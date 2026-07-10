import fs from 'node:fs';
import path from 'node:path';
import type { Bookmark, Cluster } from '../types';

function line(b: Bookmark): string {
  const text = b.text.replace(/\s+/g, ' ').trim();
  const excerpt = text.length > 140 ? `${text.slice(0, 140)}…` : text;
  const who = b.author || b.author_name || 'unknown';
  return `- [${who}](${b.url}) — ${excerpt}`;
}

/** Write (or append to) today's digest in digestsDir. Returns the file path. */
export function writeDigest(
  clusters: Cluster[],
  byId: Map<string, Bookmark>,
  digestsDir: string,
): string {
  fs.mkdirSync(digestsDir, { recursive: true });
  const now = new Date();
  const date = now.toISOString().slice(0, 10);
  const file = path.join(digestsDir, `${date}.md`);
  const total = clusters.reduce((n, c) => n + c.tweet_ids.length, 0);

  const sections = clusters
    .map((c) => {
      const bullets = c.tweet_ids
        .map((id) => byId.get(id))
        .filter((b): b is Bookmark => Boolean(b))
        .map(line)
        .join('\n');
      return `## ${c.topic} (${c.tweet_ids.length})\n\n${c.summary}\n\n${bullets}`;
    })
    .join('\n\n');

  const runHeader = `_Run at ${now.toISOString().slice(11, 16)} UTC — ${total} new bookmark${total === 1 ? '' : 's'}_`;

  if (fs.existsSync(file)) {
    fs.appendFileSync(file, `\n\n---\n\n${runHeader}\n\n${sections}\n`);
  } else {
    fs.writeFileSync(file, `# Bookmarks digest — ${date}\n\n${runHeader}\n\n${sections}\n`);
  }
  return file;
}
