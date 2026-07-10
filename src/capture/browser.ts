import fs from 'node:fs';
import { chromium, type BrowserContext } from 'playwright';

export async function launchBrowser(
  profileDir: string,
  opts: { headless: boolean },
): Promise<BrowserContext> {
  fs.mkdirSync(profileDir, { recursive: true });
  return chromium.launchPersistentContext(profileDir, {
    headless: opts.headless,
    viewport: { width: 1280, height: 1600 },
  });
}
