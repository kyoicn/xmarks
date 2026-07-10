import type { Page } from 'playwright';
import { launchBrowser } from './browser';
import { parseGraphql } from './parse';
import { BOOKMARKS_URL } from '../config';
import { log } from '../util/log';
import type { ParsedTweet } from '../types';

export class NotLoggedInError extends Error {
  constructor() {
    super('No X session found. Run `xbm login` first.');
    this.name = 'NotLoggedInError';
  }
}

const LOGIN_URL_RE = /\/login|\/i\/flow\/login/;
const isBookmarksResponse = (url: string) => /\/graphql\/[^/]+\/Bookmarks/i.test(url);

function collectResponses(page: Page, sink: unknown[]): void {
  page.on('response', (res) => {
    if (!isBookmarksResponse(res.url())) return;
    res
      .json()
      .then((body) => sink.push(body))
      .catch(() => {});
  });
}

/**
 * Open a visible browser window on the bookmarks page and wait for the user
 * to complete a normal X login. The session persists in the profile dir.
 */
export async function runLogin(): Promise<void> {
  const ctx = await launchBrowser({ headless: false });
  const page = await ctx.newPage();
  await page.goto(BOOKMARKS_URL, { waitUntil: 'domcontentloaded' });
  log.info('Log in to X in the browser window (2FA is fine).');
  log.info('Waiting until your bookmarks load — up to 10 minutes…');
  await page.waitForResponse((res) => isBookmarksResponse(res.url()) && res.ok(), {
    timeout: 10 * 60 * 1000,
  });
  log.ok('Login detected — session saved. You can close this terminal.');
  await ctx.close();
}

/**
 * Load the bookmarks page with the saved session, intercept the internal
 * GraphQL Bookmarks responses, and auto-scroll until no new tweets appear
 * (or `max` is reached). Returns every tweet seen.
 */
export async function runCapture(opts: { max?: number; headful?: boolean }): Promise<ParsedTweet[]> {
  const ctx = await launchBrowser({ headless: !opts.headful });
  try {
    const page = await ctx.newPage();
    const buffers: unknown[] = [];
    collectResponses(page, buffers);

    await page.goto(BOOKMARKS_URL, { waitUntil: 'domcontentloaded' });
    // Give the first Bookmarks request time to fire (or the login redirect to land).
    await page.waitForTimeout(5000);
    if (LOGIN_URL_RE.test(page.url())) throw new NotLoggedInError();

    const seen = new Map<string, ParsedTweet>();
    const drain = () => {
      for (const body of buffers.splice(0)) {
        for (const t of parseGraphql(body)) {
          if (!seen.has(t.id)) seen.set(t.id, t);
        }
      }
    };

    drain();
    if (seen.size === 0 && !isLoggedInDom(await page.content())) {
      // No bookmarks payload and no timeline markup — most likely logged out.
      throw new NotLoggedInError();
    }

    let stableRounds = 0;
    while (stableRounds < 5) {
      if (opts.max && seen.size >= opts.max) break;
      const before = seen.size;
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.waitForTimeout(2500);
      drain();
      stableRounds = seen.size === before ? stableRounds + 1 : 0;
    }

    log.info(`Scrolled to the end — ${seen.size} bookmarks seen.`);
    return [...seen.values()];
  } finally {
    await ctx.close();
  }
}

function isLoggedInDom(html: string): boolean {
  // Logged-out bookmark pages render a login wall instead of the timeline.
  return html.includes('data-testid="primaryColumn"') && !html.includes('data-testid="loginButton"');
}
