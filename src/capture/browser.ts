import { chromium, type BrowserContext } from 'playwright';
import { paths, ensureDirs } from '../config';

export async function launchBrowser(opts: { headless: boolean }): Promise<BrowserContext> {
  ensureDirs();
  return chromium.launchPersistentContext(paths.profile, {
    headless: opts.headless,
    viewport: { width: 1280, height: 1600 },
  });
}
