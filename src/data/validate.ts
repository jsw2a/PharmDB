/**
 * Dataset validation run by the pipeline before a new dataset may replace the
 * published one. Errors block publication; warnings are reported only.
 */
import type { Dataset, DatasetMeta } from './schema.ts';

export const MIN_ROWS = { products: 30000, patents: 10000, exclusivities: 1000 } as const;

/** A new dataset may not shrink by more than this fraction versus the previous one. */
export const MAX_SHRINK_FRACTION = 0.1;

/** At most this fraction of patent/exclusivity rows may fail to join to a product. */
export const MAX_ORPHAN_FRACTION = 0.005;

export interface ValidationResult {
  errors: string[];
  warnings: string[];
}

export type Counts = DatasetMeta['counts'];

export const productKey = (applType: string, applNo: string, productNo: string) =>
  `${applType}${applNo}-${productNo}`;
export const applicationKey = (applType: string, applNo: string) => `${applType}${applNo}`;

export function computeCounts(ds: Dataset): Counts {
  const apps = new Set<string>();
  let nda = 0;
  let anda = 0;
  for (const p of ds.products) {
    const key = applicationKey(p.applType, p.applNo);
    if (!apps.has(key)) {
      apps.add(key);
      if (p.applType === 'N') nda++;
      else anda++;
    }
  }
  return {
    products: ds.products.length,
    applications: apps.size,
    ndaApplications: nda,
    andaApplications: anda,
    patentRows: ds.patents.length,
    distinctPatents: new Set(ds.patents.map((p) => p.patentNo.replace(/\*PED$/, ''))).size,
    exclusivityRows: ds.exclusivities.length,
    ingredients: new Set(ds.products.map((p) => p.ingredient)).size,
  };
}

export function validateDataset(ds: Dataset, previous?: Counts | null): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  const sizes = { products: ds.products.length, patents: ds.patents.length, exclusivities: ds.exclusivities.length };
  for (const [name, min] of Object.entries(MIN_ROWS) as [keyof typeof MIN_ROWS, number][]) {
    if (sizes[name] < min) errors.push(`${name}: only ${sizes[name]} rows (minimum expected ${min})`);
  }

  // Unique product keys.
  const keys = new Set<string>();
  let dupes = 0;
  for (const p of ds.products) {
    const k = productKey(p.applType, p.applNo, p.productNo);
    if (keys.has(k)) dupes++;
    keys.add(k);
    if (!p.ingredient) errors.push(`product ${k} has no active ingredient`);
    if (!p.tradeName) errors.push(`product ${k} has no trade name`);
  }
  if (dupes > 0) errors.push(`products: ${dupes} duplicate application/product keys`);

  // Referential integrity: patents and exclusivities must refer to listed products.
  const orphanCheck = (label: string, rows: { applType: string; applNo: string; productNo: string }[]) => {
    const orphans = rows.filter((r) => !keys.has(productKey(r.applType, r.applNo, r.productNo)));
    if (orphans.length === 0) return;
    const fraction = orphans.length / Math.max(rows.length, 1);
    const sample = orphans
      .slice(0, 3)
      .map((o) => productKey(o.applType, o.applNo, o.productNo))
      .join(', ');
    const msg = `${label}: ${orphans.length} rows do not match any product (e.g. ${sample})`;
    if (fraction > MAX_ORPHAN_FRACTION) errors.push(msg);
    else warnings.push(msg);
  };
  orphanCheck('patents', ds.patents);
  orphanCheck('exclusivities', ds.exclusivities);

  // Exact duplicate rows are suspicious but not fatal.
  const patentRowKeys = new Set(ds.patents.map((p) => JSON.stringify(p)));
  if (patentRowKeys.size !== ds.patents.length) {
    warnings.push(`patents: ${ds.patents.length - patentRowKeys.size} exact duplicate rows`);
  }

  // Guard against truncated downloads: compare with the previous published dataset.
  if (previous) {
    const current = computeCounts(ds);
    const pairs: [string, number, number][] = [
      ['products', current.products, previous.products],
      ['patent rows', current.patentRows, previous.patentRows],
      ['exclusivity rows', current.exclusivityRows, previous.exclusivityRows],
    ];
    for (const [label, now, before] of pairs) {
      if (before > 0 && now < before * (1 - MAX_SHRINK_FRACTION)) {
        errors.push(
          `${label} fell from ${before} to ${now} (more than ${MAX_SHRINK_FRACTION * 100}% drop); refusing to publish`,
        );
      }
    }
  }

  return { errors, warnings };
}
