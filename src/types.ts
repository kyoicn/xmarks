export interface Bookmark {
  id: string;
  text: string;
  author: string;
  author_name: string;
  created_at: string;
  url: string;
  links: string[];
  media: string[];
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
