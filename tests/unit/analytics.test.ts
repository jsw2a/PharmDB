import { describe, expect, it } from 'vitest';
import {
  activeExclusivityByType,
  approvalsByYear,
  patentExpiriesByYear,
  productsByStatus,
  protectionSummary,
  topApplicants,
} from '../../src/lib/analytics.ts';
import { buildTimeline, timelineDomain } from '../../src/lib/timeline.ts';
import { fixtureDb } from './helpers.ts';

const db = fixtureDb();
const TODAY = '2026-12-06';

describe('analytics', () => {
  it('counts applications by first approval year, excluding undated pre-1982 approvals', () => {
    expect(approvalsByYear(db, 1990)).toEqual([
      { year: 2000, nda: 1, anda: 0 },
      { year: 2003, nda: 1, anda: 0 },
      { year: 2012, nda: 1, anda: 0 },
      { year: 2016, nda: 0, anda: 1 },
    ]);
  });

  it('counts distinct unexpired patents by expiration year, ignoring *PED rows', () => {
    const rows = patentExpiriesByYear(db, TODAY, 6);
    expect(rows.map((r) => r.year)).toEqual([2026, 2027, 2028, 2029, 2030, 2031]);
    // 6967208 expires Nov 21, 2026 (already past on Dec 6), 9326945 in 2031; Colazal's patents expired Aug 2026.
    expect(rows.find((r) => r.year === 2026)?.count).toBe(0);
    expect(rows.find((r) => r.year === 2031)?.count).toBe(1);
    expect(patentExpiriesByYear(db, '2026-01-01', 1)[0].count).toBe(3);
  });

  it('counts unexpired exclusivities once per application and code', () => {
    expect(activeExclusivityByType(db, TODAY)).toEqual([
      { code: 'NPP', count: 1 },
      { code: 'NS', count: 1 },
      { code: 'PED', count: 1 },
    ]);
  });

  it('summarizes products and protection', () => {
    expect(productsByStatus(db)).toEqual({ RX: 9, OTC: 1, DISCN: 1 });
    expect(protectionSummary(db, TODAY)).toEqual({ ndaWithUnexpiredPatent: 1, ndaWithUnexpiredExclusivity: 2, unexpiredPatents: 1 });
    expect(topApplicants(db, 'N', 2)[0].count).toBe(1);
    // Colazal is discontinued, so its applicant is not counted as a marketed NDA holder.
    expect(topApplicants(db, 'N', 10).map((a) => a.name)).not.toContain('VALEANT PHARMACEUTICALS INTERNATIONAL');
  });
});

describe('timeline', () => {
  it('merges rows across products and use codes, keeping kinds separate', () => {
    const items = buildTimeline(db.byId.get('N202155')!);
    const p = items.find((i) => i.id === 'patent:6967208:2026-11-21')!;
    expect(p.productNos).toEqual(['001', '003']); // fixture keeps only the U-1501 (001) and U-4179 (003) rows
    expect(p.useCodes).toEqual(['U-1501', 'U-4179']);
    expect(p.drugSubstance && p.drugProduct).toBe(true);
    expect(items.filter((i) => i.kind === 'ped').map((i) => i.label)).toEqual(['6967208*PED', '9326945*PED']);
    expect(items.filter((i) => i.kind === 'exclusivity').map((i) => i.label)).toEqual(['NPP', 'NS', 'PED']);
    // Sorted by expiration date.
    const dates = items.map((i) => i.expireDate);
    expect([...dates].sort()).toEqual(dates);
  });

  it('computes an axis domain that includes today and every item', () => {
    expect(timelineDomain([{ expireDate: '2031-08-24' }], TODAY)).toEqual([2025, 2032]);
    expect(timelineDomain([], TODAY)).toEqual([2025, 2028]);
  });
});

describe('groupPatentListings', () => {
  it('collapses product/use-code repeats while keeping which use code applies to which product', async () => {
    const { groupPatentListings } = await import('../../src/lib/timeline.ts');
    const rows = groupPatentListings(db.byId.get('N202155')!);
    expect(rows.map((r) => r.patentNo)).toEqual(['6967208', '6967208*PED', '9326945', '9326945*PED']);
    const first = rows[0];
    expect(first.productNos).toEqual(['001', '003']);
    expect(first.useCodes).toEqual([
      { code: 'U-1501', productNos: ['001'] },
      { code: 'U-4179', productNos: ['003'] },
    ]);
    expect(first.submissionDate).toBe('2013-01-25');
    expect(first.flagProductNos).toEqual({ drugSubstance: ['001', '003'], drugProduct: ['001', '003'], delistRequested: [] });
  });

  it('records which products a flag applies to when FDA flags products differently', async () => {
    const { groupPatentListings } = await import('../../src/lib/timeline.ts');
    // Shape of FDA rows for NDA 213051, patent 9278123: drug-substance flag on product 001 only.
    const row = (productNo: string, drugSubstance: boolean, delistRequested: boolean) => ({
      applType: 'N' as const, applNo: '213051', productNo, patentNo: '9278123', expireDate: '2031-12-16',
      drugSubstance, drugProduct: true, useCode: '', delistRequested, submissionDate: null,
    });
    const app = { ...db.byId.get('N202155')!, patents: [row('001', true, false), row('002', false, true), row('003', false, false)] };
    const [listing] = groupPatentListings(app);
    expect(listing.productNos).toEqual(['001', '002', '003']);
    expect(listing.flagProductNos).toEqual({ drugSubstance: ['001'], drugProduct: ['001', '002', '003'], delistRequested: ['002'] });
  });
});
