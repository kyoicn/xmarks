import { describe, expect, it } from 'vitest';
import { emptyStore, upsert, getNew, markAnalyzed } from '../src/store';
import type { ParsedTweet } from '../src/types';

const tweet = (id: string): ParsedTweet => ({
  id,
  text: `tweet ${id}`,
  author: '@alice',
  author_name: 'Alice',
  created_at: '2026-01-01T00:00:00.000Z',
  url: `https://x.com/alice/status/${id}`,
  links: [],
  media: [],
  likes: 1,
  retweets: 0,
});

describe('store', () => {
  it('adds new bookmarks and dedupes on re-capture', () => {
    const store = emptyStore();
    expect(upsert(store, [tweet('1'), tweet('2')])).toBe(2);
    expect(upsert(store, [tweet('1'), tweet('2'), tweet('3')])).toBe(1);
    expect(Object.keys(store.bookmarks)).toHaveLength(3);
  });

  it('preserves analyzed state across re-captures', () => {
    const store = emptyStore();
    upsert(store, [tweet('1')]);
    markAnalyzed(store, new Map([['1', 'Rust']]));
    upsert(store, [{ ...tweet('1'), likes: 99 }]);
    expect(store.bookmarks['1'].analyzed).toBe(true);
    expect(store.bookmarks['1'].topics).toEqual(['Rust']);
    expect(store.bookmarks['1'].likes).toBe(99);
    expect(getNew(store)).toHaveLength(0);
  });
});
