import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const isMobile = (page: Page) => (page.viewportSize()?.width ?? 1000) < 768;

/** Visible result links (the table on desktop, cards on mobile). */
const resultLinks = (page: Page) =>
  page.getByRole('region', { name: 'Search results' }).locator('a[href*="/application/"]:visible');

async function searchFor(page: Page, query: string, field?: string) {
  await page.goto('#/search');
  if (field) await page.getByLabel('Search in').selectOption({ label: field });
  await page.getByLabel('Search query').fill(query);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
}

test('home page shows the dataset release and live counts', async ({ page }) => {
  await page.goto('');
  await expect(page.getByRole('heading', { name: 'Pharmaceutical intelligence, simplified.' })).toBeVisible();
  await expect(page.getByText(/EOBZIP_\d{4}_\d{2}\.zip/).first()).toBeVisible();
  await expect(page.getByText('Last successful update').first()).toBeVisible();
  await expect(page.getByRole('link', { name: /GitHub/ }).first()).toHaveAttribute('href', 'https://github.com/jsw2a/PharmDB');
  // Counts load from meta.json.
  await expect(page.getByText('Products', { exact: true })).toBeVisible();
  await expect(page.locator('section[aria-label="Dataset summary"]')).not.toContainText('—');
});

test('example search chips run real searches', async ({ page }) => {
  await page.goto('');
  await page.getByRole('button', { name: 'Eliquis' }).click();
  await expect(page).toHaveURL(/#\/search\?q=Eliquis&field=drug/);
  await expect(resultLinks(page).first()).toHaveText('ELIQUIS');
});

test('search by drug name leads to a complete application page', async ({ page }) => {
  await searchFor(page, 'eliquis');
  await resultLinks(page).first().click();
  await expect(page).toHaveURL(/#\/application\/N202155/);
  await expect(page.getByRole('heading', { level: 1, name: 'ELIQUIS' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Listed patents' })).toBeVisible();
  const patents = page.locator('#patents table');
  await expect(patents).toContainText('9326945');
  await expect(patents).toContainText('U-1501');
  await expect(page.locator('#exclusivity table')).toContainText('PEDIATRIC EXCLUSIVITY');
  await expect(page.getByRole('group', { name: /Timeline of listed patent and exclusivity expirations/ })).toBeVisible();
  await expect(page.getByText('Listed dates are not generic entry dates')).toBeVisible();
  await expect(page.getByRole('link', { name: /View on FDA Orange Book/ })).toHaveAttribute(
    'href',
    'https://www.accessdata.fda.gov/scripts/cder/ob/results_product.cfm?Appl_Type=N&Appl_No=202155',
  );
});

test('search by active ingredient ranks the reference NDA first', async ({ page }) => {
  await searchFor(page, 'rosuvastatin', 'Active ingredient');
  await expect(resultLinks(page).first()).toHaveText('CRESTOR');
});

test('search by applicant', async ({ page }) => {
  await searchFor(page, 'astrazeneca', 'Applicant');
  await expect(resultLinks(page).filter({ hasText: 'CRESTOR' })).toHaveCount(1);
});

test('search by application number in several formats', async ({ page }) => {
  for (const q of ['NDA 021366', '21366', 'N021366']) {
    await searchFor(page, q);
    await expect(resultLinks(page)).toHaveCount(1);
    await expect(resultLinks(page).first()).toHaveText('CRESTOR');
  }
});

test('search by patent number', async ({ page }) => {
  await searchFor(page, 'US 9,326,945 B2', 'Patent no.');
  await expect(resultLinks(page).first()).toHaveText('ELIQUIS');
  await expect(page.getByText('Matched: Patent 9326945').filter({ visible: true }).first()).toBeVisible();
});

test('unknown searches show a helpful empty state', async ({ page }) => {
  await searchFor(page, 'zzznotadrug');
  await expect(page.getByRole('heading', { name: 'No applications found' })).toBeVisible();
});

test('filters narrow results and are reflected in the URL', async ({ page }) => {
  await page.goto('#/search?q=rosuvastatin');
  if (isMobile(page)) await page.getByRole('button', { name: /Filters/ }).click();
  await page.getByLabel('Application type').selectOption('N');
  await expect(page).toHaveURL(/type=N/);
  // CRESTOR plus NDAs for rosuvastatin combination and 505(b)(2) products; no ANDAs.
  await expect(resultLinks(page).first()).toHaveText('CRESTOR');
  await expect(page.getByRole('region', { name: 'Search results' }).getByTitle(/Abbreviated New Drug Application/).filter({ visible: true })).toHaveCount(0);
  await page.getByLabel('Application type').selectOption('A');
  await page.getByLabel('Marketing status').selectOption('DISCN');
  await expect(page).toHaveURL(/type=A&status=DISCN/);
  const count = await resultLinks(page).count();
  expect(count).toBeGreaterThan(0);
  await expect(page.getByText(/^\d+ applications? matching/)).toBeVisible();
});

test('rapid filter changes compose and survive browser history navigation', async ({ page }) => {
  await page.goto('#/search?q=rosuvastatin');
  if (isMobile(page)) await page.getByRole('button', { name: /Filters/ }).click();
  const type = page.getByLabel('Application type');
  const status = page.getByLabel('Marketing status');
  await expect(type).toBeVisible();

  // Dispatch both changes together, before the router's deferred render catches up.
  await page.evaluate(() => {
    for (const [id, value] of [['f-type', 'A'], ['f-status', 'DISCN']]) {
      const select = document.getElementById(id) as HTMLSelectElement;
      select.value = value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });
  await expect(page).toHaveURL(/q=rosuvastatin&type=A&status=DISCN/);
  await expect(type).toHaveValue('A');
  await expect(status).toHaveValue('DISCN');
  await expect(resultLinks(page).first()).toBeVisible();
  await expect(page.getByRole('region', { name: 'Search results' }).getByTitle(/^New Drug Application/).filter({ visible: true })).toHaveCount(0);

  await page.goBack();
  await expect(type).toHaveValue('A');
  await expect(status).toHaveValue('');
  await page.goForward();
  await expect(type).toHaveValue('A');
  await expect(status).toHaveValue('DISCN');
  await page.reload();
  if (isMobile(page)) await page.getByRole('button', { name: /Filters/ }).click();
  await expect(type).toHaveValue('A');
  await expect(status).toHaveValue('DISCN');
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page).toHaveURL(/#\/search\?q=rosuvastatin$/);
  await expect(type).toHaveValue('');
  await expect(status).toHaveValue('');
});

test('sortable columns update aria-sort', async ({ page }) => {
  test.skip(isMobile(page), 'Column headers are part of the desktop table');
  await page.goto('#/search?q=rosuvastatin');
  const header = page.getByRole('columnheader', { name: /Approved/ });
  await expect(header).toHaveAttribute('aria-sort', 'none');
  await header.getByRole('button').click();
  await expect(header).toHaveAttribute('aria-sort', 'descending');
  await header.getByRole('button').click();
  await expect(header).toHaveAttribute('aria-sort', 'ascending');
  await expect(page).toHaveURL(/sort=approval/);
});

test('compare applications side by side', async ({ page }) => {
  await page.goto('#/compare');
  await page.getByLabel('Add an application').fill('eliquis');
  await page.getByRole('button', { name: /Add ELIQUIS 202155/ }).click();
  await page.getByLabel('Add an application').fill('crestor');
  await page.getByRole('button', { name: /Add CRESTOR 021366/ }).click();
  const table = page.getByRole('table', { name: /Side-by-side comparison/ });
  await expect(table).toContainText('APIXABAN');
  await expect(table).toContainText('ROSUVASTATIN CALCIUM');
  await expect(page.getByText('Comparing 2 of 4 applications')).toBeVisible();
  await page.getByRole('button', { name: /Remove CRESTOR/ }).click();
  await expect(page.getByText('Comparing 1 of 4 applications')).toBeVisible();
});

test('shared compare links load the selection', async ({ page }) => {
  await page.goto('#/compare?ids=N202155,N209637');
  await expect(page.getByText('Comparing 2 of 4 applications')).toBeVisible();
  await expect(page.getByRole('table', { name: /Side-by-side comparison/ })).toContainText('SEMAGLUTIDE');
});

test('analytics dashboard renders charts from the data', async ({ page }) => {
  await page.goto('#/analytics');
  await expect(page.getByRole('heading', { name: 'Applications by year of first listed approval' })).toBeVisible();
  await expect(page.getByRole('img', { name: /Column chart/ }).first()).toBeVisible();
  await page.getByText('Show data table').first().click();
  await expect(page.getByRole('cell', { name: '2015' }).first()).toBeVisible();
});

test('methodology lists sources and the dataset checksum', async ({ page }) => {
  await page.goto('#/methodology');
  await expect(page.getByRole('heading', { name: 'Data sources', exact: true })).toBeVisible();
  await expect(page.getByText(/^[0-9a-f]{64}$/)).toBeVisible();
  await expect(page.getByRole('link', { name: /Orange Book Data Files/ })).toHaveAttribute(
    'href',
    'https://www.fda.gov/drugs/drug-approvals-and-databases/orange-book-data-files',
  );
  await expect(page.getByText(/Even if the ZIP is unchanged, check FDA/)).toBeVisible();
  await expect(page.getByText(/A code-only update keeps the original ZIP provenance/)).toBeVisible();
});

test('unknown routes and applications show not found', async ({ page }) => {
  await page.goto('#/nope');
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  await page.goto('#/application/N999999');
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
});

test('mobile navigation menu works and pages do not overflow horizontally', async ({ page }) => {
  test.skip(!isMobile(page), 'Mobile only');
  await page.goto('');
  await page.getByRole('button', { name: 'Open menu' }).click();
  await page.locator('#mobile-nav').getByRole('link', { name: 'Analytics' }).click();
  await expect(page).toHaveURL(/#\/analytics/);
  for (const hash of ['', '#/search?q=insulin', '#/application/N202155', '#/analytics', '#/methodology', '#/compare?ids=N202155,N021366']) {
    await page.goto(hash);
    await page.waitForLoadState('networkidle');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `horizontal overflow on "${hash}"`).toBeLessThanOrEqual(0);
  }
});

for (const [name, hash] of [
  ['home', ''],
  ['search', '#/search?q=eliquis'],
  ['application', '#/application/N202155'],
  ['application with product-specific patent flags', '#/application/N213051'],
  ['compare', '#/compare?ids=N202155,N021366'],
  ['analytics', '#/analytics'],
  ['methodology', '#/methodology'],
]) {
  test(`no serious accessibility violations: ${name}`, async ({ page }) => {
    await page.goto(hash);
    await page.waitForLoadState('networkidle');
    await expect(page.getByRole('main')).toBeVisible();
    if (name === 'methodology') await expect(page.getByText('Independent verification of the current dataset')).toBeAttached();
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(serious.map((v) => `${v.id}: ${v.help} (${v.nodes.length}) ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
  });
}
