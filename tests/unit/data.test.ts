import { describe, expect, it } from 'vitest';
import { decodeDataset, decodeTable, encodeDataset, encodeTable } from '../../src/data/encode.ts';
import type { Dataset } from '../../src/data/schema.ts';
import { computeCounts, validateDataset } from '../../src/data/validate.ts';
import { fixtureDataset } from './helpers.ts';

describe('columnar encoding', () => {
  it('round-trips the dataset exactly', () => {
    const ds = fixtureDataset();
    const decoded = decodeDataset(JSON.parse(JSON.stringify(encodeDataset(ds))));
    expect(decoded).toEqual(ds);
  });

  it('stores each distinct value once per column', () => {
    const table = encodeTable(
      [
        { a: 'X', b: true },
        { a: 'X', b: false },
        { a: 'Y', b: true },
      ],
      ['a', 'b'],
    );
    expect(table.columns.a).toEqual({ d: ['X', 'Y'], i: [0, 0, 1] });
    expect(table.columns.b).toEqual({ d: [true, false], i: [0, 1, 0] });
  });

  it('rejects corrupt indexes and unknown schema versions', () => {
    expect(() => decodeTable({ length: 1, columns: { a: { d: ['X'], i: [3] } } })).toThrow(/Corrupt/);
    const enc = encodeDataset(fixtureDataset());
    expect(() => decodeDataset({ ...enc, schemaVersion: 99 })).toThrow(/schema version/);
  });
});

describe('validateDataset', () => {
  it('flags datasets that are too small (fixture is far below production minimums)', () => {
    const { errors } = validateDataset(fixtureDataset());
    expect(errors.some((e) => e.startsWith('products: only'))).toBe(true);
  });

  it('detects orphan patents and duplicate product keys', () => {
    const ds = fixtureDataset();
    const broken: Dataset = {
      ...ds,
      products: [...ds.products, ds.products[0]],
      patents: [...ds.patents, { ...ds.patents[0], applNo: '999999' }],
    };
    const { errors } = validateDataset(broken);
    expect(errors.some((e) => e.includes('duplicate application/product keys'))).toBe(true);
    expect(errors.some((e) => e.startsWith('patents:') && e.includes('do not match any product'))).toBe(true);
  });

  it('refuses a dataset that shrank sharply versus the previous release', () => {
    const ds = fixtureDataset();
    const previous = { ...computeCounts(ds), products: ds.products.length * 2 };
    const { errors } = validateDataset(ds, previous);
    expect(errors.some((e) => e.includes('refusing to publish'))).toBe(true);
  });

  it('computes counts, treating *PED rows as the same patent', () => {
    const c = computeCounts(fixtureDataset());
    expect(c.products).toBe(11);
    expect(c.applications).toBe(5);
    expect(c.ndaApplications).toBe(4);
    expect(c.andaApplications).toBe(1);
    // 7625884, 7452872 (Colazal), 6967208, 9326945 (Eliquis)
    expect(c.distinctPatents).toBe(4);
  });
});
