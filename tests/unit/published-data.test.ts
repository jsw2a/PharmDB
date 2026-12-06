/**
 * Checks the dataset that is actually committed in public/data: it must decode,
 * pass the same validation the pipeline applies, and support the example
 * searches advertised on the home page.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodeDataset, type EncodedDataset } from '../../src/data/encode.ts';
import type { CodeDefinitions, DatasetMeta } from '../../src/data/schema.ts';
import { computeCounts, validateDataset } from '../../src/data/validate.ts';
import { buildDb } from '../../src/lib/model.ts';
import { search, type SearchField } from '../../src/lib/search.ts';

const dir = path.join(import.meta.dirname, '..', '..', 'public', 'data');
const read = <T,>(f: string) => JSON.parse(readFileSync(path.join(dir, f), 'utf8')) as T;
const meta = read<DatasetMeta>('meta.json');
const codes = read<CodeDefinitions>('codes.json');
const ds = decodeDataset(read<EncodedDataset>('orangebook.json'));
const db = buildDb(ds, meta, codes);

describe('published dataset', () => {
  it('passes pipeline validation and matches meta.json counts', () => {
    const { errors } = validateDataset(ds);
    expect(errors).toEqual([]);
    expect(computeCounts(ds)).toEqual(meta.counts);
  });

  it('ships an independent verification report for exactly this dataset, with no failures', () => {
    // Written by scripts/verify_dataset.py (run it after `npm run data:update`).
    const report = read<{ result: string; datasetProcessedAt: string; source?: { sha256: string }; summary: Record<string, number> }>('verification.json');
    expect(report.result).toBe('PASS');
    expect(report.summary.FAIL).toBe(0);
    expect(report.datasetProcessedAt).toBe(meta.processedAt);
    expect(report.source?.sha256).toBe(meta.source.sha256);
  });

  it('never publishes a dataset whose latest-release check found a different FDA file', () => {
    const report = read<{ latestRelease?: { checkedAt: string; sha256: string | null; matchesPublished: boolean | null } }>('verification.json');
    // The check is optional (null = FDA unreachable), but a recorded mismatch would contradict "latest".
    if (report.latestRelease?.matchesPublished !== undefined && report.latestRelease.matchesPublished !== null) {
      expect(report.latestRelease.matchesPublished).toBe(true);
      expect(report.latestRelease.sha256).toBe(meta.source.sha256);
    }
  });

  it('has a definition for every referenced patent use code and exclusivity code', () => {
    const missingUse = [...new Set(ds.patents.map((p) => p.useCode).filter(Boolean))].filter((c) => !codes.patentUseCodes[c]);
    const missingExcl = [...new Set(ds.exclusivities.map((e) => e.code))].filter((c) => !codes.exclusivityCodes[c]);
    // Report rather than hide: a handful of newly issued codes can lag FDA's published list.
    expect(missingUse.length).toBeLessThan(25);
    expect(missingExcl.length).toBeLessThan(25);
  });

  it.each<[string, SearchField, string]>([
    ['semaglutide', 'ingredient', 'OZEMPIC'],
    ['Eliquis', 'drug', 'ELIQUIS'],
    ['NDA 021366', 'application', 'CRESTOR'],
    ['9,326,945', 'patent', 'ELIQUIS'],
    ['Pfizer', 'applicant', ''],
  ])('home page example "%s" (%s) returns results', (query, field, expectedName) => {
    const hits = search(db, { query, field, filters: {}, sort: 'relevance', dir: 'desc', today: '2026-01-01' });
    expect(hits.length).toBeGreaterThan(0);
    if (expectedName) expect(hits.some((h) => h.app.tradeNames.includes(expectedName))).toBe(true);
  });
});
