import { describe, expect, it } from 'vitest';
import {
  ParseError,
  parseCodeDefinitionTable,
  parseExclusivity,
  parseFdaDate,
  parsePatents,
  parseProducts,
  PATENT_HEADER,
  PRODUCTS_HEADER,
} from '../../src/data/parse.ts';
import { fixtureDataset } from './helpers.ts';

const productsHeader = PRODUCTS_HEADER.join('~');
const patentHeader = PATENT_HEADER.join('~');

describe('parseFdaDate', () => {
  it('converts FDA dates to ISO', () => {
    expect(parseFdaDate('Aug 24, 2026')).toBe('2026-08-24');
    expect(parseFdaDate('Jan 4, 2032')).toBe('2032-01-04');
    expect(parseFdaDate('Feb 29, 2028')).toBe('2028-02-29');
  });
  it('rejects malformed or impossible dates', () => {
    expect(parseFdaDate('Feb 30, 2026')).toBeNull();
    expect(parseFdaDate('Feb 29, 2027')).toBeNull();
    expect(parseFdaDate('2026-08-24')).toBeNull();
    expect(parseFdaDate('Approved Prior to Jan 1, 1982')).toBeNull();
    expect(parseFdaDate('')).toBeNull();
  });
});

describe('parseProducts', () => {
  it('parses real FDA rows', () => {
    const { products } = fixtureDataset();
    const crestor = products.find((p) => p.applNo === '021366' && p.productNo === '005')!;
    expect(crestor).toEqual({
      ingredient: 'ROSUVASTATIN CALCIUM',
      dosageForm: 'TABLET',
      route: 'ORAL',
      tradeName: 'CRESTOR',
      applicant: 'ASTRAZENECA',
      strength: 'EQ 40MG BASE',
      applType: 'N',
      applNo: '021366',
      productNo: '005',
      teCode: 'AB',
      approvalDate: '2003-08-12',
      rld: true,
      rs: true,
      status: 'RX',
      applicantFullName: 'ASTRAZENECA UK LTD',
    });
  });

  it('splits dosage forms that contain commas from the route', () => {
    const { products } = fixtureDataset();
    const susp = products.find((p) => p.applNo === '202155' && p.productNo === '003')!;
    expect(susp.dosageForm).toBe('TABLET, FOR SUSPENSION');
    expect(susp.route).toBe('ORAL');
  });

  it('represents "Approved Prior to Jan 1, 1982" as a null date', () => {
    const { products } = fixtureDataset();
    const old = products.find((p) => p.applNo === '017768')!;
    expect(old.approvalDate).toBeNull();
    expect(old.status).toBe('OTC');
  });

  it('handles CRLF line endings, a BOM, and trailing blank lines', () => {
    const text = `\uFEFF${productsHeader}\r\nA~TABLET;ORAL~X~Y~1MG~N~000001~001~~Jan 1, 2000~No~No~RX~Y INC\r\n\r\n`;
    expect(parseProducts(text)).toHaveLength(1);
  });

  it('rejects an unexpected header', () => {
    expect(() => parseProducts('Ingredient~Trade_Name\nA~B')).toThrow(ParseError);
  });

  it('rejects rows with the wrong number of fields and reports the line', () => {
    const text = `${productsHeader}\nA~TABLET;ORAL~X~Y~1MG~N~000001~001`;
    expect(() => parseProducts(text)).toThrow(/line 2: expected 14 fields/);
  });

  it('rejects invalid application numbers, types, flags and statuses', () => {
    const row = (f: string[]) => `${productsHeader}\n${f.join('~')}`;
    const good = ['A', 'TABLET;ORAL', 'X', 'Y', '1MG', 'N', '000001', '001', '', 'Jan 1, 2000', 'No', 'No', 'RX', 'Y INC'];
    expect(() => parseProducts(row(good))).not.toThrow();
    const bad = (i: number, v: string) => {
      const f = [...good];
      f[i] = v;
      return row(f);
    };
    expect(() => parseProducts(bad(6, '1234'))).toThrow(/application number/);
    expect(() => parseProducts(bad(5, 'B'))).toThrow(/application type/);
    expect(() => parseProducts(bad(10, 'Y'))).toThrow(/RLD/);
    expect(() => parseProducts(bad(12, 'OTHER'))).toThrow(/Type/);
    expect(() => parseProducts(bad(9, 'Feb 31, 2000'))).toThrow(/approval date/);
  });
});

describe('parsePatents', () => {
  it('parses flags, use codes, and *PED rows', () => {
    const { patents } = fixtureDataset();
    const p = patents.find((x) => x.patentNo === '9326945' && x.productNo === '001')!;
    expect(p).toMatchObject({ expireDate: '2031-02-24', drugSubstance: false, drugProduct: true, useCode: '', submissionDate: '2016-05-26' });
    const ped = patents.find((x) => x.patentNo === '9326945*PED' && x.productNo === '001')!;
    expect(ped.expireDate).toBe('2031-08-24');
    expect(ped.submissionDate).toBeNull();
  });

  it('accepts reissue patents and rejects malformed numbers', () => {
    const ok = `${patentHeader}\nN~022225~001~RE44733~Jan 27, 2026~Y~Y~U-1794~~Jan 12, 2016`;
    expect(parsePatents(ok)[0].patentNo).toBe('RE44733');
    const bad = `${patentHeader}\nN~022225~001~US44733~Jan 27, 2026~Y~Y~U-1794~~Jan 12, 2016`;
    expect(() => parsePatents(bad)).toThrow(/invalid patent number/);
  });
});

describe('parseExclusivity', () => {
  it('parses codes and dates', () => {
    const { exclusivities } = fixtureDataset();
    expect(exclusivities.filter((e) => e.code === 'PED')).toHaveLength(3);
    expect(exclusivities.find((e) => e.code === 'NS')).toMatchObject({ productNo: '003', expireDate: '2028-04-17' });
  });
  it('requires a code', () => {
    expect(() => parseExclusivity('Appl_Type~Appl_No~Product_No~Exclusivity_Code~Exclusivity_Date\nN~000001~001~~Jan 1, 2030')).toThrow(/code/);
  });
});

describe('parseCodeDefinitionTable', () => {
  it('extracts code/definition pairs from FDA HTML tables', () => {
    const html = `<table><tr><th>Code</th><th>Definition</th></tr>
      <tr><td>U-1</td><td>PREVENTION OF PREGNANCY</td></tr>
      <tr><td><a href="#">NCE*</a></td><td>NEW CHEMICAL ENTITY (AN ENANTIOMER)</td></tr>
      <tr><td>ODE-7</td><td>TREATMENT OF A &amp; B&nbsp; DISEASE</td></tr></table>`;
    expect(parseCodeDefinitionTable(html)).toEqual({
      'U-1': 'PREVENTION OF PREGNANCY',
      'NCE*': 'NEW CHEMICAL ENTITY (AN ENANTIOMER)',
      'ODE-7': 'TREATMENT OF A & B DISEASE',
    });
  });

  it('keeps literal "<" and ">" that FDA publishes unescaped (regression)', () => {
    // Verbatim rows from FDA's patent use code page. A naive tag-stripping regex
    // deleted "<60 ... EGFR>" and "<50 ... >" from these definitions.
    const html = `<tr>
	<td>U-3192</td>
    <td>METHOD OF TREATING TYPE 2 DIABETES MELLITUS IN A PATIENT WITH RENAL IMPAIRMENT (EGFR<60 ML/MIN/1.73 M2) BY INITIATION OF EMPAGLIFLOZIN, LINAGLIPTIN AND METFORMIN HCL IF EGFR>=45 ML/MIN/1.73 M2 AND DISCONTINUATION IF EGFR <30 ML/MIN/1.73 M2</td>
</tr>
<tr>
	<td>U-2978</td>
    <td>TREATMENT OF HIV-1 INFECTION IN ADULT OR PEDIATRIC PATIENTS (>=40 KG) WITH <50 COPIES/ML HIV-1 RNA AFTER >= 6 MONTHS ON PRIOR ANTIRETROVIRAL REGIMEN</td>
</tr>
<tr><td>U-9</td><td>A &amp;lt; B</td></tr>`;
    expect(parseCodeDefinitionTable(html)).toEqual({
      'U-3192':
        'METHOD OF TREATING TYPE 2 DIABETES MELLITUS IN A PATIENT WITH RENAL IMPAIRMENT (EGFR<60 ML/MIN/1.73 M2) BY INITIATION OF EMPAGLIFLOZIN, LINAGLIPTIN AND METFORMIN HCL IF EGFR>=45 ML/MIN/1.73 M2 AND DISCONTINUATION IF EGFR <30 ML/MIN/1.73 M2',
      'U-2978':
        'TREATMENT OF HIV-1 INFECTION IN ADULT OR PEDIATRIC PATIENTS (>=40 KG) WITH <50 COPIES/ML HIV-1 RNA AFTER >= 6 MONTHS ON PRIOR ANTIRETROVIRAL REGIMEN',
      'U-9': 'A &lt; B',
    });
  });
});
