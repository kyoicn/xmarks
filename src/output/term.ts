import type { Bookmark } from '../types';

const tty = process.stdout.isTTY;
const style = (code: string, str: string) => (tty ? `\x1b[${code}m${str}\x1b[0m` : str);
const dim = (t: string) => style('2', t);
const bold = (t: string) => style('1', t);
const cyan = (t: string) => style('36', t);
const yellow = (t: string) => style('33', t);
const magenta = (t: string) => style('35', t);

function oneLine(text: string, max = 240): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max)}…` : t;
}

/**
 * Render one bookmark as a short block:
 *
 *   2026-07-05  @alice (Alice)  ♥ 42 ↻ 7  Rust async  NEW
 *     Great thread on Rust async #rustlang https://t.co/abc
 *     https://x.com/alice/status/111
 *     ↗ https://blog.example.com/rust-async
 */
export function formatBookmark(b: Bookmark): string {
  const date = (b.created_at || b.captured_at).slice(0, 10);
  const who = b.author
    ? `${b.author}${b.author_name ? ` (${b.author_name})` : ''}`
    : b.author_name || 'unknown';

  const head = [dim(date), bold(cyan(who)), dim(`♥ ${b.likes} ↻ ${b.retweets}`)];
  if (b.topics.length > 0) head.push(magenta(b.topics.join(' · ')));
  if (!b.analyzed) head.push(yellow('NEW'));

  const lines = [head.join('  '), `  ${oneLine(b.text)}`, dim(`  ${b.url}`)];
  for (const link of b.links.slice(0, 2)) lines.push(dim(`  ↗ ${link}`));
  if (b.media.length > 0) {
    lines.push(dim(`  ▣ ${b.media.length} media attachment${b.media.length === 1 ? '' : 's'}`));
  }
  return lines.join('\n');
}
