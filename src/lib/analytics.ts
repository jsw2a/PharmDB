/**
 * Aggregations for the analytics dashboard. All figures are computed in the
 * browser from the published dataset; "today" is passed in so that expiry
 * figures stay correct between data releases and are testable.
 */
import type { Db } from './model.ts';
import { basePatentNo, isPedRow } from './patents.ts';
import { baseExclusivityCode } from './reference.ts';
import { yearOf } from './format.ts';

export interface YearCount {
  year: number;
  nda: number;
  anda: number;
}

/**
 * Applications by year of earliest listed product approval. Only applications
 * still present in the Orange Book are counted (products withdrawn for safety
 * reasons are removed from the list), so this is not a full history of approvals.
 */
export function approvalsByYear(db: Db, fromYear = 1985): YearCount[] {
  const map = new Map<number, YearCount>();
  for (const app of db.applications) {
    if (!app.firstApproval || app.hasPre1982) continue;
    const y = yearOf(app.firstApproval);
    if (y < fromYear) continue;
    let row = map.get(y);
    if (!row) map.set(y, (row = { year: y, nda: 0, anda: 0 }));
    if (app.applType === 'N') row.nda++;
    else row.anda++;
  }
  return [...map.values()].sort((a, b) => a.year - b.year);
}

/**
 * Distinct listed patents grouped by the year their latest listed expiration
 * falls in (ignoring *PED rows), for `years` years starting with today's year.
 */
export function patentExpiriesByYear(db: Db, today: string, years = 15): { year: number; count: number }[] {
  const latestByPatent = new Map<string, string>();
  for (const app of db.applications) {
    for (const p of app.patents) {
      if (isPedRow(p.patentNo)) continue;
      const no = basePatentNo(p.patentNo);
      const cur = latestByPatent.get(no);
      if (!cur || p.expireDate > cur) latestByPatent.set(no, p.expireDate);
    }
  }
  const start = yearOf(today);
  const out = Array.from({ length: years }, (_, i) => ({ year: start + i, count: 0 }));
  for (const date of latestByPatent.values()) {
    if (date < today) continue;
    const idx = yearOf(date) - start;
    if (idx >= 0 && idx < years) out[idx].count++;
  }
  return out;
}

/** Unexpired exclusivities by base code, counted once per application and code. */
export function activeExclusivityByType(db: Db, today: string): { code: string; count: number }[] {
  const seen = new Set<string>();
  const counts = new Map<string, number>();
  for (const app of db.applications) {
    for (const e of app.exclusivities) {
      if (e.expireDate < today) continue;
      const key = `${app.id}|${e.code}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const base = baseExclusivityCode(e.code);
      counts.set(base, (counts.get(base) ?? 0) + 1);
    }
  }
  return [...counts.entries()].map(([code, count]) => ({ code, count })).sort((a, b) => b.count - a.count);
}

/** Applicants ranked by number of applications with at least one marketed (Rx or OTC) product. */
export function topApplicants(db: Db, applType: 'N' | 'A', limit = 10): { name: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const app of db.applications) {
    if (app.applType !== applType) continue;
    if (!app.statuses.some((s) => s !== 'DISCN')) continue;
    counts.set(app.applicantFullName, (counts.get(app.applicantFullName) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, limit);
}

/** Product (strength-level) counts by marketing status. */
export function productsByStatus(db: Db): { RX: number; OTC: number; DISCN: number } {
  const out = { RX: 0, OTC: 0, DISCN: 0 };
  for (const app of db.applications) for (const p of app.products) out[p.status]++;
  return out;
}

/** Marketed (Rx/OTC) products by route of administration. */
export function marketedProductsByRoute(db: Db, limit = 10): { name: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const app of db.applications)
    for (const p of app.products) if (p.status !== 'DISCN') counts.set(p.route, (counts.get(p.route) ?? 0) + 1);
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
}

/** Headline numbers that depend on today's date. */
export function protectionSummary(db: Db, today: string) {
  let ndaWithUnexpiredPatent = 0;
  let ndaWithUnexpiredExclusivity = 0;
  const unexpiredPatents = new Set<string>();
  for (const app of db.applications) {
    if (app.applType !== 'N') continue;
    if (app.latestPatentExpiry && app.latestPatentExpiry >= today) ndaWithUnexpiredPatent++;
    if (app.latestExclusivityExpiry && app.latestExclusivityExpiry >= today) ndaWithUnexpiredExclusivity++;
    for (const p of app.patents)
      if (!isPedRow(p.patentNo) && p.expireDate >= today) unexpiredPatents.add(basePatentNo(p.patentNo));
  }
  return { ndaWithUnexpiredPatent, ndaWithUnexpiredExclusivity, unexpiredPatents: unexpiredPatents.size };
}
