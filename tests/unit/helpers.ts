import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseExclusivity, parsePatents, parseProducts } from '../../src/data/parse.ts';
import type { CodeDefinitions, Dataset, DatasetMeta } from '../../src/data/schema.ts';
import { computeCounts } from '../../src/data/validate.ts';
import { buildDb, type Db } from '../../src/lib/model.ts';

const fixture = (name: string) => readFileSync(path.join(import.meta.dirname, '..', 'fixtures', name), 'latin1');

/** A small dataset made of real FDA rows (Colazal, Crestor, Eliquis, one ANDA, one pre-1982 OTC product). */
export function fixtureDataset(): Dataset {
  return {
    products: parseProducts(fixture('products.txt')),
    patents: parsePatents(fixture('patent.txt')),
    exclusivities: parseExclusivity(fixture('exclusivity.txt')),
  };
}

export function fixtureDb(): Db {
  const ds = fixtureDataset();
  const meta: DatasetMeta = {
    schemaVersion: 1,
    source: { pageUrl: '', downloadUrl: '', fileName: 'fixture.zip', lastModified: null, sha256: 'x', bytes: 0, retrievedAt: '' },
    codeDefinitions: { patentUseCodesUrl: '', exclusivityCodesUrl: '', retrievedAt: null },
    processedAt: '2026-12-01T00:00:00Z',
    counts: computeCounts(ds),
    latestApprovalDate: null,
    latestPatentSubmissionDate: null,
  };
  const codes: CodeDefinitions = { patentUseCodes: { 'U-141': 'TREATMENT OF ULCERATIVE COLITIS' }, exclusivityCodes: { NPP: 'NEW PATIENT POPULATION' } };
  return buildDb(ds, meta, codes);
}
