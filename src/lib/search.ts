/**
 * Client-side search over applications.
 *
 * Matching rules (all case- and punctuation-insensitive):
 *  - Text fields (drug name, ingredient, applicant): every query word must
 *    match the start of a word in the field ("hydrocodone bit" matches
 *    "HYDROCODONE BITARTRATE"). Exact and prefix matches rank higher.
 *  - Application number: "021366", "21366", "N021366", "NDA 21366", "ANDA 215328".
 *  - Patent number: "7625884", "7,625,884", "US 7625884 B2", "RE43879".
 */
import type { ApplType, MarketStatus } from '../data/schema.ts';
import { latestListedDate, normalizeText, type Application, type Db } from './model.ts';
import { normalizePatentQuery } from './patents.ts';

export type SearchField = 'all' | 'drug' | 'ingredient' | 'applicant' | 'application' | 'patent';

export const SEARCH_FIELDS: { value: SearchField; label: string }[] = [
  { value: 'all', label: 'All fields' },
  { value: 'drug', label: 'Drug name' },
  { value: 'ingredient', label: 'Active ingredient' },
  { value: 'applicant', label: 'Applicant' },
  { value: 'application', label: 'Application no.' },
  { value: 'patent', label: 'Patent no.' },
];

export interface Filters {
  applType?: ApplType;
  status?: MarketStatus;
  route?: string;
  dosageForm?: string;
  rld?: boolean;
  /** Has at least one listed patent that has not expired. */
  unexpiredPatent?: boolean;
  /** Has at least one exclusivity (incl. pediatric) that has not expired. */
  unexpiredExclusivity?: boolean;
}

export type SortKey = 'relevance' | 'name' | 'ingredient' | 'applicant' | 'approval' | 'patents' | 'latest';
export type SortDir = 'asc' | 'desc';

export interface SearchParams {
  query: string;
  field: SearchField;
  filters: Filters;
  sort: SortKey;
  dir: SortDir;
  today: string;
}

export interface SearchHit {
  app: Application;
  score: number;
  /** Human-readable reason, e.g. "Patent 7625884". */
  matchedOn: string | null;
}

/** Parses "NDA 021366", "N021366", "21366" etc. */
export function parseApplicationQuery(input: string): { applType: ApplType | null; applNo: string } | null {
  const m = /^\s*(NDA|ANDA|N|A)?\s*[-#]?\s*0*(\d{1,6})\s*$/i.exec(input);
  if (!m) return null;
  const prefix = m[1]?.toUpperCase();
  const applType: ApplType | null = prefix === 'NDA' || prefix === 'N' ? 'N' : prefix ? 'A' : null;
  return { applType, applNo: m[2].padStart(6, '0') };
}

/** Scores how well `tokens` match a normalized field. 0 = no match. */
export function scoreText(field: string, query: string, tokens: string[]): number {
  if (!field || tokens.length === 0) return 0;
  const names = field.split(' | ');
  let best = 0;
  for (const name of names) {
    if (name === query) return 100;
    if (name.startsWith(query)) best = Math.max(best, 80);
    else {
      const words = name.split(' ');
      if (tokens.every((t) => words.some((w) => w.startsWith(t)))) best = Math.max(best, 60);
      else if (query.length >= 4 && name.includes(query)) best = Math.max(best, 30);
    }
  }
  return best;
}

function matchApplication(app: Application, query: string, field: SearchField, db: Db): SearchHit | null {
  const norm = normalizeText(query);
  const tokens = norm.split(' ').filter(Boolean);
  let score = 0;
  let matchedOn: string | null = null;

  if (field === 'all' || field === 'application') {
    const appQ = parseApplicationQuery(query);
    if (appQ && app.applNo === appQ.applNo && (!appQ.applType || appQ.applType === app.applType)) {
      score = 150;
      matchedOn = `Application ${app.applType === 'N' ? 'NDA' : 'ANDA'} ${app.applNo}`;
    }
  }
  if (field === 'all' || field === 'patent') {
    const pat = normalizePatentQuery(query);
    if (pat && db.byPatent.get(pat)?.includes(app)) {
      score = Math.max(score, 140);
      matchedOn = `Patent ${pat}`;
    }
  }
  if (field === 'all' || field === 'drug') {
    const s = scoreText(app.search.tradeNames, norm, tokens);
    if (s > score) [score, matchedOn] = [s, null];
  }
  if (field === 'all' || field === 'ingredient') {
    const s = scoreText(app.search.ingredients, norm, tokens);
    if (s > score) [score, matchedOn] = [s, field === 'all' ? 'Active ingredient' : null];
  }
  if (field === 'all' || field === 'applicant') {
    const s = scoreText(app.search.applicant, norm, tokens) * (field === 'applicant' ? 1 : 0.6);
    if (s > score) [score, matchedOn] = [s, field === 'all' ? 'Applicant' : null];
  }
  return score > 0 ? { app, score, matchedOn } : null;
}

export function passesFilters(app: Application, f: Filters, today: string): boolean {
  if (f.applType && app.applType !== f.applType) return false;
  if (f.status && !app.statuses.includes(f.status)) return false;
  if (f.route && !app.routes.includes(f.route)) return false;
  if (f.dosageForm && !app.dosageForms.includes(f.dosageForm)) return false;
  if (f.rld && !app.rld) return false;
  if (f.unexpiredPatent && !(app.latestPatentExpiry && app.latestPatentExpiry >= today)) return false;
  if (f.unexpiredExclusivity && !(app.latestExclusivityExpiry && app.latestExclusivityExpiry >= today)) return false;
  return true;
}

const byString = (a: string, b: string) => a.localeCompare(b);
/** Null-last comparison for optional ISO dates, independent of direction. */
function compareOptional(a: string | null, b: string | null, dir: SortDir): number {
  if (a === b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  return dir === 'asc' ? a.localeCompare(b) : b.localeCompare(a);
}

export function sortHits(hits: SearchHit[], sort: SortKey, dir: SortDir): SearchHit[] {
  const sign = dir === 'asc' ? 1 : -1;
  const name = (h: SearchHit) => h.app.tradeNames[0];
  const tiebreak = (a: SearchHit, b: SearchHit) => byString(name(a), name(b)) || byString(a.app.id, b.app.id);
  const sorted = [...hits];
  switch (sort) {
    case 'relevance':
      // Higher score first; then NDAs before ANDAs, Reference Listed Drugs first, marketed before discontinued.
      sorted.sort(
        (a, b) =>
          b.score - a.score ||
          (a.app.applType === b.app.applType ? 0 : a.app.applType === 'N' ? -1 : 1) ||
          Number(b.app.rld) - Number(a.app.rld) ||
          Number(a.app.statuses.includes('DISCN') && a.app.statuses.length === 1) -
            Number(b.app.statuses.includes('DISCN') && b.app.statuses.length === 1) ||
          tiebreak(a, b),
      );
      break;
    case 'name':
      sorted.sort((a, b) => sign * tiebreak(a, b));
      break;
    case 'ingredient':
      sorted.sort((a, b) => sign * byString(a.app.ingredients[0], b.app.ingredients[0]) || tiebreak(a, b));
      break;
    case 'applicant':
      sorted.sort((a, b) => sign * byString(a.app.applicantFullName, b.app.applicantFullName) || tiebreak(a, b));
      break;
    case 'approval':
      sorted.sort((a, b) => compareOptional(a.app.firstApproval, b.app.firstApproval, dir) || tiebreak(a, b));
      break;
    case 'patents':
      sorted.sort((a, b) => sign * (a.app.patentNumbers.length - b.app.patentNumbers.length) || tiebreak(a, b));
      break;
    case 'latest':
      sorted.sort((a, b) => compareOptional(latestListedDate(a.app), latestListedDate(b.app), dir) || tiebreak(a, b));
      break;
  }
  return sorted;
}

export function search(db: Db, params: SearchParams): SearchHit[] {
  const q = params.query.trim();
  const hits: SearchHit[] = [];
  for (const app of db.applications) {
    if (!passesFilters(app, params.filters, params.today)) continue;
    if (!q) {
      hits.push({ app, score: 0, matchedOn: null });
      continue;
    }
    const hit = matchApplication(app, q, params.field, db);
    if (hit) hits.push(hit);
  }
  const sort = !q && params.sort === 'relevance' ? 'name' : params.sort;
  return sortHits(hits, sort, params.dir);
}
