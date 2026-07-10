import fs from 'node:fs';
import { paths, ensureDirs } from './config';
import type { Bookmark, ParsedTweet, Store } from './types';

export function emptyStore(): Store {
  return { version: 1, updated_at: new Date().toISOString(), bookmarks: {} };
}

export function loadStore(file: string = paths.store): Store {
  if (!fs.existsSync(file)) return emptyStore();
  const store = JSON.parse(fs.readFileSync(file, 'utf8')) as Store;
  if (store.version !== 1 || typeof store.bookmarks !== 'object') {
    throw new Error(`Unrecognized store format in ${file}`);
  }
  return store;
}

export function saveStore(store: Store, file: string = paths.store): void {
  ensureDirs();
  store.updated_at = new Date().toISOString();
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2));
  fs.renameSync(tmp, file);
}

/**
 * Merge captured tweets into the store. New ids are added as unanalyzed
 * bookmarks; existing ids keep captured_at/analyzed/topics and only refresh
 * volatile fields (text, counts). Returns the number of newly added bookmarks.
 */
export function upsert(store: Store, tweets: ParsedTweet[]): number {
  let added = 0;
  const now = new Date().toISOString();
  for (const t of tweets) {
    const existing = store.bookmarks[t.id];
    if (existing) {
      existing.text = t.text;
      existing.likes = t.likes;
      existing.retweets = t.retweets;
    } else {
      store.bookmarks[t.id] = { ...t, captured_at: now, analyzed: false, topics: [] };
      added++;
    }
  }
  return added;
}

export function getNew(store: Store): Bookmark[] {
  return Object.values(store.bookmarks).filter((b) => !b.analyzed);
}

export function getAll(store: Store): Bookmark[] {
  return Object.values(store.bookmarks).sort((a, b) =>
    (b.created_at || b.captured_at).localeCompare(a.created_at || a.captured_at),
  );
}

/** Mark bookmarks analyzed, attaching the topic each was clustered under. */
export function markAnalyzed(store: Store, topicsById: Map<string, string>): void {
  for (const [id, topic] of topicsById) {
    const b = store.bookmarks[id];
    if (!b) continue;
    b.analyzed = true;
    if (topic && !b.topics.includes(topic)) b.topics.push(topic);
  }
}
