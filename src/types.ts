export interface MediaItem {
  type: 'photo' | 'video' | 'gif';
  /** Thumbnail / still image URL (for videos: the poster frame). */
  thumb: string;
  /** Direct highest-bitrate mp4 URL (videos and gifs only). */
  video_url?: string;
  duration_ms?: number;
}

export interface Bookmark {
  id: string;
  text: string;
  author: string;
  author_name: string;
  created_at: string;
  url: string;
  links: string[];
  media: MediaItem[];
  /** Present when the tweet is an X Article (long-form post). */
  article?: { title: string; preview?: string };
  /** Present when the tweet quotes another tweet. */
  quoted_id?: string;
  quoted_url?: string;
  /** Filled by enrich: the content behind the bookmark, fetched with the session. */
  content?: {
    /** Full body text of an X Article. */
    article_body?: string;
    /** Follow-up tweets when the bookmark starts a self-thread. */
    thread?: string[];
    /** Text of the quoted tweet, if any. */
    quoted_text?: string;
    enriched_at: string;
  };
  likes: number;
  retweets: number;
  captured_at: string;
  analyzed: boolean;
  topics: string[];
}

/** A tweet as extracted from X's GraphQL responses, before it enters the store. */
export type ParsedTweet = Omit<Bookmark, 'captured_at' | 'analyzed' | 'topics'>;

export interface Store {
  version: 1;
  updated_at: string;
  bookmarks: Record<string, Bookmark>;
}

export interface Cluster {
  topic: string;
  tweet_ids: string[];
  summary: string;
}
