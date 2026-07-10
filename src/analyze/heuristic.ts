import type { Bookmark, Cluster } from '../types';

function domainOf(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

/**
 * No-API grouping: bucket by first link domain, else first hashtag, else
 * author. Crude but free — `analyze --llm` replaces this with real topics.
 */
export function clusterHeuristic(items: Bookmark[]): Cluster[] {
  const groups = new Map<string, string[]>();
  for (const b of items) {
    const domain = b.links[0] ? domainOf(b.links[0]) : null;
    const hashtag = b.text.match(/#\w+/)?.[0] ?? null;
    const key = domain ?? hashtag ?? b.author ?? 'misc';
    const bucket = groups.get(key);
    if (bucket) bucket.push(b.id);
    else groups.set(key, [b.id]);
  }
  return [...groups.entries()]
    .sort((a, b) => b[1].length - a[1].length)
    .map(([topic, ids]) => ({
      topic,
      tweet_ids: ids,
      summary: `${ids.length} bookmark${ids.length === 1 ? '' : 's'} related to ${topic}`,
    }));
}
