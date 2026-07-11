import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline/promises';
import { Command, InvalidArgumentError } from 'commander';
import { accountPaths, listAccounts, paths, homeSource, repoRoot, type AccountPaths } from './config';
import { loadStore, saveStore, upsert, getNew, getAll, markAnalyzed, setAnalyzed } from './store';
import { runLogin, runCapture, parseSince, NotLoggedInError } from './capture/capture';
import { clusterHeuristic } from './analyze/heuristic';
import { clusterLLM } from './analyze/llm';
import { writeDigest } from './output/digest';
import { writeDashboard } from './output/dashboard';
import { formatBookmark } from './output/term';
import { log } from './util/log';
import type { Bookmark } from './types';

const program = new Command();

program
  .name('xmarks')
  .description('Capture, organize, and summarize your X (Twitter) bookmarks — no paid API.')
  .version('0.1.0');

const intArg = (v: string): number => {
  const n = parseInt(v, 10);
  if (Number.isNaN(n) || n <= 0) throw new InvalidArgumentError('expected a positive integer');
  return n;
};

const sinceArg = (v: string): Date => {
  try {
    return parseSince(v);
  } catch (err) {
    throw new InvalidArgumentError((err as Error).message);
  }
};

/** Resolve which accounts a command applies to (all by default). */
function resolveAccounts(flag?: string): AccountPaths[] {
  if (flag) {
    const ap = accountPaths(flag);
    if (!fs.existsSync(ap.profile) && !fs.existsSync(ap.store)) {
      throw new Error(`No account "@${ap.handle}" found. Run \`xmarks login\` first.`);
    }
    return [ap];
  }
  const all = listAccounts();
  if (all.length === 0) throw new Error('No accounts yet. Run `xmarks login` first.');
  return all;
}

const tag = (ap: AccountPaths, multi: boolean) => (multi ? `[@${ap.handle}] ` : '');

program
  .command('login')
  .description('Open a browser window to log in to X; the session is filed per handle.')
  .option('--account <handle>', 'refresh an existing account session, or name the handle if auto-detection fails')
  .action(async (opts: { account?: string }) => {
    await runLogin(opts.account);
  });

program
  .command('capture')
  .description('Fetch bookmarks with the saved session(s) and add new ones to each store.')
  .option('--account <handle>', 'only this account (default: all logged-in accounts)')
  .option('--max <n>', 'capture at most this many NEW bookmarks (already-captured ones are skipped, not counted)', intArg)
  .option('--since <when>', 'only tweets created after this (7d, 24h, 2026-06-01 — see README caveat)', sinceArg)
  .option('--full', 'rescan the whole list instead of stopping at known bookmarks')
  .option('--headful', 'show the browser window (useful for debugging)')
  .action(async (opts: { account?: string; max?: number; since?: Date; full?: boolean; headful?: boolean }) => {
    const accounts = resolveAccounts(opts.account);
    const multi = accounts.length > 1;
    for (const ap of accounts) {
      const t = tag(ap, multi);
      try {
        const store = loadStore(ap.store);
        const knownIds = new Set(Object.keys(store.bookmarks));
        const started = Date.now();
        const tweets = await runCapture(ap, { ...opts, knownIds });
        const fresh = tweets.filter((tw) => !knownIds.has(tw.id));
        const added = upsert(store, tweets);
        saveStore(store, ap.store);
        const total = Object.keys(store.bookmarks).length;
        const secs = Math.round((Date.now() - started) / 1000);
        log.ok(`${t}Captured ${added} new bookmark${added === 1 ? '' : 's'} in ${secs}s (${total} total, ${getNew(store).length} awaiting analysis).`);
        const dates = fresh.map((tw) => tw.created_at).filter(Boolean).sort();
        if (dates.length > 0) {
          const fmt = (iso: string) => `${iso.slice(0, 16).replace('T', ' ')} UTC`;
          console.log(
            dates.length === 1
              ? `   new bookmark's tweet date: ${fmt(dates[0])}`
              : `   new bookmarks' tweet dates: ${fmt(dates[0])} → ${fmt(dates[dates.length - 1])}`,
          );
        }
      } catch (err) {
        if (err instanceof NotLoggedInError) {
          log.error(`${t}${err.message}`);
          process.exitCode = 1;
        } else {
          throw err;
        }
      }
    }
  });

program
  .command('analyze')
  .description('Cluster and summarize unprocessed bookmarks into a digest + dashboard.')
  .option('--account <handle>', 'only this account (default: all)')
  .option('--llm', 'use Claude for topic clustering (needs ANTHROPIC_API_KEY)')
  .action(async (opts: { account?: string; llm?: boolean }) => {
    const accounts = resolveAccounts(opts.account);
    const multi = accounts.length > 1;
    for (const ap of accounts) {
      const t = tag(ap, multi);
      const store = loadStore(ap.store);
      const fresh = getNew(store);
      if (fresh.length === 0) {
        log.info(`${t}No new bookmarks to analyze. Run \`xmarks capture\` first.`);
        continue;
      }
      log.info(`${t}Analyzing ${fresh.length} new bookmark${fresh.length === 1 ? '' : 's'}…`);
      const clusters = opts.llm ? await clusterLLM(fresh) : clusterHeuristic(fresh);

      const byId = new Map(fresh.map((b) => [b.id, b]));
      const digest = writeDigest(clusters, byId, ap.digests);

      const topicsById = new Map<string, string>();
      for (const c of clusters) for (const id of c.tweet_ids) topicsById.set(id, c.topic);
      markAnalyzed(store, topicsById);
      saveStore(store, ap.store);

      const dashboard = writeDashboard(store, ap.dashboard, ap.handle);
      log.ok(`${t}Digest:    ${digest}`);
      log.ok(`${t}Dashboard: ${dashboard}`);
    }
  });

program
  .command('dashboard')
  .description('Rebuild the HTML dashboard(s) from the full store.')
  .option('--account <handle>', 'only this account (default: all)')
  .option('--open', 'open in your default browser')
  .action((opts: { account?: string; open?: boolean }) => {
    const accounts = resolveAccounts(opts.account);
    for (const ap of accounts) {
      const file = writeDashboard(loadStore(ap.store), ap.dashboard, ap.handle);
      log.ok(`${tag(ap, accounts.length > 1)}Dashboard written to ${file}`);
      if (opts.open) openInBrowser(file);
    }
  });

program
  .command('list')
  .description('Print bookmarks from the store(s), newest first.')
  .option('--account <handle>', 'only this account (default: all)')
  .option('--new', 'only bookmarks not yet analyzed')
  .option('--limit <n>', 'show at most this many per account (default 30)', intArg)
  .option('--all', 'show everything')
  .option('--json', 'output JSON instead of text')
  .action((opts: { account?: string; new?: boolean; limit?: number; all?: boolean; json?: boolean }) => {
    const accounts = resolveAccounts(opts.account);
    const rowsByAccount = accounts.map((ap) => {
      const store = loadStore(ap.store);
      return { ap, rows: opts.new ? getNew(store) : getAll(store) };
    });
    if (opts.json) {
      console.log(JSON.stringify(
        Object.fromEntries(rowsByAccount.map(({ ap, rows }) => [ap.handle, rows])),
        null,
        2,
      ));
      return;
    }
    const limit = opts.all ? Infinity : (opts.limit ?? 30);
    for (const { ap, rows } of rowsByAccount) {
      if (accounts.length > 1) console.log(`═══ @${ap.handle} ═══\n`);
      for (const b of rows.slice(0, limit)) {
        console.log(formatBookmark(b));
        console.log();
      }
      if (rows.length > limit) {
        log.info(`Showing ${limit} of ${rows.length} — use --all or --limit <n> for more.`);
      } else {
        log.info(`${rows.length} bookmark${rows.length === 1 ? '' : 's'}.`);
      }
    }
  });

program
  .command('stats')
  .description('Show store statistics.')
  .option('--account <handle>', 'only this account (default: all)')
  .action((opts: { account?: string }) => {
    const accounts = resolveAccounts(opts.account);
    for (const ap of accounts) {
      const store = loadStore(ap.store);
      const all = getAll(store);
      if (accounts.length > 1) console.log(`— @${ap.handle} —`);
      console.log(`Store:            ${ap.store}`);
      console.log(`Total bookmarks:  ${all.length}`);
      console.log(`Awaiting analyze: ${getNew(store).length}`);
      console.log(`Top authors:      ${top(all, (b) => (b.author ? [b.author] : []))}`);
      console.log(`Top domains:      ${top(all, (b) => b.links.map(domainOf).filter((d): d is string => Boolean(d)))}`);
    }
  });

program
  .command('accounts')
  .description('List logged-in X accounts and their store sizes.')
  .action(() => {
    const all = listAccounts();
    if (all.length === 0) {
      log.info('No accounts yet. Run `xmarks login` first.');
      return;
    }
    for (const ap of all) {
      const store = loadStore(ap.store);
      const total = Object.keys(store.bookmarks).length;
      console.log(`@${ap.handle}  ${total} bookmarks, ${getNew(store).length} awaiting analysis  (${ap.root})`);
    }
  });

program
  .command('mark')
  .description('Set the analyzed flag on bookmarks — the hand-off for external analysis tools (Claude Code, Gemini CLI, …).')
  .argument('[ids...]', 'tweet ids to mark')
  .option('--account <handle>', 'only this account (default: all)')
  .option('--all', 'every bookmark currently awaiting analysis')
  .option('--topic <topic>', 'also record this topic on the marked bookmarks')
  .option('--undo', 'mark as NOT analyzed instead (puts them back in `list --new`)')
  .action((ids: string[], opts: { account?: string; all?: boolean; topic?: string; undo?: boolean }) => {
    if (ids.length === 0 && !opts.all) {
      throw new Error('Nothing to mark — pass tweet ids or --all.');
    }
    const accounts = resolveAccounts(opts.account);
    let marked = 0;
    for (const ap of accounts) {
      const store = loadStore(ap.store);
      const targets = opts.all
        ? (opts.undo ? getAll(store) : getNew(store)).map((b) => b.id)
        : ids;
      const n = setAnalyzed(store, targets, !opts.undo, opts.topic);
      if (n > 0) saveStore(store, ap.store);
      marked += n;
    }
    log.ok(`Marked ${marked} bookmark${marked === 1 ? '' : 's'} as ${opts.undo ? 'new' : 'analyzed'}${opts.topic ? ` (topic: ${opts.topic})` : ''}.`);
  });

const skill = program
  .command('skill')
  .description('Manage the Claude Code skill that ships with xmarks.');

skill
  .command('install')
  .description('Install the skill globally (~/.claude/skills/xmarks) so "analyze my bookmarks" works from any directory.')
  .action(() => {
    const src = path.join(repoRoot, '.claude', 'skills', 'xmarks');
    if (!fs.existsSync(path.join(src, 'SKILL.md'))) {
      throw new Error(`Skill source not found at ${src}`);
    }
    const dest = path.join(os.homedir(), '.claude', 'skills', 'xmarks');
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.rmSync(dest, { recursive: true, force: true });
    fs.cpSync(src, dest, { recursive: true });
    log.ok(`Skill installed to ${dest}`);
    log.info('New Claude Code sessions anywhere can now capture/analyze your bookmarks.');
  });

program
  .command('home')
  .description('Print the resolved data directory and how it was chosen.')
  .action(() => {
    console.log(`Home:   ${paths.home}`);
    console.log(`Source: ${homeSource}`);
    const n = listAccounts().length;
    console.log(
      `Status: ${fs.existsSync(paths.home) ? `exists — ${n} account${n === 1 ? '' : 's'}` : 'not created yet'}`,
    );
  });

program
  .command('reset')
  .description('Delete stored data and/or sessions to restore a clean state.')
  .option('--account <handle>', 'only this account (default: everything)')
  .option('--data', 'keep login sessions; delete only bookmarks, digests, and dashboards')
  .option('--yes', 'skip the confirmation prompt')
  .action(async (opts: { account?: string; data?: boolean; yes?: boolean }) => {
    const targets: { label: string; path: string }[] = [];
    if (opts.data) {
      const accounts = opts.account ? [accountPaths(opts.account)] : listAccounts();
      for (const ap of accounts) {
        targets.push({ label: `@${ap.handle} bookmarks`, path: ap.store });
        targets.push({ label: `@${ap.handle} digests`, path: ap.digests });
        targets.push({ label: `@${ap.handle} dashboard`, path: ap.dashboard });
      }
    } else if (opts.account) {
      const ap = accountPaths(opts.account);
      targets.push({ label: `@${ap.handle} (session + all data)`, path: ap.root });
    } else {
      targets.push({ label: 'all accounts (sessions + all data)', path: paths.accounts });
    }

    const existing = targets.filter((t) => fs.existsSync(t.path));
    if (existing.length === 0) {
      log.info('Nothing to delete — already clean.');
      return;
    }
    console.log('Will delete:');
    for (const t of existing) console.log(`  ${t.label}  →  ${t.path}`);

    if (!opts.yes) {
      if (!process.stdin.isTTY) throw new Error('Refusing to delete without confirmation — pass --yes.');
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      const answer = (await rl.question('Proceed? [y/N] ')).trim();
      rl.close();
      if (!/^y(es)?$/i.test(answer)) {
        log.info('Aborted — nothing deleted.');
        return;
      }
    }

    for (const t of existing) fs.rmSync(t.path, { recursive: true, force: true });
    log.ok(`Deleted ${existing.length} item${existing.length === 1 ? '' : 's'}.`);
    if (!opts.data) {
      log.info('Note: X still considers the deleted session(s) valid until they expire.');
      log.info('To revoke immediately: x.com → Settings → Security → Sessions.');
    }
  });

function top(rows: Bookmark[], pick: (b: Bookmark) => string[]): string {
  const counts = new Map<string, number>();
  for (const b of rows) for (const k of pick(b)) counts.set(k, (counts.get(k) ?? 0) + 1);
  return (
    [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([k, n]) => `${k} (${n})`)
      .join(', ') || '—'
  );
}

function domainOf(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

function openInBrowser(file: string): void {
  const [cmd, args] =
    process.platform === 'darwin'
      ? ['open', [file]]
      : process.platform === 'win32'
        ? ['cmd', ['/c', 'start', '', file]]
        : ['xdg-open', [file]];
  spawn(cmd, args, { detached: true, stdio: 'ignore' }).unref();
}

program.parseAsync().catch((err) => {
  log.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
