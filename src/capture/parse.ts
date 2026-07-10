import type { ParsedTweet } from '../types';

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

/**
 * Walk an X GraphQL response and extract every tweet found, wherever it is
 * nested. Deliberately schema-agnostic: any node carrying `legacy.full_text`
 * is treated as a tweet, and `TweetWithVisibilityResults`-style wrappers
 * (an inner `tweet` object) are unwrapped. Deduped by tweet id.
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
        out.set(id, {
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
          media: (legacy.extended_entities?.media ?? [])
            .map((m: any) => m?.media_url_https)
            .filter(Boolean),
          likes: legacy.favorite_count ?? 0,
          retweets: legacy.retweet_count ?? 0,
        });
      }
    }

    for (const key of Object.keys(node)) visit(node[key]);
  };

  visit(json);
  return [...out.values()];
}
