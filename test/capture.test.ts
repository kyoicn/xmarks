import { describe, expect, it } from 'vitest';
import {
  StopTracker,
  parseSince,
  trimToMax,
  KNOWN_STREAK_STOP,
  SINCE_STREAK_STOP,
} from '../src/capture/capture';
import type { ParsedTweet } from '../src/types';

const tweet = (id: string, created_at = '2026-07-01T00:00:00.000Z'): ParsedTweet => ({
  id,
  text: `tweet ${id}`,
  author: '@alice',
  author_name: 'Alice',
  created_at,
  url: `https://x.com/alice/status/${id}`,
  links: [],
  media: [],
  likes: 0,
  retweets: 0,
});

const feed = (tracker: StopTracker, tweets: ParsedTweet[]) => {
  tweets.forEach((t) => tracker.add(t));
};

describe('StopTracker', () => {
  it('stops after a long run of already-known bookmarks', () => {
    const known = new Set(Array.from({ length: 100 }, (_, i) => `k${i}`));
    const tracker = new StopTracker({ knownIds: known });
    feed(tracker, ['n1', 'n2'].map((id) => tweet(id)));
    expect(tracker.reason).toBeNull();
    feed(tracker, Array.from({ length: KNOWN_STREAK_STOP }, (_, i) => tweet(`k${i}`)));
    expect(tracker.reason).toBe('known');
  });

  it('resets the known streak when a new bookmark appears mid-run', () => {
    const known = new Set(Array.from({ length: 100 }, (_, i) => `k${i}`));
    const tracker = new StopTracker({ knownIds: known });
    feed(tracker, Array.from({ length: KNOWN_STREAK_STOP - 1 }, (_, i) => tweet(`k${i}`)));
    feed(tracker, [tweet('fresh')]);
    feed(tracker, Array.from({ length: KNOWN_STREAK_STOP - 1 }, (_, i) => tweet(`k${50 + (i % 50)}`)));
    expect(tracker.reason).toBeNull();
  });

  it('never stops on known bookmarks when --full is set', () => {
    const known = new Set(Array.from({ length: 100 }, (_, i) => `k${i}`));
    const tracker = new StopTracker({ knownIds: known, full: true });
    feed(tracker, Array.from({ length: 100 }, (_, i) => tweet(`k${i}`)));
    expect(tracker.reason).toBeNull();
  });

  it('stops after a page of tweets older than --since', () => {
    const since = new Date('2026-07-01T00:00:00.000Z');
    const tracker = new StopTracker({ since });
    feed(tracker, Array.from({ length: SINCE_STREAK_STOP - 1 }, (_, i) => tweet(`old${i}`, '2020-01-01T00:00:00.000Z')));
    expect(tracker.reason).toBeNull();
    feed(tracker, [tweet('old-final', '2020-01-01T00:00:00.000Z')]);
    expect(tracker.reason).toBe('since');
  });

  it('an old tweet bookmarked recently resets the --since streak', () => {
    const since = new Date('2026-07-01T00:00:00.000Z');
    const tracker = new StopTracker({ since });
    feed(tracker, Array.from({ length: SINCE_STREAK_STOP - 1 }, (_, i) => tweet(`old${i}`, '2020-01-01T00:00:00.000Z')));
    feed(tracker, [tweet('recent', '2026-07-05T00:00:00.000Z')]);
    feed(tracker, Array.from({ length: SINCE_STREAK_STOP - 1 }, (_, i) => tweet(`old2-${i}`, '2020-01-01T00:00:00.000Z')));
    expect(tracker.reason).toBeNull();
  });

  it('stops at --max new bookmarks', () => {
    const tracker = new StopTracker({ max: 3 });
    feed(tracker, ['1', '2', '3'].map((id) => tweet(id)));
    expect(tracker.reason).toBe('max');
  });

  it('--max counts only new bookmarks, skipping known ones', () => {
    const known = new Set(['k1', 'k2', 'k3', 'k4', 'k5']);
    const tracker = new StopTracker({ max: 2, knownIds: known, full: true });
    feed(tracker, ['k1', 'k2', 'n1', 'k3', 'k4', 'k5'].map((id) => tweet(id)));
    expect(tracker.reason).toBeNull(); // only 1 new so far
    feed(tracker, [tweet('n2')]);
    expect(tracker.reason).toBe('max'); // second new one hits the cap
  });
});

describe('trimToMax', () => {
  it('caps new tweets exactly at max, letting known ones pass through', () => {
    const known = new Set(['k1', 'k2']);
    const input = ['k1', 'n1', 'n2', 'k2', 'n3', 'n4'].map((id) => tweet(id));
    const out = trimToMax(input, 2, known);
    expect(out.map((t) => t.id)).toEqual(['k1', 'n1', 'n2', 'k2']);
  });

  it('is a no-op without max', () => {
    const input = ['a', 'b'].map((id) => tweet(id));
    expect(trimToMax(input, undefined)).toEqual(input);
  });
});

describe('parseSince', () => {
  it('parses relative durations', () => {
    const now = Date.now();
    expect(parseSince('7d').getTime()).toBeCloseTo(now - 7 * 86_400_000, -4);
    expect(parseSince('24h').getTime()).toBeCloseTo(now - 24 * 3_600_000, -4);
    expect(parseSince('2w').getTime()).toBeCloseTo(now - 14 * 86_400_000, -4);
  });

  it('parses absolute dates', () => {
    expect(parseSince('2026-06-01').getTime()).toBe(new Date('2026-06-01').getTime());
  });

  it('rejects garbage', () => {
    expect(() => parseSince('yesterday-ish')).toThrow(/Invalid --since/);
  });
});
