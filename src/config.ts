import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import dotenv from 'dotenv';

dotenv.config({ quiet: true });

const home = process.env.XBM_HOME || path.join(os.homedir(), '.xmarks');

export const paths = {
  home,
  profile: path.join(home, 'profile'),
  store: path.join(home, 'store.json'),
  dashboard: path.join(home, 'index.html'),
  digests: path.join(home, 'digests'),
};

export function ensureDirs(): void {
  for (const p of [paths.home, paths.profile, paths.digests]) {
    fs.mkdirSync(p, { recursive: true });
  }
}

export const BOOKMARKS_URL = 'https://x.com/i/bookmarks';
export const DEFAULT_MODEL = process.env.XBM_MODEL || 'claude-opus-4-8';
