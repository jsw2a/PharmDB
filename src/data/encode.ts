/**
 * Compact, lossless columnar encoding for the client-side dataset.
 *
 * Every column is dictionary-encoded: distinct values are stored once in `d`
 * and each row stores an index into `d`. Orange Book columns are highly
 * repetitive (routes, dosage forms, applicants, dates), so this shrinks the
 * JSON the browser has to download and parse by roughly two thirds compared
 * with an array of objects.
 */
import type { Dataset } from './schema.ts';
import { SCHEMA_VERSION } from './schema.ts';

export type Scalar = string | number | boolean | null;

export interface EncodedColumn {
  d: Scalar[];
  i: number[];
}

export interface EncodedTable {
  length: number;
  columns: Record<string, EncodedColumn>;
}

export interface EncodedDataset {
  schemaVersion: number;
  products: EncodedTable;
  patents: EncodedTable;
  exclusivities: EncodedTable;
}

export function encodeTable<T extends object>(rows: readonly T[], keys: readonly (keyof T & string)[]): EncodedTable {
  const columns: Record<string, EncodedColumn> = {};
  for (const key of keys) {
    const dict: Scalar[] = [];
    const lookup = new Map<Scalar, number>();
    const idx = new Array<number>(rows.length);
    for (let r = 0; r < rows.length; r++) {
      const value = rows[r][key] as Scalar;
      let pos = lookup.get(value);
      if (pos === undefined) {
        pos = dict.length;
        dict.push(value);
        lookup.set(value, pos);
      }
      idx[r] = pos;
    }
    columns[key] = { d: dict, i: idx };
  }
  return { length: rows.length, columns };
}

export function decodeTable<T>(table: EncodedTable): T[] {
  const keys = Object.keys(table.columns);
  const cols = keys.map((k) => table.columns[k]);
  const out = new Array<T>(table.length);
  for (let r = 0; r < table.length; r++) {
    const obj: Record<string, Scalar> = {};
    for (let c = 0; c < keys.length; c++) {
      const col = cols[c];
      const pos = col.i[r];
      if (pos === undefined || pos < 0 || pos >= col.d.length) {
        throw new Error(`Corrupt dataset: column "${keys[c]}" row ${r} has invalid index`);
      }
      obj[keys[c]] = col.d[pos];
    }
    out[r] = obj as T;
  }
  return out;
}

const PRODUCT_KEYS = [
  'ingredient', 'dosageForm', 'route', 'tradeName', 'applicant', 'strength', 'applType',
  'applNo', 'productNo', 'teCode', 'approvalDate', 'rld', 'rs', 'status', 'applicantFullName',
] as const;
const PATENT_KEYS = [
  'applType', 'applNo', 'productNo', 'patentNo', 'expireDate', 'drugSubstance',
  'drugProduct', 'useCode', 'delistRequested', 'submissionDate',
] as const;
const EXCLUSIVITY_KEYS = ['applType', 'applNo', 'productNo', 'code', 'expireDate'] as const;

export function encodeDataset(ds: Dataset): EncodedDataset {
  return {
    schemaVersion: SCHEMA_VERSION,
    products: encodeTable(ds.products, PRODUCT_KEYS),
    patents: encodeTable(ds.patents, PATENT_KEYS),
    exclusivities: encodeTable(ds.exclusivities, EXCLUSIVITY_KEYS),
  };
}

export function decodeDataset(enc: EncodedDataset): Dataset {
  if (enc.schemaVersion !== SCHEMA_VERSION) {
    throw new Error(`Unsupported dataset schema version ${enc.schemaVersion} (expected ${SCHEMA_VERSION})`);
  }
  return {
    products: decodeTable(enc.products),
    patents: decodeTable(enc.patents),
    exclusivities: decodeTable(enc.exclusivities),
  };
}
