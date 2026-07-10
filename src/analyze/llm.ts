import { z } from 'zod';
import type { Bookmark, Cluster } from '../types';
import { clusterHeuristic } from './heuristic';
import { DEFAULT_MODEL } from '../config';
import { log } from '../util/log';

const ClustersSchema = z.object({
  clusters: z.array(
    z.object({
      topic: z.string(),
      tweet_ids: z.array(z.string()),
      summary: z.string(),
    }),
  ),
});

const OUTPUT_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['clusters'],
  properties: {
    clusters: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['topic', 'tweet_ids', 'summary'],
        properties: {
          topic: { type: 'string' },
          tweet_ids: { type: 'array', items: { type: 'string' } },
          summary: { type: 'string' },
        },
      },
    },
  },
} as const;

/**
 * Cluster bookmarks into topics with Claude. Falls back to the heuristic
 * grouping when no API key is configured or the request fails.
 */
export async function clusterLLM(items: Bookmark[]): Promise<Cluster[]> {
  if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) {
    log.warn('No ANTHROPIC_API_KEY set — using heuristic grouping instead.');
    return clusterHeuristic(items);
  }
  try {
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    const client = new Anthropic();

    const payload = items.map((b) => ({
      id: b.id,
      author: b.author,
      text: b.text.slice(0, 500),
      links: b.links,
    }));

    const prompt = [
      "Organize this user's bookmarked tweets into topical clusters.",
      'Rules:',
      '- Create between 3 and 12 clusters (fewer if there are few tweets).',
      '- Every tweet id must appear in exactly one cluster.',
      '- topic: a short human-readable name (2-4 words).',
      "- summary: 1-2 sentences describing what the cluster's tweets cover and why they might have been saved.",
      '',
      `Tweets: ${JSON.stringify(payload)}`,
    ].join('\n');

    const response = await client.messages.create({
      model: DEFAULT_MODEL,
      max_tokens: 16000,
      output_config: { format: { type: 'json_schema', schema: OUTPUT_JSON_SCHEMA } },
      messages: [{ role: 'user', content: prompt }],
    });

    const text = response.content.find((b) => b.type === 'text')?.text;
    if (!text) throw new Error(`No text in response (stop_reason: ${response.stop_reason})`);
    const parsed = ClustersSchema.parse(JSON.parse(text));

    // Reconcile: drop ids we don't hold; sweep uncovered ids into "Other".
    const known = new Set(items.map((b) => b.id));
    const covered = new Set<string>();
    const clusters: Cluster[] = [];
    for (const c of parsed.clusters) {
      const ids = c.tweet_ids.filter((id) => known.has(id) && !covered.has(id));
      if (ids.length === 0) continue;
      ids.forEach((id) => covered.add(id));
      clusters.push({ topic: c.topic, tweet_ids: ids, summary: c.summary });
    }
    const leftover = items.filter((b) => !covered.has(b.id)).map((b) => b.id);
    if (leftover.length > 0) {
      clusters.push({
        topic: 'Other',
        tweet_ids: leftover,
        summary: 'Bookmarks that did not fit an obvious topic.',
      });
    }
    return clusters;
  } catch (err) {
    log.warn(`LLM clustering failed (${(err as Error).message}) — using heuristic grouping.`);
    return clusterHeuristic(items);
  }
}
