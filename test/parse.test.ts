import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseGraphql } from '../src/capture/parse';

const fixture = JSON.parse(
  readFileSync(new URL('../fixtures/bookmarks.sample.json', import.meta.url), 'utf8'),
);

describe('parseGraphql', () => {
  it('extracts every bookmarked tweet from a Bookmarks GraphQL response', () => {
    const tweets = parseGraphql(fixture);
    expect(tweets.map((t) => t.id).sort()).toEqual(['111', '222', '333', '444']);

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
    expect(second.media).toEqual([{ type: 'photo', thumb: 'https://pbs.twimg.com/media/xyz.jpg' }]);
  });

  it('extracts video media with the highest-bitrate mp4 and duration', () => {
    const video = parseGraphql(fixture).find((t) => t.id === '333')!;
    expect(video.media).toEqual([
      {
        type: 'video',
        thumb: 'https://pbs.twimg.com/media/poster.jpg',
        video_url: 'https://video.twimg.com/v-high.mp4',
        duration_ms: 151000,
      },
    ]);
  });

  it('does not emit quoted tweets as bookmarks, but keeps the reference', () => {
    const tweets = parseGraphql(fixture);
    expect(tweets.find((t) => t.id === '999')).toBeUndefined();
    const quoting = tweets.find((t) => t.id === '333')!;
    expect(quoting.quoted_id).toBe('999');
    expect(quoting.quoted_url).toBe('https://x.com/dave/status/999');
  });

  it('extracts X Article title and preview', () => {
    const article = parseGraphql(fixture).find((t) => t.id === '444')!;
    expect(article.article).toEqual({
      title: 'Why agents need loops',
      preview: 'A deep dive into orchestrating long-horizon agent behavior.',
    });
  });

  it('dedupes tweets that appear multiple times in one payload', () => {
    const doubled = { a: fixture, b: fixture };
    expect(parseGraphql(doubled)).toHaveLength(4);
  });

  it('returns [] for payloads with no tweets', () => {
    expect(parseGraphql({ data: { viewer: {} } })).toEqual([]);
  });
});

describe('parseTweetDetail', () => {
  const detail = {
    data: { threaded_conversation_with_injections_v2: { instructions: [{ entries: [
      { content: { itemContent: { tweet_results: { result: {
        rest_id: '100',
        core: { user_results: { result: { legacy: { screen_name: 'alice', name: 'Alice' } } } },
        article: { article_results: { result: {
          title: 'Deep dive',
          content_state: { blocks: [{ text: 'First paragraph of the article body.' }, { text: 'Second paragraph with more substance to pass the length check.' }] },
        } } },
        quoted_status_result: { result: {
          rest_id: '50',
          core: { user_results: { result: { legacy: { screen_name: 'bob' } } } },
          legacy: { id_str: '50', full_text: 'the quoted wisdom' },
        } },
        legacy: { id_str: '100', full_text: 'thread start https://t.co/x', quoted_status_id_str: '50' },
      } } } } },
      { content: { itemContent: { tweet_results: { result: {
        rest_id: '101',
        core: { user_results: { result: { legacy: { screen_name: 'alice' } } } },
        legacy: { id_str: '101', full_text: 'thread part 2' },
      } } } } },
      { content: { itemContent: { tweet_results: { result: {
        rest_id: '102',
        core: { user_results: { result: { legacy: { screen_name: 'randomreplier' } } } },
        legacy: { id_str: '102', full_text: 'nice thread!' },
      } } } } },
      { content: { itemContent: { tweet_results: { result: {
        rest_id: '103',
        core: { user_results: { result: { legacy: { screen_name: 'alice' } } } },
        legacy: { id_str: '103', full_text: 'thread part 3 / end' },
      } } } } },
    ] }] } },
  };

  it('extracts article body, self-thread, and quoted text', async () => {
    const { parseTweetDetail } = await import('../src/capture/parse');
    const c = parseTweetDetail(detail, '100');
    expect(c.article_body).toContain('First paragraph');
    expect(c.article_body).toContain('Second paragraph');
    expect(c.thread).toEqual(['thread part 2', 'thread part 3 / end']);
    expect(c.quoted_text).toBe('the quoted wisdom');
  });

  it('returns empty content for a plain tweet detail', async () => {
    const { parseTweetDetail } = await import('../src/capture/parse');
    expect(parseTweetDetail({ data: {} }, '100')).toEqual({});
  });
});
