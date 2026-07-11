import fs from 'node:fs';
import type { Page } from 'playwright';
import { launchBrowser } from './browser';
import { parseGraphql, parseTweetDetail, type TweetDetailContent } from './parse';
import { accountPaths, paths, BOOKMARKS_URL, type AccountPaths } from '../config';
import { log } from '../util/log';
import type { Bookmark, ParsedTweet } from '../types';

export class NotLoggedInError extends Error {
  constructor() {
    super('No X session found. Run `xmarks login` first.');
    this.name = 'NotLoggedInError';
  }
}

const LOGIN_URL_RE = /\/login|\/i\/flow\/login/;
const isBookmarksResponse = (url: string) => /\/graphql\/[^/]+\/Bookmarks/i.test(url);

/**
 * Bookmarks arrive newest-bookmarked-first, so a long run of consecutive
 * already-known ids means everything deeper is known too. Two pages' worth
 * gives margin against X occasionally reordering the head of the list.
 */
export const KNOWN_STREAK_STOP = 40;
/** With --since, stop after a page's worth of tweets older than the cutoff. */
export const SINCE_STREAK_STOP = 20;
const STABLE_ROUNDS_STOP = 5;
const RATE_LIMIT_WAIT_MS = 60_000;
const RATE_LIMIT_MAX_WAITS = 10;

export interface CaptureOptions {
  /** Stop after this many NEW (not-yet-stored) bookmarks. */
  max?: number;
  headful?: boolean;
  /** Rescan the entire list, ignoring the stop-on-known shortcut. */
  full?: boolean;
  /** Only keep tweets created after this instant (see README caveat). */
  since?: Date;
  /** Ids already in the store — enables the stop-on-known shortcut. */
  knownIds?: Set<string>;
}

export type StopReason = 'max' | 'known' | 'since' | 'end';

/** Decides when a capture can stop early. Pure logic, unit-tested. */
export class StopTracker {
  private knownStreak = 0;
  private sinceStreak = 0;
  private newCount = 0;
  reason: Exclude<StopReason, 'end'> | null = null;

  constructor(private readonly opts: Pick<CaptureOptions, 'max' | 'full' | 'since' | 'knownIds'>) {}

  /** Feed tweets in arrival order (newest-bookmarked first). */
  add(t: ParsedTweet): void {
    if (this.reason) return;
    const known = this.opts.knownIds?.has(t.id) ?? false;
    this.knownStreak = known ? this.knownStreak + 1 : 0;
    if (!known) this.newCount++;
    const isOld =
      this.opts.since !== undefined &&
      t.created_at !== '' &&
      new Date(t.created_at) < this.opts.since;
    this.sinceStreak = isOld ? this.sinceStreak + 1 : 0;

    if (this.opts.max !== undefined && this.newCount >= this.opts.max) this.reason = 'max';
    else if (!this.opts.full && this.knownStreak >= KNOWN_STREAK_STOP) this.reason = 'known';
    else if (this.opts.since !== undefined && this.sinceStreak >= SINCE_STREAK_STOP) this.reason = 'since';
  }
}

/**
 * Enforce --max exactly: keep at most `max` new tweets (known ones pass
 * through — they're deduped by the store anyway). Pages arrive in ~20-tweet
 * batches, so the scroll loop overshoots; the overflow is dropped here and
 * picked up again by the next run.
 */
export function trimToMax(
  tweets: ParsedTweet[],
  max: number | undefined,
  knownIds?: Set<string>,
): ParsedTweet[] {
  if (max === undefined) return tweets;
  let kept = 0;
  return tweets.filter((t) => (knownIds?.has(t.id) ? true : ++kept <= max));
}

/** Parse a --since value: relative (7d, 24h, 2w, 1m) or an absolute date. */
export function parseSince(value: string): Date {
  const rel = value.match(/^(\d+)\s*([hdwm])$/i);
  if (rel) {
    const ms = { h: 3_600_000, d: 86_400_000, w: 604_800_000, m: 2_592_000_000 }[
      rel[2].toLowerCase() as 'h' | 'd' | 'w' | 'm'
    ];
    return new Date(Date.now() - Number(rel[1]) * ms);
  }
  const abs = new Date(value);
  if (Number.isNaN(abs.getTime())) {
    throw new Error(`Invalid --since value "${value}" (try 7d, 24h, or 2026-06-01)`);
  }
  return abs;
}

/**
 * Open a visible browser window, let the user log in to X normally, detect
 * which handle they logged in as, and file the session under
 * accounts/<handle>/profile. Returns the handle.
 */
export async function runLogin(accountHint?: string): Promise<string> {
  const hinted = accountHint ? accountPaths(accountHint) : null;
  const useExisting = hinted !== null && fs.existsSync(hinted.profile);
  let profileDir: string;
  if (useExisting) {
    profileDir = hinted.profile;
  } else {
    fs.rmSync(paths.staging, { recursive: true, force: true });
    profileDir = paths.staging;
  }

  const ctx = await launchBrowser(profileDir, { headless: false });
  const page = await ctx.newPage();
  await page.goto(BOOKMARKS_URL, { waitUntil: 'domcontentloaded' });
  log.info('Log in to X in the browser window (2FA is fine).');
  log.info('Waiting until your bookmarks load — up to 10 minutes…');
  await page.waitForResponse((res) => isBookmarksResponse(res.url()) && res.ok(), {
    timeout: 10 * 60 * 1000,
  });
  const handle = (await detectHandle(page)) ?? hinted?.handle ?? null;
  await ctx.close();

  if (!handle) {
    fs.rmSync(paths.staging, { recursive: true, force: true });
    throw new Error(
      'Could not detect which account you logged in as — rerun with `xmarks login --account <handle>`.',
    );
  }

  const dest = accountPaths(handle);
  fs.mkdirSync(dest.digests, { recursive: true });
  if (profileDir !== dest.profile) {
    if (useExisting && hinted) {
      log.warn(`You logged in as @${handle}, not @${hinted.handle} — filing the session under @${handle}.`);
    }
    fs.rmSync(dest.profile, { recursive: true, force: true });
    fs.renameSync(profileDir, dest.profile);
  }
  log.ok(`Session saved for @${handle} (${dest.root}).`);
  return handle;
}

async function detectHandle(page: Page): Promise<string | null> {
  try {
    const href = await page
      .locator('a[data-testid="AppTabBar_Profile_Link"]')
      .first()
      .getAttribute('href', { timeout: 15_000 });
    const m = href?.match(/^\/([A-Za-z0-9_]{1,15})$/);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

/**
 * Load the bookmarks page with a saved session, intercept the internal
 * GraphQL Bookmarks responses, and auto-scroll until done. "Done" means:
 * the stop tracker fired (--max reached, known territory hit, --since
 * cutoff passed), or the feed genuinely ended. Transient X rate limits are
 * waited out rather than mistaken for the end of the list.
 */
export async function runCapture(account: AccountPaths, opts: CaptureOptions): Promise<ParsedTweet[]> {
  const ctx = await launchBrowser(account.profile, { headless: !opts.headful });
  try {
    const page = await ctx.newPage();
    const buffers: unknown[] = [];
    let rateLimited = false;
    page.on('response', (res) => {
      if (!isBookmarksResponse(res.url())) return;
      if (res.status() === 429) {
        rateLimited = true;
        return;
      }
      res
        .json()
        .then((body) => buffers.push(body))
        .catch(() => {});
    });

    await page.goto(BOOKMARKS_URL, { waitUntil: 'domcontentloaded' });
    // Give the first Bookmarks request time to fire (or the login redirect to land).
    await page.waitForTimeout(5000);
    if (LOGIN_URL_RE.test(page.url())) throw new NotLoggedInError();

    const seen = new Map<string, ParsedTweet>();
    const tracker = new StopTracker(opts);
    const drain = () => {
      for (const body of buffers.splice(0)) {
        for (const t of parseGraphql(body)) {
          if (seen.has(t.id)) continue;
          seen.set(t.id, t);
          tracker.add(t);
        }
      }
    };

    drain();
    if (seen.size === 0 && !isLoggedInDom(await page.content())) {
      // No bookmarks payload and no timeline markup — most likely logged out.
      throw new NotLoggedInError();
    }

    let stableRounds = 0;
    let rateLimitWaits = 0;
    let reason: StopReason = 'end';
    while (true) {
      if (tracker.reason) {
        reason = tracker.reason;
        break;
      }
      if (stableRounds >= STABLE_ROUNDS_STOP) break;

      const before = seen.size;
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.waitForTimeout(2500);
      drain();

      if (seen.size > before) {
        stableRounds = 0;
      } else if (rateLimited && rateLimitWaits < RATE_LIMIT_MAX_WAITS) {
        rateLimitWaits++;
        rateLimited = false;
        log.warn(`X rate limit hit — waiting 60s before resuming (${rateLimitWaits}/${RATE_LIMIT_MAX_WAITS})…`);
        await page.waitForTimeout(RATE_LIMIT_WAIT_MS);
        stableRounds = 0;
      } else {
        stableRounds++;
      }
    }

    const all = [...seen.values()];
    let result = opts.since
      ? all.filter((t) => !t.created_at || new Date(t.created_at) >= opts.since!)
      : all;
    result = trimToMax(result, opts.max, opts.knownIds);

    const why: Record<StopReason, string> = {
      known: 'reached already-captured bookmarks',
      since: 'reached the --since cutoff',
      max: 'reached --max new bookmarks',
      end: 'reached the end of the list',
    };
    log.info(`Stopped: ${why[reason]} (scanned ${seen.size}).`);
    return result;
  } finally {
    await ctx.close();
  }
}

/**
 * Visit each bookmark's tweet page with the saved session and extract the
 * content behind it (X Article body, self-thread continuation, quoted text)
 * from the TweetDetail GraphQL response. Returns id → content; an entry with
 * only `enriched_at` means the page was visited and held nothing deeper —
 * that's the norm for plain single tweets.
 */
export async function runEnrich(
  account: AccountPaths,
  targets: Pick<Bookmark, 'id' | 'url'>[],
  opts: { headful?: boolean } = {},
): Promise<Map<string, NonNullable<Bookmark['content']>>> {
  const results = new Map<string, NonNullable<Bookmark['content']>>();
  if (targets.length === 0) return results;

  const ctx = await launchBrowser(account.profile, { headless: !opts.headful });
  try {
    const page = await ctx.newPage();
    const buffers: unknown[] = [];
    page.on('response', (res) => {
      if (!/\/graphql\/[^/]+\/TweetDetail/i.test(res.url())) return;
      res
        .json()
        .then((body) => buffers.push(body))
        .catch(() => {});
    });

    let done = 0;
    for (const t of targets) {
      buffers.length = 0;
      try {
        await page.goto(t.url, { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(3500);
      } catch {
        continue; // navigation hiccup — skip, retryable on a future run
      }
      if (LOGIN_URL_RE.test(page.url())) throw new NotLoggedInError();

      const merged: TweetDetailContent = {};
      for (const body of buffers.splice(0)) {
        const c = parseTweetDetail(body, t.id);
        merged.article_body = merged.article_body ?? c.article_body;
        merged.thread = merged.thread ?? c.thread;
        merged.quoted_text = merged.quoted_text ?? c.quoted_text;
      }
      results.set(t.id, { ...merged, enriched_at: new Date().toISOString() });
      done++;
      if (done % 10 === 0) log.info(`Enriched ${done}/${targets.length}…`);
    }
  } finally {
    await ctx.close();
  }
  return results;
}

function isLoggedInDom(html: string): boolean {
  // Logged-out bookmark pages render a login wall instead of the timeline.
  return html.includes('data-testid="primaryColumn"') && !html.includes('data-testid="loginButton"');
}
