/**
 * Captures README screenshots from a running preview server.
 *
 *   npm run build && npx vite preview --port 4173 &
 *   npm run screenshots
 *
 * Images are written to docs/screenshots/ at 2x pixel density.
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const BASE = process.env.SCREENSHOT_BASE_URL ?? 'http://localhost:4173/PharmDB/';
const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'screenshots');

const SHOTS: { name: string; hash: string; width?: number; height?: number; fullPage?: boolean; mobile?: boolean; selector?: string }[] = [
  { name: 'home', hash: '#/', height: 900 },
  { name: 'search', hash: '#/search?q=apixaban&field=ingredient', height: 900 },
  { name: 'application', hash: '#/application/N202155', height: 1300 },
  { name: 'timeline', hash: '#/application/N202155', selector: '#timeline' },
  { name: 'compare', hash: '#/compare?ids=N202155,N209637,N021366', height: 1200 },
  { name: 'analytics', hash: '#/analytics', height: 1250 },
  { name: 'mobile-application', hash: '#/application/N202155', mobile: true, height: 844 },
];

const browser = await chromium.launch();
mkdirSync(OUT, { recursive: true });
for (const s of SHOTS) {
  const context = await browser.newContext({
    viewport: { width: s.mobile ? 390 : (s.width ?? 1280), height: s.height ?? 900 },
    deviceScaleFactor: 2,
    isMobile: !!s.mobile,
    hasTouch: !!s.mobile,
  });
  const page = await context.newPage();
  await page.goto(BASE + s.hash);
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(300);
  const file = path.join(OUT, `${s.name}.png`);
  if (s.selector) await page.locator(s.selector).screenshot({ path: file });
  else await page.screenshot({ path: file, fullPage: !!s.fullPage });
  console.log(`saved ${path.relative(process.cwd(), file)}`);
  await context.close();
}
await browser.close();
