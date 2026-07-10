import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import dotenv from 'dotenv';

dotenv.config({ quiet: true });

const home = process.env.XBM_HOME || path.join(os.homedir(), '.xmarks');

export const paths = {
  home,
  accounts: path.join(home, 'accounts'),
  /** Scratch profile used during `xbm login`, before the handle is known. */
  staging: path.join(home, 'accounts', '.staging'),
};

export interface AccountPaths {
  handle: string;
  root: string;
  profile: string;
  store: string;
  dashboard: string;
  digests: string;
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
export const DEFAULT_MODEL = process.env.XBM_MODEL || 'claude-opus-4-8';
