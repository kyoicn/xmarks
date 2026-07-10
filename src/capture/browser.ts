import fs from 'node:fs';
import { chromium, type BrowserContext } from 'playwright';

export async function launchBrowser(
  profileDir: string,
  opts: { headless: boolean },
): Promise<BrowserContext> {
  fs.mkdirSync(profileDir, { recursive: true });
  const base = {
    headless: opts.headless,
    viewport: { width: 1280, height: 1600 },
    // X's login rejects browsers that announce automation (navigator.webdriver).
    args: ['--disable-blink-features=AutomationControlled'],
  };
  try {
    // Prefer the installed Google Chrome: X's login flow is picky about bare
    // Chromium (missing brand, codecs), and this window is driven by a human.
    return await chromium.launchPersistentContext(profileDir, { ...base, channel: 'chrome' });
  } catch {
    // No system Chrome — fall back to Playwright's bundled Chromium.
    return chromium.launchPersistentContext(profileDir, base);
  }
}
