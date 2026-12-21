import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { zipSync } from 'fflate';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { fileNameFromDisposition, loadCodeDefinitions, run } from '../../scripts/update-data.ts';
import { fixtureDataset } from './helpers.ts';

const fixtures = path.join(import.meta.dirname, '..', 'fixtures');
const work = mkdtempSync(path.join(tmpdir(), 'pharmdb-pipeline-'));

function fixtureZip(): string {
  const zip = zipSync({
    'products.txt': readFileSync(path.join(fixtures, 'products.txt')),
    'patent.txt': readFileSync(path.join(fixtures, 'patent.txt')),
    'exclusivity.txt': readFileSync(path.join(fixtures, 'exclusivity.txt')),
    // Pad the archive past the pipeline's minimum-size sanity check.
    'padding.bin': new Uint8Array(150_000).map((_, i) => (i * 7919) % 251),
  }, { level: 0 });
  const file = path.join(work, 'EOBZIP_TEST.zip');
  writeFileSync(file, zip);
  return file;
}

function seedPublished(dir: string, sha256: string) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'orangebook.json'), '{"previous":true}');
  writeFileSync(path.join(dir, 'codes.json'), '{}');
  writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({ schemaVersion: 1, source: { sha256, fileName: 'OLD.zip' }, counts: null }));
}

describe('data pipeline (scripts/update-data.ts)', () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  afterAll(() => vi.restoreAllMocks());

  it('keeps the published dataset when validation fails', async () => {
    const zip = fixtureZip();
    const outDir = path.join(work, 'fail', 'data');
    seedPublished(outDir, 'different-checksum');
    // The 11-row fixture is far below the production minimums, so validation must fail.
    await expect(run({ force: false, zip, skipCodes: true, outDir })).rejects.toThrow(/validation failed/);
    expect(readFileSync(path.join(outDir, 'orangebook.json'), 'utf8')).toBe('{"previous":true}');
    expect(readdirSync(path.dirname(outDir))).toEqual(['data']); // no staging/backup directories left behind
  });

  it('does nothing when the FDA file is unchanged', async () => {
    const zip = fixtureZip();
    const sha = createHash('sha256').update(readFileSync(zip)).digest('hex');
    const outDir = path.join(work, 'same', 'data');
    seedPublished(outDir, sha);
    await expect(run({ force: false, zip, skipCodes: true, outDir })).resolves.toBe('unchanged');
    expect(readFileSync(path.join(outDir, 'orangebook.json'), 'utf8')).toBe('{"previous":true}');
  });

  it('rejects an archive that is missing a required file', async () => {
    const file = path.join(work, 'bad.zip');
    writeFileSync(file, zipSync({ 'products.txt': readFileSync(path.join(fixtures, 'products.txt')), 'pad.bin': new Uint8Array(150_000).map((_, i) => i % 256) }, { level: 0 }));
    const outDir = path.join(work, 'bad', 'data');
    seedPublished(outDir, 'x');
    await expect(run({ force: true, zip: file, skipCodes: true, outDir })).rejects.toThrow(/does not contain patent.txt/);
    expect(readFileSync(path.join(outDir, 'orangebook.json'), 'utf8')).toBe('{"previous":true}');
  });

  it('rejects a corrupted (truncated) download and an HTML error page served instead of the ZIP', async () => {
    const good = readFileSync(fixtureZip());
    const truncated = path.join(work, 'truncated.zip');
    writeFileSync(truncated, good.subarray(0, Math.floor(good.length * 0.8)));
    const htmlPage = path.join(work, 'error-page.zip');
    writeFileSync(htmlPage, `<!DOCTYPE html><html><body>${'Service unavailable. '.repeat(10_000)}</body></html>`);
    for (const zip of [truncated, htmlPage]) {
      const outDir = path.join(work, `corrupt-${path.basename(zip)}`, 'data');
      seedPublished(outDir, 'x');
      await expect(run({ force: true, zip, skipCodes: true, outDir })).rejects.toThrow();
      expect(readFileSync(path.join(outDir, 'orangebook.json'), 'utf8')).toBe('{"previous":true}');
      expect(readdirSync(path.dirname(outDir))).toEqual(['data']);
    }
  });

  it('rejects an unexpected file format (FDA changed a column)', async () => {
    const products = readFileSync(path.join(fixtures, 'products.txt'), 'latin1').replace('Applicant_Full_Name', 'Applicant_Name');
    const file = path.join(work, 'format.zip');
    writeFileSync(file, zipSync({
      'products.txt': new TextEncoder().encode(products),
      'patent.txt': readFileSync(path.join(fixtures, 'patent.txt')),
      'exclusivity.txt': readFileSync(path.join(fixtures, 'exclusivity.txt')),
      'pad.bin': new Uint8Array(150_000).map((_, i) => (i * 31) % 256),
    }, { level: 0 }));
    const outDir = path.join(work, 'format', 'data');
    seedPublished(outDir, 'x');
    await expect(run({ force: true, zip: file, skipCodes: true, outDir })).rejects.toThrow(/unexpected header/);
    expect(readFileSync(path.join(outDir, 'orangebook.json'), 'utf8')).toBe('{"previous":true}');
  });
});

describe('code definitions (loadCodeDefinitions)', () => {
  const ds = fixtureDataset();
  const used = [...new Set(ds.patents.map((p) => p.useCode).filter(Boolean))];
  const table = (rows: [string, string][]) => rows.map(([c, d]) => `<tr><td>${c}</td><td>${d}</td></tr>`).join('');
  // Complete-looking FDA pages: every used code plus filler rows past the completeness thresholds.
  const useHtml = table([...used.map((c): [string, string] => [c, `FRESH ${c}`]), ...Array.from({ length: 1000 }, (_, i): [string, string] => [`U-9${i}`, 'X'])]);
  const exclHtml = table([['NCE', 'NEW CHEMICAL ENTITY'], ...Array.from({ length: 30 }, (_, i): [string, string] => [`Z-${i}`, 'X'])]);
  const previous = { patentUseCodes: Object.fromEntries(used.map((c) => [c, `OLD ${c}`])), exclusivityCodes: { NCE: 'OLD NCE', RETIRED: 'OLD' } };

  it('replaces previous definitions entirely when FDA lists are fetched', async () => {
    const fetcher = async (url: string) => (url.includes('patent') ? useHtml : exclHtml);
    const { codes, retrievedAt } = await loadCodeDefinitions(ds, false, previous, fetcher);
    expect(retrievedAt).not.toBeNull();
    for (const c of used) expect(codes.patentUseCodes[c]).toBe(`FRESH ${c}`);
    expect(codes.exclusivityCodes.NCE).toBe('NEW CHEMICAL ENTITY');
    expect(codes.exclusivityCodes.RETIRED).toBeUndefined();
  });

  it('keeps the previous definitions when FDA is unreachable or returns an incomplete list', async () => {
    for (const fetcher of [
      async () => { throw new Error('HTTP 503'); },
      async () => '<html>maintenance</html>',
    ]) {
      const { codes, retrievedAt } = await loadCodeDefinitions(ds, false, previous, fetcher);
      expect(retrievedAt).toBeNull();
      for (const c of used) expect(codes.patentUseCodes[c]).toBe(`OLD ${c}`);
    }
  });
});

describe('code-only pipeline updates', () => {
  // A generated ZIP above the real validation thresholds. The rows are
  // synthetic, used only in this test, and are never published.
  function largeFixtureZip(): string {
    const appNo = (i: number) => String(i + 100000);
    const rows = (name: string, count: number, row: (i: number) => string) => [
      readFileSync(path.join(fixtures, name), 'latin1').split(/\r?\n/)[0],
      ...Array.from({ length: count }, (_, i) => row(i)),
    ].join('\n') + '\n';
    const zip = zipSync({
      'products.txt': new TextEncoder().encode(rows('products.txt', 30_000, (i) =>
        `TEST INGREDIENT~TABLET;ORAL~TEST PRODUCT~TEST APPLICANT~1MG~N~${appNo(i)}~001~~Jan 1, 2020~Yes~No~RX~TEST APPLICANT`)),
      'patent.txt': new TextEncoder().encode(rows('patent.txt', 10_000, (i) =>
        `N~${appNo(i)}~001~1234567~Jan 1, 2030~~~U-141~~`)),
      'exclusivity.txt': new TextEncoder().encode(rows('exclusivity.txt', 1_000, (i) =>
        `N~${appNo(i)}~001~NPP~Jan 1, 2030`)),
    }, { level: 0 });
    const file = path.join(work, 'EOBZIP_CODES_TEST.zip');
    writeFileSync(file, zip);
    return file;
  }

  it('refreshes changed definitions with the same ZIP, but does not republish for identical or unavailable lists', async () => {
    const zip = largeFixtureZip();
    const outDir = path.join(work, 'code-only', 'data');
    const opts = { force: false, zip, skipCodes: false, outDir };
    const read = (file: string) => readFileSync(path.join(outDir, file), 'utf8');
    let useDefinition = 'OLD TEST DEFINITION';
    let unavailable = false;
    const useTable = () => [
      ['U-141', useDefinition],
      ...Array.from({ length: 1000 }, (_, i) => [`U-9${i}`, 'FILLER']),
    ].map(([code, definition]) => `<tr><td>${code}</td><td>${definition}</td></tr>`).join('');
    const exclTable = [
      ['NPP', 'TEST EXCLUSIVITY'],
      ...Array.from({ length: 30 }, (_, i) => [`Z-${i}`, 'FILLER']),
    ].map(([code, definition]) => `<tr><td>${code}</td><td>${definition}</td></tr>`).join('');
    const mockFetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) =>
      new Response(unavailable ? '<html>maintenance</html>' : String(url).includes('patent') ? useTable() : exclTable));
    try {
      expect(await run(opts)).toBe('updated');
      const originalData = read('orangebook.json');
      const originalMeta = JSON.parse(read('meta.json'));
      expect(JSON.parse(read('codes.json')).patentUseCodes['U-141']).toBe(useDefinition);

      // FDA corrects a definition without replacing the monthly archive.
      useDefinition = 'CORRECTED TEST DEFINITION';
      mockFetch.mockClear();
      expect(await run(opts)).toBe('updated');
      expect(mockFetch).toHaveBeenCalledTimes(2);
      expect(JSON.parse(read('codes.json')).patentUseCodes['U-141']).toBe(useDefinition);
      expect(read('orangebook.json')).toBe(originalData);
      const updatedMeta = JSON.parse(read('meta.json'));
      expect(updatedMeta.source).toEqual(originalMeta.source);
      expect(updatedMeta.processedAt).not.toBe(originalMeta.processedAt);

      const snapshot = ['orangebook.json', 'codes.json', 'meta.json'].map(read);
      mockFetch.mockClear();
      expect(await run(opts)).toBe('unchanged');
      expect(mockFetch).toHaveBeenCalledTimes(2);
      expect(['orangebook.json', 'codes.json', 'meta.json'].map(read)).toEqual(snapshot);

      unavailable = true;
      expect(await run(opts)).toBe('unchanged');
      expect(['orangebook.json', 'codes.json', 'meta.json'].map(read)).toEqual(snapshot);
      expect(readdirSync(path.dirname(outDir))).toEqual(['data']);
    } finally {
      mockFetch.mockRestore();
    }
  }, 20_000);
});

describe('fileNameFromDisposition', () => {
  it('accepts FDA file names and rejects anything that is not a plain file name', () => {
    expect(fileNameFromDisposition('inline; filename=EOBZIP_2026_10.zip')).toBe('EOBZIP_2026_10.zip');
    expect(fileNameFromDisposition('attachment; filename="EOBZIP_2026_11.zip"')).toBe('EOBZIP_2026_11.zip');
    expect(fileNameFromDisposition(null)).toBeNull();
    expect(fileNameFromDisposition('attachment; filename="../../src/main.tsx"')).toBeNull();
    expect(fileNameFromDisposition("attachment; filename*=UTF-8''%2E%2E%2Fx.zip")).toBeNull();
    expect(fileNameFromDisposition('attachment; filename="a$(curl evil).zip"')).toBeNull();
  });
});
