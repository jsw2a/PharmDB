/**
 * Proves that the independent verifier (scripts/verify_dataset.py) actually
 * catches errors: it must pass a correctly published fixture dataset and fail
 * every one of a set of deliberate corruptions. Requires python3.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { encodeDataset, type EncodedDataset } from '../../src/data/encode.ts';
import type { CodeDefinitions, DatasetMeta } from '../../src/data/schema.ts';
import { computeCounts } from '../../src/data/validate.ts';
import { fixtureDataset } from './helpers.ts';

const root = path.join(import.meta.dirname, '..', '..');
const fixtures = path.join(root, 'tests', 'fixtures');
const work = mkdtempSync(path.join(tmpdir(), 'pharmdb-verifier-'));

const zipBytes = zipSync({
  'products.txt': readFileSync(path.join(fixtures, 'products.txt')),
  'patent.txt': readFileSync(path.join(fixtures, 'patent.txt')),
  'exclusivity.txt': readFileSync(path.join(fixtures, 'exclusivity.txt')),
});
const zipPath = path.join(work, 'EOBZIP_FIXTURE.zip');
writeFileSync(zipPath, zipBytes);

interface Published {
  encoded: EncodedDataset;
  meta: DatasetMeta;
  codes: CodeDefinitions;
}

function published(): Published {
  const ds = fixtureDataset();
  const usedUse = [...new Set(ds.patents.map((p) => p.useCode).filter(Boolean))];
  return {
    encoded: encodeDataset(ds),
    codes: { patentUseCodes: Object.fromEntries(usedUse.map((c) => [c, `DEFINITION ${c}`])), exclusivityCodes: {} },
    meta: {
      schemaVersion: 1,
      source: {
        pageUrl: '', downloadUrl: '', fileName: 'EOBZIP_FIXTURE.zip', lastModified: null,
        sha256: createHash('sha256').update(zipBytes).digest('hex'), bytes: zipBytes.length, retrievedAt: '',
      },
      codeDefinitions: { patentUseCodesUrl: '', exclusivityCodesUrl: '', retrievedAt: null },
      processedAt: '',
      counts: computeCounts(ds),
      latestApprovalDate: ds.products.map((p) => p.approvalDate).filter((d): d is string => !!d).sort().at(-1) ?? null,
      latestPatentSubmissionDate: ds.patents.map((p) => p.submissionDate).filter((d): d is string => !!d).sort().at(-1) ?? null,
    },
  };
}

let n = 0;
function verify(p: Published): { code: number; out: string } {
  const dir = path.join(work, `case-${n++}`);
  mkdirSync(dir);
  writeFileSync(path.join(dir, 'orangebook.json'), JSON.stringify(p.encoded));
  writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(p.meta));
  writeFileSync(path.join(dir, 'codes.json'), JSON.stringify(p.codes));
  try {
    const out = execFileSync('python3', ['-I', path.join(root, 'scripts', 'verify_dataset.py'), '--zip', zipPath, '--data', dir, '--codes', 'skip'], { encoding: 'utf8' });
    return { code: 0, out };
  } catch (err) {
    const e = err as { status: number; stdout: string };
    return { code: e.status, out: e.stdout };
  }
}

/** Replaces the dictionary value used by the first row of a column. */
function setFirst(table: EncodedDataset['patents'], column: string, value: string | boolean | null) {
  const col = table.columns[column];
  col.d.push(value);
  col.i[0] = col.d.length - 1;
}

describe('independent verifier (scripts/verify_dataset.py)', () => {
  it('passes a correctly published dataset', () => {
    const r = verify(published());
    expect(r.out).toContain('every published record equals an FDA record');
    expect(r.out).not.toContain('[FAIL');
    expect(r.code).toBe(0);
  });

  const corruptions: [string, (p: Published) => void, RegExp][] = [
    ['a changed patent expiration date', (p) => setFirst(p.encoded.patents, 'expireDate', '2099-01-01'), /FAIL.*patent rows/],
    ['a flipped delist flag', (p) => setFirst(p.encoded.patents, 'delistRequested', true), /FAIL.*patent rows/],
    ['a changed therapeutic equivalence code', (p) => setFirst(p.encoded.products, 'teCode', 'AB9'), /FAIL.*products/],
    ['a changed exclusivity code', (p) => setFirst(p.encoded.exclusivities, 'code', 'NCE'), /FAIL.*exclusivity rows/],
    [
      'a deleted product',
      (p) => {
        p.encoded.products.length -= 1;
        for (const c of Object.values(p.encoded.products.columns)) c.i.pop();
      },
      /FAIL.*products/,
    ],
    [
      'a fabricated (duplicated) exclusivity row',
      (p) => {
        p.encoded.exclusivities.length += 1;
        for (const c of Object.values(p.encoded.exclusivities.columns)) c.i.push(c.i[0]);
      },
      /FAIL.*exclusivity rows/,
    ],
    ['a wrong count in meta.json', (p) => (p.meta.counts.distinctPatents += 1), /FAIL.*meta.json counts/],
    ['a checksum that does not match the FDA file', (p) => (p.meta.source.sha256 = '0'.repeat(64)), /FAIL.*checksum/],
    ['an invented patent use code definition', (p) => (p.codes.patentUseCodes['U-99999'] = 'INVENTED'), /FAIL.*only patent use codes referenced/],
  ];

  it.each(corruptions)('fails on %s', (_label, corrupt, expected) => {
    const p = published();
    corrupt(p);
    const r = verify(p);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(expected);
  });
});
