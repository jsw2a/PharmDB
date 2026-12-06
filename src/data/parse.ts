/**
 * Parsers for the FDA Orange Book tilde-delimited data files.
 *
 * Pure functions with no Node or browser dependencies so the same code is
 * used by the data pipeline (scripts/) and by unit tests.
 */
import type { ApplType, ExclusivityRecord, MarketStatus, PatentRecord, Product } from './schema.ts';

export const PRODUCTS_HEADER = [
  'Ingredient',
  'DF;Route',
  'Trade_Name',
  'Applicant',
  'Strength',
  'Appl_Type',
  'Appl_No',
  'Product_No',
  'TE_Code',
  'Approval_Date',
  'RLD',
  'RS',
  'Type',
  'Applicant_Full_Name',
] as const;

export const PATENT_HEADER = [
  'Appl_Type',
  'Appl_No',
  'Product_No',
  'Patent_No',
  'Patent_Expire_Date_Text',
  'Drug_Substance_Flag',
  'Drug_Product_Flag',
  'Patent_Use_Code',
  'Delist_Flag',
  'Submission_Date',
] as const;

export const EXCLUSIVITY_HEADER = [
  'Appl_Type',
  'Appl_No',
  'Product_No',
  'Exclusivity_Code',
  'Exclusivity_Date',
] as const;

export class ParseError extends Error {
  constructor(
    public readonly file: string,
    public readonly line: number,
    message: string,
  ) {
    super(`${file}, line ${line}: ${message}`);
    this.name = 'ParseError';
  }
}

/** Splits a tilde-delimited file, checking the header and field count. */
export function parseTildeFile(text: string, header: readonly string[], file: string): string[][] {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  while (lines.length > 0 && lines[lines.length - 1].trim() === '') lines.pop();
  if (lines.length === 0) throw new ParseError(file, 1, 'file is empty');

  const actualHeader = lines[0].split('~').map((h) => h.trim());
  if (actualHeader.length !== header.length || actualHeader.some((h, i) => h !== header[i])) {
    throw new ParseError(
      file,
      1,
      `unexpected header. Expected "${header.join('~')}", got "${actualHeader.join('~')}"`,
    );
  }

  const rows: string[][] = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === '') continue;
    const fields = line.split('~').map((f) => f.trim());
    if (fields.length !== header.length) {
      throw new ParseError(file, i + 1, `expected ${header.length} fields, found ${fields.length}`);
    }
    rows.push(fields);
  }
  return rows;
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

/**
 * Parses FDA's "Mmm d, yyyy" dates (e.g. "Aug 24, 2026") into ISO "2026-08-24".
 * Returns null for anything that is not a real calendar date.
 */
export function parseFdaDate(value: string): string | null {
  const m = /^([A-Za-z]{3})\s+(\d{1,2}),\s*(\d{4})$/.exec(value.trim());
  if (!m) return null;
  const month = MONTHS[m[1].toLowerCase()];
  const day = Number(m[2]);
  const year = Number(m[3]);
  if (!month || day < 1) return null;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day > daysInMonth) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export const PRE_1982_TEXT = 'Approved Prior to Jan 1, 1982';

function requireApplType(value: string, file: string, line: number): ApplType {
  if (value === 'N' || value === 'A') return value;
  throw new ParseError(file, line, `invalid application type "${value}"`);
}

function requireDigits(value: string, length: number, label: string, file: string, line: number): string {
  if (!new RegExp(`^\\d{${length}}$`).test(value)) {
    throw new ParseError(file, line, `invalid ${label} "${value}" (expected ${length} digits)`);
  }
  return value;
}

function requireDate(value: string, label: string, file: string, line: number): string {
  const iso = parseFdaDate(value);
  if (!iso) throw new ParseError(file, line, `invalid ${label} "${value}"`);
  return iso;
}

function yesNo(value: string, file: string, line: number, label: string): boolean {
  if (value === 'Yes') return true;
  if (value === 'No') return false;
  throw new ParseError(file, line, `invalid ${label} flag "${value}" (expected Yes/No)`);
}

function yFlag(value: string, file: string, line: number, label: string): boolean {
  if (value === 'Y') return true;
  if (value === '') return false;
  throw new ParseError(file, line, `invalid ${label} flag "${value}" (expected Y or blank)`);
}

export function parseProducts(text: string): Product[] {
  const file = 'products.txt';
  return parseTildeFile(text, PRODUCTS_HEADER, file).map((f, idx) => {
    const line = idx + 2;
    const [form, ...routeParts] = f[1].split(';');
    const status = f[12];
    if (status !== 'RX' && status !== 'OTC' && status !== 'DISCN') {
      throw new ParseError(file, line, `invalid Type "${status}"`);
    }
    let approvalDate: string | null = null;
    if (f[9] !== PRE_1982_TEXT) approvalDate = requireDate(f[9], 'approval date', file, line);
    return {
      ingredient: f[0],
      dosageForm: form.trim(),
      route: routeParts.join(';').trim(),
      tradeName: f[2],
      applicant: f[3],
      strength: f[4],
      applType: requireApplType(f[5], file, line),
      applNo: requireDigits(f[6], 6, 'application number', file, line),
      productNo: requireDigits(f[7], 3, 'product number', file, line),
      teCode: f[8],
      approvalDate,
      rld: yesNo(f[10], file, line, 'RLD'),
      rs: yesNo(f[11], file, line, 'RS'),
      status: status as MarketStatus,
      applicantFullName: f[13],
    };
  });
}

/** Patent numbers: utility (digits), reissue (RE + digits), optional "*PED" suffix. */
export const PATENT_NO_PATTERN = /^(?:\d{5,8}|RE\d{5})(?:\*PED)?$/;

export function parsePatents(text: string): PatentRecord[] {
  const file = 'patent.txt';
  return parseTildeFile(text, PATENT_HEADER, file).map((f, idx) => {
    const line = idx + 2;
    if (!PATENT_NO_PATTERN.test(f[3])) {
      throw new ParseError(file, line, `invalid patent number "${f[3]}"`);
    }
    return {
      applType: requireApplType(f[0], file, line),
      applNo: requireDigits(f[1], 6, 'application number', file, line),
      productNo: requireDigits(f[2], 3, 'product number', file, line),
      patentNo: f[3],
      expireDate: requireDate(f[4], 'patent expiration date', file, line),
      drugSubstance: yFlag(f[5], file, line, 'drug substance'),
      drugProduct: yFlag(f[6], file, line, 'drug product'),
      useCode: f[7],
      delistRequested: yFlag(f[8], file, line, 'delist'),
      submissionDate: f[9] === '' ? null : requireDate(f[9], 'submission date', file, line),
    };
  });
}

export function parseExclusivity(text: string): ExclusivityRecord[] {
  const file = 'exclusivity.txt';
  return parseTildeFile(text, EXCLUSIVITY_HEADER, file).map((f, idx) => {
    const line = idx + 2;
    if (f[3] === '') throw new ParseError(file, line, 'missing exclusivity code');
    return {
      applType: requireApplType(f[0], file, line),
      applNo: requireDigits(f[1], 6, 'application number', file, line),
      productNo: requireDigits(f[2], 3, 'product number', file, line),
      code: f[3],
      expireDate: requireDate(f[4], 'exclusivity date', file, line),
    };
  });
}

/**
 * Parses an FDA code-definition table page (patent use codes or exclusivity
 * codes on accessdata.fda.gov) into a code -> definition map.
 */
export function parseCodeDefinitionTable(html: string): Record<string, string> {
  const out: Record<string, string> = {};
  // FDA's pages contain literal, unescaped "<" and ">" in definitions, e.g.
  // "(EGFR<60 ML/MIN/1.73 M2) BY ... IF EGFR>=45". As in HTML parsing, only
  // "<" or "</" followed by a letter starts a tag; anything else is text.
  const decode = (s: string) =>
    s
      .replace(/<\/?[A-Za-z][^>]*>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&#x27;/g, "'")
      .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
      // Last, so that "&amp;lt;" becomes the text "&lt;" rather than "<".
      .replace(/&amp;/g, '&')
      .replace(/\s+/g, ' ')
      .trim();
  const rowRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let row: RegExpExecArray | null;
  while ((row = rowRe.exec(html))) {
    const cells = [...row[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((c) => decode(c[1]));
    if (cells.length >= 2 && cells[0] && cells[0] !== 'Code' && /^[A-Z0-9*-]{1,20}$/.test(cells[0])) {
      out[cells[0]] = cells[1];
    }
  }
  return out;
}
