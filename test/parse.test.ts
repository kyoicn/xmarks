import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseGraphql } from '../src/capture/parse';

const fixture = JSON.parse(
  readFileSync(new URL('../fixtures/bookmarks.sample.json', import.meta.url), 'utf8'),
);

describe('parseGraphql', () => {
  it('extracts every tweet from a Bookmarks GraphQL response', () => {
    const tweets = parseGraphql(fixture);
    expect(tweets).toHaveLength(2);

    const first = tweets.find((t) => t.id === '111')!;
    expect(first.author).toBe('@alice');
    expect(first.author_name).toBe('Alice');
    expect(first.text).toContain('Rust async');
    expect(first.created_at).toBe('2018-10-10T20:19:24.000Z');
    expect(first.url).toBe('https://x.com/alice/status/111');
    expect(first.links).toEqual(['https://blog.example.com/rust-async']);
    expect(first.likes).toBe(42);
    expect(first.retweets).toBe(7);
  });

  it('unwraps TweetWithVisibilityResults and reads core-style user fields', () => {
    const second = parseGraphql(fixture).find((t) => t.id === '222')!;
    expect(second.author).toBe('@bob');
    expect(second.media).toEqual(['https://pbs.twimg.com/media/xyz.jpg']);
  });

  it('dedupes tweets that appear multiple times in one payload', () => {
    const doubled = { a: fixture, b: fixture };
    expect(parseGraphql(doubled)).toHaveLength(2);
  });

  it('returns [] for payloads with no tweets', () => {
    expect(parseGraphql({ data: { viewer: {} } })).toEqual([]);
  });
});
