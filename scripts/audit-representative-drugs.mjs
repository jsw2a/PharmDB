/**
 * Audit: compares what the BUILT WEBSITE shows for representative applications
 * with FDA's raw Orange Book files. It parses the FDA text files itself and
 * reads the rendered pages in a real browser, so it does not depend on
 * PharmDB's parser, encoder, or data model.
 *
 *   npm run build && npx vite preview --port 4173 &
 *   python3 -I scripts/verify_dataset.py --zip FILE --fda-codes-json codes.json   (optional, see below)
 *   node scripts/audit-representative-drugs.mjs --fda-dir DIR_WITH_TXT_FILES [--fda-codes FILE.json] [--out report.json]
 *
 * --fda-codes is a JSON file {use: {code: definition}, excl: {...}} produced
 * from FDA's code-list pages; when given, displayed definitions are compared too.
 * Used for AUDIT.md; not part of CI.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []),
);
const BASE = args.base ?? 'http://localhost:4173/PharmDB/';
const fdaDir = args['fda-dir'];
if (!fdaDir) throw new Error('--fda-dir is required');
const fdaCodes = args['fda-codes'] ? JSON.parse(readFileSync(args['fda-codes'], 'utf8')) : null;

// --- independent parsing of FDA's files
function table(name) {
  const lines = readFileSync(path.join(fdaDir, name), 'latin1').split(/\r\n/).filter(Boolean);
  const head = lines[0].split('~');
  return lines.slice(1).map((l) => Object.fromEntries(l.split('~').map((v, i) => [head[i], v.trim()])));
}
const products = table('products.txt');
const patents = table('patent.txt');
const excl = table('exclusivity.txt');
const id = (r) => r.Appl_Type + r.Appl_No;
const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
/** FDA writes "Aug 24, 2026" (sometimes "Aug 4, 2026"); the site writes the same style. */
const fdaDateText = (s) => {
  const m = /^([A-Za-z]{3}) (\d{1,2}), (\d{4})$/.exec(s);
  if (!m || !MONTHS.includes(m[1])) throw new Error(`bad date ${s}`);
  return `${m[1]} ${Number(m[2])}, ${m[3]}`;
};
const STATUS = { RX: 'Prescription', OTC: 'Over-the-counter', DISCN: 'Discontinued' };

const SAMPLE = [
  ['N209637', 'Ozempic: 52 delist-flagged patent rows'],
  ['N215256', 'Wegovy injection'],
  ['N218316', 'Wegovy (second NDA)'],
  ['N215866', 'Mounjaro'],
  ['N217806', 'Zepbound'],
  ['N202155', 'Eliquis'],
  ['N021366', 'Crestor'],
  ['N020702', 'Lipitor'],
  ['N204629', 'Jardiance'],
  ['N206111', 'Synjardy: use code U-3193 corrected in this audit'],
  ['N212614', 'Trijardy XR: use code U-3192 corrected in this audit'],
  ['N214787', 'Veklury: COVID-19 use codes corrected; mixed Rx/discontinued'],
  ['N213051', 'Rybelsus / oral semaglutide: product-specific drug-substance flags'],
  ['N022406', 'Xarelto'],
  ['N020866', 'Cycloset: 120 patent use codes, the most of any application'],
  ['N217660', 'Trikafta (co-packaged)'],
  ['N207921', 'Qvar Redihaler: delist flags'],
  ['N201281', 'Delist flag set for only some products'],
  ['N020610', 'Colazal: discontinued NDA with *PED rows'],
  ['N202880', 'Zohydro ER: discontinued; FDA strengths carry trailing spaces'],
  ['A209898', 'Generic apixaban ANDA (AB-rated)'],
  ['A077575', 'Generic atorvastatin ANDA (AB-rated)'],
  ['A079167', 'Generic rosuvastatin ANDA (AB-rated)'],
  ['A212330', 'Generic empagliflozin ANDA'],
  ['A076477', 'Discontinued generic atorvastatin ANDA'],
  ['A060002', 'V-Cillin: approved prior to Jan 1, 1982'],
  ['N017031', 'Opill: over-the-counter NDA'],
  ['A061904', 'BX-rated product'],
  ['N021196', 'Xyrem: orphan drug exclusivity'],
  ['N204026', 'Pomalyst: FDA lists identical exclusivity rows twice'],
  ['N022225', 'Reissue patent RE44733 with *PED'],
];

const BIOLOGICS = ['HUMIRA', 'KEYTRUDA', 'LANTUS', 'HUMALOG', 'TRULICITY', 'ENBREL', 'GENOTROPIN', 'NOVOLOG'];

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const results = [];

for (const [appId, why] of SAMPLE) {
  const problems = [];
  const prods = products.filter((r) => id(r) === appId);
  const pats = patents.filter((r) => id(r) === appId);
  const exs = excl.filter((r) => id(r) === appId);
  if (prods.length === 0) problems.push('not in FDA products.txt');

  await page.goto(`${BASE}#/application/${appId}`);
  await page.locator('h1').first().waitFor();
  await page.locator('#products table').waitFor();
  const h1 = (await page.locator('h1').first().innerText()).trim();
  // The heading lists every trade name in the application, comma-separated.
  const fdaNames = [...new Set(prods.map((p) => p.Trade_Name))].sort();
  const shownNames = h1.split(', ').sort();
  if (JSON.stringify(fdaNames) !== JSON.stringify(shownNames)) problems.push(`heading "${h1}" vs FDA trade names ${fdaNames.join(' / ')}`);

  // Products: one table row per FDA product, every column as FDA lists it.
  const rows = await page.locator('#products tbody tr').evaluateAll((trs) => trs.map((tr) => [...tr.cells].map((c) => c.innerText.trim())));
  if (rows.length !== prods.length) problems.push(`${rows.length} product rows shown, FDA lists ${prods.length}`);
  for (const p of prods) {
    const r = rows.find((x) => x[0] === p.Product_No);
    if (!r) { problems.push(`product ${p.Product_No} missing`); continue; }
    const [form, route] = p['DF;Route'].split(';');
    const expect = {
      trade: p.Trade_Name,
      strength: p.Strength,
      formRoute: `${form.trim()}; ${route.trim()}`.toUpperCase(),
      te: p.TE_Code || '—',
      approved: p.Approval_Date === 'Approved Prior to Jan 1, 1982' ? 'Prior to Jan 1, 1982' : fdaDateText(p.Approval_Date),
      rld: p.RLD, rs: p.RS, status: STATUS[p.Type],
    };
    const got = { trade: r[1], strength: r[2], formRoute: r[3].toUpperCase(), te: r[4], approved: r[5], rld: r[6], rs: r[7], status: r[8] };
    for (const k of Object.keys(expect)) if (expect[k] !== got[k]) problems.push(`product ${p.Product_No} ${k}: site "${got[k]}" vs FDA "${expect[k]}"`);
  }

  // Patents: every FDA row (patent, expiry, product, use code, flags) must be represented in the grouped table.
  const patRows = (await page.locator('#patents tbody tr').count()) > 0
    ? await page.locator('#patents tbody tr').evaluateAll((trs) => trs.map((tr) => [...tr.cells].map((c) => c.innerText.trim())))
    : [];
  for (const t of pats) {
    const r = patRows.find((x) => x[0].split('\n')[0] === t.Patent_No && x[1].startsWith(fdaDateText(t.Patent_Expire_Date_Text)));
    if (!r) { problems.push(`patent ${t.Patent_No} (${t.Patent_Expire_Date_Text}) missing`); continue; }
    const prodsShown = r[2].split(',').map((s) => s.trim());
    if (!prodsShown.includes(t.Product_No)) problems.push(`patent ${t.Patent_No}: product ${t.Product_No} not shown`);
    if (t.Patent_Use_Code) {
      if (!r[5].includes(t.Patent_Use_Code)) problems.push(`patent ${t.Patent_No}: use code ${t.Patent_Use_Code} not shown`);
      if (fdaCodes) {
        const def = fdaCodes.use[t.Patent_Use_Code];
        const expected = def ?? 'Definition not published';
        if (!r[5].replace(/\s+/g, ' ').includes(expected.replace(/\s+/g, ' '))) problems.push(`use code ${t.Patent_Use_Code}: definition differs from FDA`);
      }
    }
    // A flag shown as plain "Yes" must hold for every product in the row; "Yes (product …)" must name this product if set.
    for (const [col, flag] of [[3, t.Drug_Substance_Flag], [4, t.Drug_Product_Flag], [6, t.Delist_Flag]]) {
      const cell = r[col];
      if (flag === 'Y' && !(cell === 'Yes' || cell.includes(t.Product_No))) problems.push(`patent ${t.Patent_No} product ${t.Product_No}: flag Y not shown (col ${col})`);
      if (flag === '' && (cell === 'Yes' || (cell.startsWith('Yes') && cell.includes(t.Product_No)))) problems.push(`patent ${t.Patent_No} product ${t.Product_No}: flag shown but FDA has none (col ${col})`);
    }
  }
  const distinctPatentGroups = new Set(pats.map((t) => `${t.Patent_No}|${t.Patent_Expire_Date_Text}`)).size;
  if (patRows.length !== distinctPatentGroups) problems.push(`${patRows.length} patent rows shown, expected ${distinctPatentGroups} patent/expiry groups`);

  // Exclusivities: each distinct FDA (code, product, date) shown once, with FDA's definition.
  const exRows = (await page.locator('#exclusivity tbody tr').count()) > 0
    ? await page.locator('#exclusivity tbody tr').evaluateAll((trs) => trs.map((tr) => [...tr.cells].map((c) => c.innerText.trim())))
    : [];
  const distinctEx = [...new Map(exs.map((e) => [`${e.Exclusivity_Code}|${e.Product_No}|${e.Exclusivity_Date}`, e])).values()];
  if (exRows.length !== distinctEx.length) problems.push(`${exRows.length} exclusivity rows shown, FDA lists ${distinctEx.length} distinct (${exs.length} rows)`);
  for (const e of distinctEx) {
    const r = exRows.find((x) => x[0] === e.Exclusivity_Code && x[2] === e.Product_No && x[3].startsWith(fdaDateText(e.Exclusivity_Date)));
    if (!r) { problems.push(`exclusivity ${e.Exclusivity_Code} product ${e.Product_No} missing`); continue; }
    if (fdaCodes) {
      const expected = fdaCodes.excl[e.Exclusivity_Code] ?? 'Definition not published';
      if (r[1].replace(/\s+/g, ' ') !== expected.replace(/\s+/g, ' ')) problems.push(`exclusivity ${e.Exclusivity_Code}: definition differs from FDA`);
    }
  }

  const disclaimer = pats.length + exs.length > 0 ? await page.getByText('Listed dates are not generic entry dates').count() : 1;
  if (disclaimer === 0) problems.push('patent disclaimer not shown');

  results.push({
    application: appId, why, heading: h1,
    fda: { products: prods.length, patentRows: pats.length, exclusivityRows: exs.length },
    shown: { productRows: rows.length, patentRows: patRows.length, exclusivityRows: exRows.length },
    status: problems.length ? 'FAIL' : 'PASS', problems,
  });
  console.log(`${problems.length ? 'FAIL' : 'PASS'} ${appId} ${h1.padEnd(28)} products ${prods.length}, patent rows ${pats.length}, exclusivity rows ${exs.length}${problems.length ? `\n  - ${problems.join('\n  - ')}` : ''}`);
}

// Biologics licensed under the PHS Act are not in the Orange Book: searches must find nothing.
for (const name of BIOLOGICS) {
  const inFda = products.some((p) => p.Trade_Name === name);
  await page.goto(`${BASE}#/search?q=${name}&field=drug`);
  await page.getByRole('heading', { name: 'No applications found' }).or(page.getByRole('region', { name: 'Search results' })).first().waitFor();
  const hits = await page.getByRole('region', { name: 'Search results' }).locator('a[href*="/application/"]').count();
  const ok = !inFda && hits === 0;
  results.push({ application: `search:${name}`, why: 'biologic (BLA) - must not appear', status: ok ? 'PASS' : 'FAIL', problems: ok ? [] : [`${hits} results, in FDA file: ${inFda}`] });
  console.log(`${ok ? 'PASS' : 'FAIL'} search "${name}" -> ${hits} results (in FDA products.txt: ${inFda})`);
}

await browser.close();
if (args.out) writeFileSync(args.out, JSON.stringify(results, null, 1));
const failed = results.filter((r) => r.status === 'FAIL').length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
