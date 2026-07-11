import type { MediaItem, ParsedTweet } from '../types';

/* eslint-disable @typescript-eslint/no-explicit-any */

function extractUser(node: any): { handle: string; name: string } {
  const result = node?.core?.user_results?.result;
  const core = result?.core ?? {};
  const legacy = result?.legacy ?? {};
  return {
    handle: core.screen_name ?? legacy.screen_name ?? '',
    name: core.name ?? legacy.name ?? '',
  };
}

function toIso(twitterDate: string | undefined): string {
  if (!twitterDate) return '';
  const d = new Date(twitterDate);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString();
}

function extractMedia(legacy: any): MediaItem[] {
  const raw = legacy.extended_entities?.media ?? legacy.entities?.media ?? [];
  const items: MediaItem[] = [];
  for (const m of raw) {
    if (!m?.media_url_https) continue;
    const item: MediaItem = {
      type: m.type === 'video' ? 'video' : m.type === 'animated_gif' ? 'gif' : 'photo',
      thumb: m.media_url_https,
    };
    const mp4s = (m.video_info?.variants ?? []).filter(
      (v: any) => v?.content_type === 'video/mp4' && v.url,
    );
    if (mp4s.length > 0) {
      item.video_url = mp4s.reduce((a: any, b: any) =>
        (a.bitrate ?? 0) >= (b.bitrate ?? 0) ? a : b,
      ).url;
    }
    if (typeof m.video_info?.duration_millis === 'number') {
      item.duration_ms = m.video_info.duration_millis;
    }
    items.push(item);
  }
  return items;
}

function extractArticle(inner: any): { title: string; preview?: string } | undefined {
  const art = inner.article?.article_results?.result ?? inner.article;
  if (typeof art?.title !== 'string' || art.title === '') return undefined;
  const preview =
    typeof art.preview_text === 'string' && art.preview_text !== '' ? art.preview_text : undefined;
  return preview ? { title: art.title, preview } : { title: art.title };
}

/** Collect every string under draft-js-like rich text (X Article content_state). */
function collectRichText(node: any, out: string[]): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) collectRichText(item, out);
    return;
  }
  if (typeof node.text === 'string' && node.text.trim() !== '') out.push(node.text);
  for (const key of Object.keys(node)) {
    if (key === 'text') continue;
    collectRichText(node[key], out);
  }
}

export interface TweetDetailContent {
  article_body?: string;
  thread?: string[];
  quoted_text?: string;
}

/**
 * Extract deep content from a TweetDetail (single tweet page) response:
 * the full X Article body, the author's self-thread continuation, and the
 * quoted tweet's text. Same tolerant-walk philosophy as parseGraphql.
 */
export function parseTweetDetail(json: unknown, focalId: string): TweetDetailContent {
  const out: TweetDetailContent = {};
  const sameConvo: { id: string; text: string; author: string }[] = [];
  let focalAuthor = '';
  let quotedOfFocal: string | undefined;

  const visit = (node: any): void => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) visit(item);
      return;
    }
    const inner = node.tweet && typeof node.tweet === 'object' ? node.tweet : node;
    const legacy = inner.legacy;
    if (legacy && typeof legacy.full_text === 'string') {
      const id: string | undefined = inner.rest_id ?? legacy.id_str;
      const { handle } = extractUser(inner);
      if (id === focalId) {
        focalAuthor = handle;
        const art = inner.article?.article_results?.result ?? inner.article;
        if (art) {
          const parts: string[] = [];
          collectRichText(art.content_state ?? art.contentState ?? art, parts);
          const body = parts.join('\n').trim();
          if (body.length > 80) out.article_body = body;
        }
        const q = inner.quoted_status_result?.result;
        const qInner = q?.tweet ?? q;
        if (typeof qInner?.legacy?.full_text === 'string') {
          quotedOfFocal = qInner.legacy.full_text;
        }
      } else if (id) {
        sameConvo.push({ id, text: legacy.full_text, author: handle });
      }
    }
    for (const key of Object.keys(node)) visit(node[key]);
  };

  visit(json);
  if (quotedOfFocal) out.quoted_text = quotedOfFocal;
  if (focalAuthor) {
    const thread = sameConvo
      .filter((t) => t.author === focalAuthor && BigInt(t.id) > BigInt(focalId))
      .sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1))
      .map((t) => t.text)
      .slice(0, 30);
    if (thread.length > 0) out.thread = thread;
  }
  return out;
}

/**
 * Walk an X GraphQL response and extract every bookmarked tweet, wherever it
 * is nested. Deliberately schema-agnostic: any node carrying
 * `legacy.full_text` is treated as a tweet, and
 * `TweetWithVisibilityResults`-style wrappers (an inner `tweet` object) are
 * unwrapped. Quoted tweets are NOT emitted as entries of their own — the
 * user bookmarked the quoting tweet, not the quote — but a reference to the
 * quoted tweet is kept. Deduped by tweet id.
 */
export function parseGraphql(json: unknown): ParsedTweet[] {
  const out = new Map<string, ParsedTweet>();

  const visit = (node: any): void => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) visit(item);
      return;
    }

    const inner = node.tweet && typeof node.tweet === 'object' ? node.tweet : node;
    const legacy = inner.legacy;
    if (legacy && typeof legacy.full_text === 'string') {
      const id: string | undefined = inner.rest_id ?? legacy.id_str;
      if (id && !out.has(id)) {
        const { handle, name } = extractUser(inner);
        const tweet: ParsedTweet = {
          id,
          text: legacy.full_text,
          author: handle ? `@${handle}` : '',
          author_name: name,
          created_at: toIso(legacy.created_at),
          url: handle
            ? `https://x.com/${handle}/status/${id}`
            : `https://x.com/i/status/${id}`,
          links: (legacy.entities?.urls ?? [])
            .map((u: any) => u?.expanded_url)
            .filter(Boolean),
          media: extractMedia(legacy),
          likes: legacy.favorite_count ?? 0,
          retweets: legacy.retweet_count ?? 0,
        };
        const article = extractArticle(inner);
        if (article) tweet.article = article;
        if (typeof legacy.quoted_status_id_str === 'string') {
          tweet.quoted_id = legacy.quoted_status_id_str;
          const permalink = legacy.quoted_status_permalink?.expanded;
          if (typeof permalink === 'string') tweet.quoted_url = permalink;
        }
        out.set(id, tweet);
      }
    }

    for (const key of Object.keys(node)) {
      // Quoted tweets live under quoted_status_result; the user didn't
      // bookmark them, so don't descend into that subtree.
      if (key === 'quoted_status_result') continue;
      visit(node[key]);
    }
  };

  visit(json);
  return [...out.values()];
}
