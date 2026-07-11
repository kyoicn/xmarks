import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

// Load .env from the cwd first, then from the repo the CLI is installed in.
// The repo fallback matters for scheduled jobs (cron/launchd run without
// cd-ing into the repo); cwd wins on conflicts, real env vars win over both.
/** Root of the xmarks installation (git clone or npm package dir). */
export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fromShell = Boolean(process.env.XMARKS_HOME);
dotenv.config({
  path: [path.join(process.cwd(), '.env'), path.join(repoRoot, '.env')],
  quiet: true,
});

const home = process.env.XMARKS_HOME || path.join(os.homedir(), '.xmarks');

/** How the active home directory was chosen — surfaced by `xmarks home`. */
export const homeSource = fromShell
  ? 'XMARKS_HOME environment variable'
  : process.env.XMARKS_HOME
    ? 'XMARKS_HOME from a .env file'
    : 'default (~/.xmarks)';

export const paths = {
  home,
  accounts: path.join(home, 'accounts'),
  /** Scratch profile used during `xmarks login`, before the handle is known. */
  staging: path.join(home, 'accounts', '.staging'),
};

export interface AccountPaths {
  handle: string;
  root: string;
  profile: string;
  store: string;
  dashboard: string;
  digests: string;
  /** Knowledge notes written by analysis agents (see SKILL.md / AGENTS.md). */
  notes: string;
}

export function normalizeHandle(handle: string): string {
  return handle.replace(/^@/, '');
}

export function accountPaths(handle: string): AccountPaths {
  const h = normalizeHandle(handle);
  if (!/^[A-Za-z0-9_]{1,15}$/.test(h)) throw new Error(`Invalid X handle: ${handle}`);
  const root = path.join(paths.accounts, h);
  return {
    handle: h,
    root,
    profile: path.join(root, 'profile'),
    store: path.join(root, 'store.json'),
    dashboard: path.join(root, 'index.html'),
    digests: path.join(root, 'digests'),
    notes: path.join(root, 'notes'),
  };
}

export function listAccounts(): AccountPaths[] {
  if (!fs.existsSync(paths.accounts)) return [];
  return fs
    .readdirSync(paths.accounts, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
    .map((e) => accountPaths(e.name))
    .filter((ap) => fs.existsSync(ap.profile) || fs.existsSync(ap.store));
}

export const BOOKMARKS_URL = 'https://x.com/i/bookmarks';
export const DEFAULT_MODEL = process.env.XMARKS_MODEL || 'claude-opus-4-8';
