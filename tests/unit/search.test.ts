import { describe, expect, it } from 'vitest';
import { formatDate, titleCase } from '../../src/lib/format.ts';
import { latestListedDate } from '../../src/lib/model.ts';
import { basePatentNo, googlePatentsUrl, normalizePatentQuery } from '../../src/lib/patents.ts';
import { describeTeCode } from '../../src/lib/reference.ts';
import { parseApplicationQuery, search, type SearchParams } from '../../src/lib/search.ts';
import { fixtureDb } from './helpers.ts';

const db = fixtureDb();
const TODAY = '2026-12-06';
const run = (query: string, extra: Partial<SearchParams> = {}) =>
  search(db, { query, field: 'all', filters: {}, sort: 'relevance', dir: 'desc', today: TODAY, ...extra }).map((h) => h.app.id);

describe('application model', () => {
  it('groups products into applications and attaches patents/exclusivities', () => {
    const eliquis = db.byId.get('N202155')!;
    expect(eliquis.products).toHaveLength(3);
    expect(eliquis.dosageForms).toEqual(['TABLET, FOR SUSPENSION', 'TABLET']);
    expect(eliquis.patentNumbers.sort()).toEqual(['6967208', '9326945']);
    expect(eliquis.latestPatentExpiry).toBe('2031-02-24');
    // Pediatric exclusivity on 9326945 runs to Aug 24, 2031 and counts as exclusivity.
    expect(eliquis.latestExclusivityExpiry).toBe('2031-08-24');
    expect(latestListedDate(eliquis)).toBe('2031-08-24');
    expect(db.byPatent.get('9326945')?.map((a) => a.id)).toEqual(['N202155']);
  });

  it('marks pre-1982 approvals', () => {
    const app = db.byId.get('N017768')!;
    expect(app.firstApproval).toBeNull();
    expect(app.hasPre1982).toBe(true);
  });
});

describe('search', () => {
  it('finds by trade name, case-insensitively', () => {
    expect(run('eliquis')).toEqual(['N202155']);
    expect(run('Crestor')[0]).toBe('N021366');
  });

  it('finds by ingredient and ranks the NDA before ANDAs with equal scores', () => {
    // The generic's trade name equals the ingredient; the tie is broken in favour of the NDA.
    expect(run('rosuvastatin calcium')).toEqual(['N021366', 'A206434']);
    expect(run('rosuvastatin')).toEqual(['N021366', 'A206434']);
    expect(run('rosuvastatin', { field: 'ingredient' })).toEqual(['N021366', 'A206434']);
  });

  it('matches word prefixes across multiple words', () => {
    expect(run('rosuva calc', { field: 'ingredient' })).toHaveLength(2);
    expect(run('balsal')).toEqual(['N020610']);
  });

  it('finds by applicant short or full name', () => {
    expect(run('bristol myers', { field: 'applicant' })).toEqual(['N202155']);
    expect(run('ACCORD HEALTHCARE INC', { field: 'applicant' })).toEqual(['A206434']);
  });

  it('finds by application number in many formats', () => {
    for (const q of ['021366', '21366', 'N021366', 'NDA 021366', 'nda21366']) expect(run(q)).toEqual(['N021366']);
    expect(run('ANDA 206434')).toEqual(['A206434']);
    expect(run('NDA 206434')).toEqual([]);
  });

  it('finds by patent number in many formats', () => {
    for (const q of ['9326945', '9,326,945', 'US 9326945 B2', 'us9326945', '9326945*PED']) {
      expect(run(q)).toEqual(['N202155']);
    }
    expect(run('7625884', { field: 'patent' })).toEqual(['N020610']);
    expect(run('1234567', { field: 'patent' })).toEqual([]);
  });

  it('restricts matching to the chosen field', () => {
    expect(run('eliquis', { field: 'ingredient' })).toEqual([]);
    expect(run('021366', { field: 'patent' })).toEqual([]);
  });

  it('applies filters', () => {
    expect(run('', { filters: { applType: 'A' } })).toEqual(['A206434']);
    expect(run('', { filters: { status: 'OTC' } })).toEqual(['N017768']);
    expect(run('', { filters: { status: 'DISCN' } })).toEqual(['N020610']);
    expect(run('', { filters: { unexpiredPatent: true } })).toEqual(['N202155']);
    // Colazal's *PED pediatric exclusivity runs to Feb 24, 2027.
    expect(run('', { filters: { unexpiredExclusivity: true } }).sort()).toEqual(['N020610', 'N202155']);
    expect(run('', { filters: { route: 'TOPICAL' } })).toEqual(['N017768']);
    expect(run('', { filters: { dosageForm: 'TABLET, FOR SUSPENSION' } })).toEqual(['N202155']);
  });

  it('sorts results, keeping missing values last', () => {
    expect(run('', { sort: 'name', dir: 'asc' })).toEqual(['N020610', 'N021366', 'N202155', 'N017768', 'A206434']);
    const byApproval = run('', { sort: 'approval', dir: 'desc' });
    expect(byApproval[0]).toBe('A206434');
    expect(byApproval.at(-1)).toBe('N017768');
    expect(run('', { sort: 'approval', dir: 'asc' }).at(-1)).toBe('N017768');
    expect(run('', { sort: 'patents', dir: 'desc' }).slice(0, 2).sort()).toEqual(['N020610', 'N202155']);
  });
});

describe('query parsing and formatting helpers', () => {
  it('parses application queries', () => {
    expect(parseApplicationQuery('NDA 21366')).toEqual({ applType: 'N', applNo: '021366' });
    expect(parseApplicationQuery('a-206434')).toEqual({ applType: 'A', applNo: '206434' });
    expect(parseApplicationQuery('crestor')).toBeNull();
    expect(parseApplicationQuery('9326945')).toBeNull();
  });

  it('normalizes patent queries', () => {
    expect(normalizePatentQuery('USRE44733E')).toBe('RE44733');
    expect(normalizePatentQuery('re 44,733')).toBe('RE44733');
    expect(normalizePatentQuery('10,123,456 B1')).toBe('10123456');
    expect(normalizePatentQuery('123')).toBeNull();
    expect(normalizePatentQuery('crestor')).toBeNull();
    expect(basePatentNo('6967208*PED')).toBe('6967208');
    expect(googlePatentsUrl('6967208*PED')).toBe('https://patents.google.com/patent/US6967208');
    expect(googlePatentsUrl('RE44733')).toBe('https://patents.google.com/patent/USRE44733E');
  });

  it('formats dates without timezone drift', () => {
    expect(formatDate('2031-02-24')).toBe('Feb 24, 2031');
    expect(formatDate(null)).toBe('—');
    expect(titleCase('TABLET, FOR SUSPENSION')).toBe('Tablet, For Suspension');
  });

  it('describes TE codes using FDA preface headings', () => {
    expect(describeTeCode('AB')).toContain('bioequivalence requirements');
    expect(describeTeCode('AB1,AB2')).toContain('AB2:');
    expect(describeTeCode('')).toMatch(/No therapeutic equivalence/);
  });
});
