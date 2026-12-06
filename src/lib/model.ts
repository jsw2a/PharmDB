/**
 * In-memory model built from the decoded dataset. Products are grouped into
 * applications (NDA/ANDA), which is the unit PharmDB searches and displays;
 * patents and exclusivities are attached by (application type, number, product).
 */
import type {
  ApplType,
  CodeDefinitions,
  Dataset,
  DatasetMeta,
  ExclusivityRecord,
  MarketStatus,
  PatentRecord,
  Product,
} from '../data/schema.ts';
import { basePatentNo, isPedRow } from './patents.ts';

export interface Application {
  /** e.g. "N021366" — used in URLs. */
  id: string;
  applType: ApplType;
  applNo: string;
  products: Product[];
  patents: PatentRecord[];
  exclusivities: ExclusivityRecord[];
  tradeNames: string[];
  ingredients: string[];
  applicant: string;
  applicantFullName: string;
  dosageForms: string[];
  routes: string[];
  strengths: string[];
  statuses: MarketStatus[];
  teCodes: string[];
  /** Earliest approval date among products (null if all pre-1982 or none dated). */
  firstApproval: string | null;
  hasPre1982: boolean;
  rld: boolean;
  rs: boolean;
  /** Distinct patent numbers without the *PED suffix. */
  patentNumbers: string[];
  latestPatentExpiry: string | null;
  latestExclusivityExpiry: string | null;
  /** Upper-cased, punctuation-stripped strings for searching. */
  search: {
    tradeNames: string;
    ingredients: string;
    applicant: string;
  };
}

export interface Db {
  meta: DatasetMeta;
  codes: CodeDefinitions;
  applications: Application[];
  byId: Map<string, Application>;
  /** Base patent number -> applications listing it. */
  byPatent: Map<string, Application[]>;
  routes: string[];
  dosageForms: string[];
}

export const applicationId = (applType: string, applNo: string) => `${applType}${applNo}`;

/** Upper-case, replace punctuation with spaces, collapse whitespace. */
export function normalizeText(s: string): string {
  return s
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
}

const uniq = <T,>(xs: T[]) => [...new Set(xs)];
const maxOf = (xs: (string | null)[]) => xs.reduce<string | null>((m, x) => (x && (!m || x > m) ? x : m), null);

function mostCommon(xs: string[]): string {
  const counts = new Map<string, number>();
  for (const x of xs) counts.set(x, (counts.get(x) ?? 0) + 1);
  let best = xs[0] ?? '';
  let n = 0;
  for (const [k, v] of counts) if (v > n) [best, n] = [k, v];
  return best;
}

export function buildDb(ds: Dataset, meta: DatasetMeta, codes: CodeDefinitions): Db {
  const groups = new Map<string, { products: Product[]; patents: PatentRecord[]; excl: ExclusivityRecord[] }>();
  const group = (id: string) => {
    let g = groups.get(id);
    if (!g) groups.set(id, (g = { products: [], patents: [], excl: [] }));
    return g;
  };
  for (const p of ds.products) group(applicationId(p.applType, p.applNo)).products.push(p);
  for (const p of ds.patents) group(applicationId(p.applType, p.applNo)).patents.push(p);
  for (const e of ds.exclusivities) group(applicationId(e.applType, e.applNo)).excl.push(e);

  const applications: Application[] = [];
  const byId = new Map<string, Application>();
  const byPatent = new Map<string, Application[]>();

  for (const [id, g] of groups) {
    if (g.products.length === 0) continue; // validation guarantees this does not happen
    const first = g.products[0];
    const tradeNames = uniq(g.products.map((p) => p.tradeName));
    const ingredients = uniq(g.products.map((p) => p.ingredient));
    const app: Application = {
      id,
      applType: first.applType,
      applNo: first.applNo,
      products: g.products,
      patents: g.patents,
      exclusivities: g.excl,
      tradeNames,
      ingredients,
      applicant: mostCommon(g.products.map((p) => p.applicant)),
      applicantFullName: mostCommon(g.products.map((p) => p.applicantFullName)),
      dosageForms: uniq(g.products.map((p) => p.dosageForm)),
      routes: uniq(g.products.map((p) => p.route)),
      strengths: uniq(g.products.map((p) => p.strength)),
      statuses: uniq(g.products.map((p) => p.status)),
      teCodes: uniq(g.products.map((p) => p.teCode).filter(Boolean)),
      firstApproval: g.products.reduce<string | null>(
        (m, p) => (p.approvalDate && (!m || p.approvalDate < m) ? p.approvalDate : m),
        null,
      ),
      hasPre1982: g.products.some((p) => p.approvalDate === null),
      rld: g.products.some((p) => p.rld),
      rs: g.products.some((p) => p.rs),
      patentNumbers: uniq(g.patents.map((p) => basePatentNo(p.patentNo))),
      latestPatentExpiry: maxOf(g.patents.filter((p) => !isPedRow(p.patentNo)).map((p) => p.expireDate)),
      latestExclusivityExpiry: maxOf([
        ...g.excl.map((e) => e.expireDate),
        ...g.patents.filter((p) => isPedRow(p.patentNo)).map((p) => p.expireDate),
      ]),
      search: {
        tradeNames: normalizeText(tradeNames.join(' | ')),
        ingredients: normalizeText(ingredients.join(' | ')),
        applicant: normalizeText(
          uniq([...g.products.map((p) => p.applicant), ...g.products.map((p) => p.applicantFullName)]).join(' | '),
        ),
      },
    };
    applications.push(app);
    byId.set(id, app);
    for (const no of app.patentNumbers) {
      const list = byPatent.get(no);
      if (list) list.push(app);
      else byPatent.set(no, [app]);
    }
  }

  applications.sort((a, b) => a.tradeNames[0].localeCompare(b.tradeNames[0]) || a.id.localeCompare(b.id));

  const count = (xs: string[]) => {
    const m = new Map<string, number>();
    for (const x of xs) if (x) m.set(x, (m.get(x) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  };

  return {
    meta,
    codes,
    applications,
    byId,
    byPatent,
    routes: count(ds.products.map((p) => p.route)),
    dosageForms: count(ds.products.map((p) => p.dosageForm)),
  };
}

/**
 * Latest protection date shown for an application: the later of the latest
 * listed patent expiration and the latest exclusivity (including *PED).
 * This is a fact about the listings, NOT a prediction of generic entry.
 */
export function latestListedDate(app: Application): string | null {
  return maxOf([app.latestPatentExpiry, app.latestExclusivityExpiry]);
}
