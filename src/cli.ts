import { spawn } from 'node:child_process';
import { Command } from 'commander';
import { paths } from './config';
import { loadStore, saveStore, upsert, getNew, getAll, markAnalyzed } from './store';
import { runLogin, runCapture, NotLoggedInError } from './capture/capture';
import { clusterHeuristic } from './analyze/heuristic';
import { clusterLLM } from './analyze/llm';
import { writeDigest } from './output/digest';
import { writeDashboard } from './output/dashboard';
import { log } from './util/log';
import type { Bookmark } from './types';

const program = new Command();

program
  .name('xbm')
  .description('Capture, organize, and summarize your X (Twitter) bookmarks — no paid API.')
  .version('0.1.0');

program
  .command('login')
  .description('Open a browser window to log in to X once; the session persists.')
  .action(async () => {
    await runLogin();
  });

program
  .command('capture')
  .description('Fetch bookmarks with the saved session and add new ones to the store.')
  .option('--max <n>', 'stop after roughly this many bookmarks', (v) => parseInt(v, 10))
  .option('--headful', 'show the browser window (useful for debugging)')
  .action(async (opts: { max?: number; headful?: boolean }) => {
    try {
      const tweets = await runCapture(opts);
      const store = loadStore();
      const added = upsert(store, tweets);
      saveStore(store);
      const total = Object.keys(store.bookmarks).length;
      log.ok(`Captured ${added} new bookmark${added === 1 ? '' : 's'} (${total} total, ${getNew(store).length} awaiting analysis).`);
    } catch (err) {
      if (err instanceof NotLoggedInError) {
        log.error(err.message);
        process.exitCode = 1;
        return;
      }
      throw err;
    }
  });

program
  .command('analyze')
  .description('Cluster and summarize unprocessed bookmarks into a digest + dashboard.')
  .option('--llm', 'use Claude for topic clustering (needs ANTHROPIC_API_KEY)')
  .action(async (opts: { llm?: boolean }) => {
    const store = loadStore();
    const fresh = getNew(store);
    if (fresh.length === 0) {
      log.info('No new bookmarks to analyze. Run `xbm capture` first.');
      return;
    }
    log.info(`Analyzing ${fresh.length} new bookmark${fresh.length === 1 ? '' : 's'}…`);
    const clusters = opts.llm ? await clusterLLM(fresh) : clusterHeuristic(fresh);

    const byId = new Map(fresh.map((b) => [b.id, b]));
    const digest = writeDigest(clusters, byId);

    const topicsById = new Map<string, string>();
    for (const c of clusters) for (const id of c.tweet_ids) topicsById.set(id, c.topic);
    markAnalyzed(store, topicsById);
    saveStore(store);

    const dashboard = writeDashboard(store);
    log.ok(`Digest:    ${digest}`);
    log.ok(`Dashboard: ${dashboard}`);
  });

program
  .command('dashboard')
  .description('Rebuild the HTML dashboard from the full store.')
  .option('--open', 'open it in your default browser')
  .action((opts: { open?: boolean }) => {
    const file = writeDashboard(loadStore());
    log.ok(`Dashboard written to ${file}`);
    if (opts.open) openInBrowser(file);
  });

program
  .command('list')
  .description('Print bookmarks from the store.')
  .option('--new', 'only bookmarks not yet analyzed')
  .option('--json', 'output JSON instead of text')
  .action((opts: { new?: boolean; json?: boolean }) => {
    const store = loadStore();
    const rows = opts.new ? getNew(store) : getAll(store);
    if (opts.json) {
      console.log(JSON.stringify(rows, null, 2));
      return;
    }
    for (const b of rows) {
      const text = b.text.replace(/\s+/g, ' ').slice(0, 100);
      console.log(`${b.author || '@?'}  ${text}  ${b.url}`);
    }
    log.info(`${rows.length} bookmark${rows.length === 1 ? '' : 's'}.`);
  });

program
  .command('stats')
  .description('Show store statistics.')
  .action(() => {
    const store = loadStore();
    const all = getAll(store);
    console.log(`Store:            ${paths.store}`);
    console.log(`Total bookmarks:  ${all.length}`);
    console.log(`Awaiting analyze: ${getNew(store).length}`);
    console.log(`Top authors:      ${top(all, (b) => (b.author ? [b.author] : []))}`);
    console.log(`Top domains:      ${top(all, (b) => b.links.map(domainOf).filter((d): d is string => Boolean(d)))}`);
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
