/**
 * The Analytics page must show exactly the figures that the independent
 * verifier (scripts/verify_dataset.py, Python, no shared code) computes from
 * the published dataset. Requires python3.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

interface Stats {
  today: string;
  productsByStatus: { RX: number; OTC: number; DISCN: number };
  approvalsByYear: [number, number, number][];
  patentExpiriesByYear: [number, number][];
  activeExclusivityByType: [string, number][];
  ndaHolders: [string, number][];
  andaHolders: [string, number][];
  marketedProductsByRoute: [string, number][];
  ndaWithUnexpiredPatent: number;
  ndaWithUnexpiredExclusivity: number;
  unexpiredPatents: number;
}

function independentStats(): Stats {
  const out = path.join(mkdtempSync(path.join(tmpdir(), 'pharmdb-stats-')), 'stats.json');
  const today = new Date().toISOString().slice(0, 10); // the site also uses today's UTC date
  execFileSync('python3', ['-I', 'scripts/verify_dataset.py', '--codes', 'skip', '--today', today, '--stats-json', out], { stdio: 'pipe' });
  return JSON.parse(readFileSync(out, 'utf8')) as Stats;
}

const num = (s: string) => Number(s.replace(/,/g, ''));

async function tableRows(page: Page, chartTitle: string): Promise<string[][]> {
  return page
    .getByRole('region', { name: chartTitle, exact: true })
    .locator('table tbody tr')
    .evaluateAll((trs) => trs.map((tr) => [...(tr as HTMLTableRowElement).cells].map((c) => (c.textContent ?? '').trim())));
}

/** Top-N lists: the counts must match, and every name shown must have that count independently. */
function expectTopList(shown: string[][], expected: [string, number][], normalize = (s: string) => s) {
  const counts = new Map(expected.map(([name, n]) => [normalize(name), n]));
  expect(shown.map((r) => num(r[1]))).toEqual(expected.slice(0, shown.length).map(([, n]) => n));
  for (const [name, n] of shown) expect(counts.get(normalize(name)), name).toBe(num(n));
}

test('analytics figures equal the independent recomputation', async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 1000) < 768, 'data check runs once, on desktop');
  const s = independentStats();
  await page.goto('#/analytics');
  await expect(page.getByRole('region', { name: 'Leading ANDA holders' }).locator('table tbody tr').first()).toBeAttached();

  const main = page.locator('main');
  await expect(main).toContainText(
    `${s.productsByStatus.RX.toLocaleString('en-US')} Rx · ${s.productsByStatus.OTC.toLocaleString('en-US')} OTC · ${s.productsByStatus.DISCN.toLocaleString('en-US')} discontinued`,
  );
  const tile = (label: string) => main.locator('.card', { has: page.getByText(label, { exact: true }) });
  await expect(tile('Unexpired listed patents')).toContainText(s.unexpiredPatents.toLocaleString('en-US'));
  await expect(tile('NDAs with unexpired exclusivity')).toContainText(s.ndaWithUnexpiredExclusivity.toLocaleString('en-US'));
  await expect(tile('NDAs with unexpired exclusivity')).toContainText(`${s.ndaWithUnexpiredPatent.toLocaleString('en-US')} NDAs have an unexpired patent`);

  expect((await tableRows(page, 'Applications by year of first listed approval')).map((r) => r.map(num))).toEqual(s.approvalsByYear);
  expect((await tableRows(page, 'Listed patents by year of expiration')).map((r) => r.map(num))).toEqual(s.patentExpiriesByYear);

  const excl = await tableRows(page, 'Unexpired exclusivities by type');
  expect(new Map(excl.map((r) => [r[0], num(r[2])]))).toEqual(new Map(s.activeExclusivityByType));

  expectTopList(await tableRows(page, 'Marketed products by route'), s.marketedProductsByRoute, (x) => x.toUpperCase());
  expectTopList(await tableRows(page, 'Leading NDA holders'), s.ndaHolders);
  expectTopList(await tableRows(page, 'Leading ANDA holders'), s.andaHolders);
});

test('regressions found in the December 2026 data audit stay fixed', async ({ page }) => {
  // FDA publishes literal "<" and ">" in use-code definitions; they must be shown in full.
  await page.goto('#/application/N212614');
  await expect(page.locator('#patents table')).toContainText('(EGFR<60 ML/MIN/1.73 M2) BY INITIATION OF EMPAGLIFLOZIN, LINAGLIPTIN AND METFORMIN HCL IF EGFR>=45');

  // A drug-substance flag FDA sets for only some products must name those products.
  await page.goto('#/application/N213051');
  const row = page.locator('#patents tbody tr').filter({ has: page.locator('td:first-child a', { hasText: /^9278123 \(opens/ }) });
  await expect(row.locator('td').nth(3)).toContainText('(product');

  // FDA lists some exclusivity rows twice; each fact is shown once (16 FDA rows, 12 distinct).
  await page.goto('#/application/N204026');
  await expect(page.locator('#exclusivity tbody tr')).toHaveCount(12);
});

test('methodology shows the independent verification of the current dataset', async ({ page }) => {
  await page.goto('#/methodology');
  const section = page.locator('table', { has: page.locator('caption', { hasText: 'Independent verification of the current dataset' }) });
  await expect(section).toContainText('PASS');
  await expect(section).toContainText(/Products reconciled with FDA\s*[\d,]+ of [\d,]+ FDA rows matched exactly; 0 missing; 0 not in FDA's file/);
  // "Matches this FDA file" and "this was FDA's latest file" are separate statements; the second is dated.
  await expect(section).toContainText(/Verified against\s*FDA file EOBZIP_\d{4}_\d{2}\.zip/);
  await expect(section).toContainText(/Latest-release check\s*(On .+, FDA's data files page linked to this same file|Not verified|Not checked)/);
  await expect(page.getByText('does not describe the data shown on this site')).toHaveCount(0);
});
