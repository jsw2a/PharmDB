/**
 * Builds timeline rows for an application's listed patents and exclusivities.
 *
 * The Orange Book publishes expiration dates only (no patent issue dates or
 * exclusivity start dates), so timelines show each listing's expiration and,
 * for unexpired items, the time remaining from today. Nothing is inferred.
 */
import type { Application } from './model.ts';
import { basePatentNo, isPedRow } from './patents.ts';

export type TimelineKind = 'patent' | 'ped' | 'exclusivity';

export interface TimelineItem {
  id: string;
  kind: TimelineKind;
  /** Patent number or exclusivity code. */
  label: string;
  expireDate: string;
  productNos: string[];
  drugSubstance: boolean;
  drugProduct: boolean;
  useCodes: string[];
  delistRequested: boolean;
}

export const KIND_LABELS: Record<TimelineKind, string> = {
  patent: 'Listed patent',
  ped: 'Pediatric exclusivity (*PED)',
  exclusivity: 'Regulatory exclusivity',
};

export function buildTimeline(app: Application): TimelineItem[] {
  const items = new Map<string, TimelineItem>();

  for (const p of app.patents) {
    const kind: TimelineKind = isPedRow(p.patentNo) ? 'ped' : 'patent';
    // The same patent can be listed with different expirations for different products.
    const id = `${kind}:${p.patentNo}:${p.expireDate}`;
    let item = items.get(id);
    if (!item) {
      item = {
        id,
        kind,
        label: kind === 'ped' ? `${basePatentNo(p.patentNo)}*PED` : p.patentNo,
        expireDate: p.expireDate,
        productNos: [],
        drugSubstance: false,
        drugProduct: false,
        useCodes: [],
        delistRequested: false,
      };
      items.set(id, item);
    }
    if (!item.productNos.includes(p.productNo)) item.productNos.push(p.productNo);
    item.drugSubstance ||= p.drugSubstance;
    item.drugProduct ||= p.drugProduct;
    item.delistRequested ||= p.delistRequested;
    if (p.useCode && !item.useCodes.includes(p.useCode)) item.useCodes.push(p.useCode);
  }

  for (const e of app.exclusivities) {
    const id = `exclusivity:${e.code}:${e.expireDate}`;
    let item = items.get(id);
    if (!item) {
      item = {
        id,
        kind: 'exclusivity',
        label: e.code,
        expireDate: e.expireDate,
        productNos: [],
        drugSubstance: false,
        drugProduct: false,
        useCodes: [],
        delistRequested: false,
      };
      items.set(id, item);
    }
    if (!item.productNos.includes(e.productNo)) item.productNos.push(e.productNo);
  }

  const order: Record<TimelineKind, number> = { patent: 0, ped: 1, exclusivity: 2 };
  return [...items.values()]
    .map((i) => ({ ...i, productNos: i.productNos.sort(), useCodes: i.useCodes.sort() }))
    .sort((a, b) => a.expireDate.localeCompare(b.expireDate) || order[a.kind] - order[b.kind] || a.label.localeCompare(b.label));
}

/** Year range for a timeline axis: covers today and all items, padded. */
export function timelineDomain(items: { expireDate: string }[], today: string): [number, number] {
  const todayYear = Number(today.slice(0, 4));
  let min = todayYear - 1;
  let max = todayYear + 2;
  for (const i of items) {
    const y = Number(i.expireDate.slice(0, 4));
    if (y < min) min = y;
    if (y + 1 > max) max = y + 1;
  }
  return [min, max];
}

export interface PatentListing {
  patentNo: string;
  expireDate: string;
  productNos: string[];
  drugSubstance: boolean;
  drugProduct: boolean;
  /**
   * Products for which each flag is set. FDA can flag a patent differently for
   * different products of one application, so the row must not imply that a
   * flag set for one product applies to all of them.
   */
  flagProductNos: { drugSubstance: string[]; drugProduct: string[]; delistRequested: string[] };
  /** Use code -> product numbers it is listed for. */
  useCodes: { code: string; productNos: string[] }[];
  delistRequested: boolean;
  /** Earliest submission date recorded for this patent on this application. */
  submissionDate: string | null;
}

/**
 * One row per patent number and expiration date. FDA repeats a patent once per
 * product and use code; grouping keeps every fact (which use code applies to
 * which product) while avoiding dozens of near-identical rows.
 */
export function groupPatentListings(app: Application): PatentListing[] {
  const map = new Map<string, PatentListing>();
  for (const p of app.patents) {
    const key = `${p.patentNo}|${p.expireDate}`;
    let row = map.get(key);
    if (!row) {
      row = {
        patentNo: p.patentNo,
        expireDate: p.expireDate,
        productNos: [],
        drugSubstance: false,
        drugProduct: false,
        flagProductNos: { drugSubstance: [], drugProduct: [], delistRequested: [] },
        useCodes: [],
        delistRequested: false,
        submissionDate: null,
      };
      map.set(key, row);
    }
    if (!row.productNos.includes(p.productNo)) row.productNos.push(p.productNo);
    row.drugSubstance ||= p.drugSubstance;
    row.drugProduct ||= p.drugProduct;
    row.delistRequested ||= p.delistRequested;
    for (const flag of ['drugSubstance', 'drugProduct', 'delistRequested'] as const) {
      const nos = row.flagProductNos[flag];
      if (p[flag] && !nos.includes(p.productNo)) nos.push(p.productNo);
    }
    if (p.submissionDate && (!row.submissionDate || p.submissionDate < row.submissionDate)) row.submissionDate = p.submissionDate;
    if (p.useCode) {
      let uc = row.useCodes.find((u) => u.code === p.useCode);
      if (!uc) row.useCodes.push((uc = { code: p.useCode, productNos: [] }));
      if (!uc.productNos.includes(p.productNo)) uc.productNos.push(p.productNo);
    }
  }
  const useNum = (c: string) => Number(c.replace(/\D/g, '')) || 0;
  return [...map.values()]
    .map((r) => ({
      ...r,
      productNos: r.productNos.sort(),
      flagProductNos: {
        drugSubstance: r.flagProductNos.drugSubstance.sort(),
        drugProduct: r.flagProductNos.drugProduct.sort(),
        delistRequested: r.flagProductNos.delistRequested.sort(),
      },
      useCodes: r.useCodes.map((u) => ({ ...u, productNos: u.productNos.sort() })).sort((a, b) => useNum(a.code) - useNum(b.code)),
    }))
    .sort((a, b) => a.expireDate.localeCompare(b.expireDate) || a.patentNo.localeCompare(b.patentNo));
}
