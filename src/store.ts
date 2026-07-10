import fs from 'node:fs';
import path from 'node:path';
import type { Bookmark, ParsedTweet, Store } from './types';

export function emptyStore(): Store {
  return { version: 1, updated_at: new Date().toISOString(), bookmarks: {} };
}

export function loadStore(file: string): Store {
  if (!fs.existsSync(file)) return emptyStore();
  const store = JSON.parse(fs.readFileSync(file, 'utf8')) as Store;
  if (store.version !== 1 || typeof store.bookmarks !== 'object') {
    throw new Error(`Unrecognized store format in ${file}`);
  }
  // Early stores kept media as bare thumbnail URLs — normalize in place.
  for (const b of Object.values(store.bookmarks)) {
    b.media = (b.media ?? []).map((m) =>
      typeof m === 'string' ? { type: 'photo', thumb: m } : m,
    );
  }
  return store;
}

export function saveStore(store: Store, file: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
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
      // Refresh everything the tweet itself carries (so a --full rescan
      // backfills newly extracted fields); keep only our own bookkeeping.
      Object.assign(existing, t);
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

/**
 * Set the analyzed flag on specific bookmarks (used by `xmarks mark`, the
 * hand-off point for external analysis tools). Returns how many matched.
 */
export function setAnalyzed(store: Store, ids: string[], analyzed: boolean, topic?: string): number {
  let n = 0;
  for (const id of ids) {
    const b = store.bookmarks[id];
    if (!b) continue;
    b.analyzed = analyzed;
    if (topic && !b.topics.includes(topic)) b.topics.push(topic);
    n++;
  }
  return n;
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
