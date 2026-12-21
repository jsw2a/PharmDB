/**
 * PharmDB data pipeline.
 *
 *   npm run data:update                 # download, and rebuild if the FDA ZIP or code definitions changed
 *   npm run data:update -- --force      # rebuild even if the file is unchanged
 *   npm run data:update -- --zip FILE   # build from a local copy of the FDA ZIP (offline)
 *   npm run data:update -- --skip-codes # keep existing code definitions instead of fetching them
 *
 * Steps: download -> checksum/change detection -> unzip -> parse -> validate
 * -> fetch code definitions -> encode -> write to a staging directory ->
 * re-read and verify the staged files -> swap into public/data.
 *
 * Any failure exits non-zero BEFORE public/data is touched, so the previously
 * published dataset stays in place. In GitHub Actions the step outputs
 * `changed=true|false` for the workflow to decide whether to commit/deploy.
 */
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { unzipSync } from 'fflate';
import { decodeDataset, encodeDataset, type EncodedDataset } from '../src/data/encode.ts';
import { parseCodeDefinitionTable, parseExclusivity, parsePatents, parseProducts } from '../src/data/parse.ts';
import { SCHEMA_VERSION, type CodeDefinitions, type Dataset, type DatasetMeta } from '../src/data/schema.ts';
import { computeCounts, validateDataset } from '../src/data/validate.ts';

export const SOURCE = {
  pageUrl: 'https://www.fda.gov/drugs/drug-approvals-and-databases/orange-book-data-files',
  downloadUrl: 'https://www.fda.gov/media/76860/download?attachment',
  patentUseCodesUrl: 'https://www.accessdata.fda.gov/scripts/cder/ob/results_patent.cfm',
  exclusivityCodesUrl: 'https://www.accessdata.fda.gov/scripts/cder/ob/results_exclusivity.cfm',
};

// Note: FDA's accessdata host redirects to a 404 when the User-Agent contains a URL.
const USER_AGENT = 'Mozilla/5.0 (compatible; PharmDB-data-pipeline)';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_OUT_DIR = path.join(ROOT, 'public', 'data');
const RAW_DIR = path.join(ROOT, 'data', 'raw');

export interface Options {
  force: boolean;
  zip: string | null;
  skipCodes: boolean;
  /** Published data directory (default public/data). Staging/backup dirs are its siblings. */
  outDir?: string;
}

function parseArgs(argv: string[]): Options {
  const opts: Options = { force: false, zip: null, skipCodes: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--force') opts.force = true;
    else if (a === '--skip-codes') opts.skipCodes = true;
    else if (a === '--zip') opts.zip = argv[++i] ?? null;
    else throw new Error(`Unknown argument: ${a}`);
  }
  return opts;
}

const log = (msg: string) => console.log(`[data] ${msg}`);

function setOutput(name: string, value: string) {
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`);
}

function summary(markdown: string) {
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${markdown}\n`);
}

async function fetchWithRetry(url: string, attempts = 3): Promise<Response> {
  let lastError: unknown;
  for (let i = 1; i <= attempts; i++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT },
        redirect: 'follow',
        signal: AbortSignal.timeout(120_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText} for ${url}`);
      return res;
    } catch (err) {
      lastError = err;
      log(`attempt ${i}/${attempts} failed: ${(err as Error).message}`);
      if (i < attempts) await new Promise((r) => setTimeout(r, 2000 * 2 ** (i - 1)));
    }
  }
  throw lastError;
}

function readJson<T>(file: string): T | null {
  if (!existsSync(file)) return null;
  return JSON.parse(readFileSync(file, 'utf8')) as T;
}

/**
 * File name from FDA's Content-Disposition header (e.g. EOBZIP_2026_10.zip).
 * The value is used in a file path and a commit message, so anything other
 * than a plain file name is rejected.
 */
export function fileNameFromDisposition(header: string | null): string | null {
  if (!header) return null;
  const m = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(header);
  if (!m) return null;
  let name: string;
  try {
    name = decodeURIComponent(m[1].trim());
  } catch {
    return null;
  }
  return /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(name) ? name : null;
}

function extract(zipBytes: Uint8Array): { products: string; patents: string; exclusivity: string } {
  const files = unzipSync(zipBytes);
  const byName = new Map<string, Uint8Array>();
  for (const [name, data] of Object.entries(files)) byName.set(path.basename(name).toLowerCase(), data);
  // The files are ASCII; latin1 decoding never throws on unexpected bytes.
  const text = (name: string) => {
    const data = byName.get(name);
    if (!data) throw new Error(`ZIP does not contain ${name} (found: ${[...byName.keys()].join(', ')})`);
    return new TextDecoder('latin1').decode(data);
  };
  return { products: text('products.txt'), patents: text('patent.txt'), exclusivity: text('exclusivity.txt') };
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Deterministic ordering so that unchanged data produces identical files. */
function sortDataset(ds: Dataset): Dataset {
  const keyOf = (r: { applType: string; applNo: string; productNo: string }) => `${r.applType}${r.applNo}${r.productNo}`;
  return {
    products: [...ds.products].sort((a, b) => cmp(keyOf(a), keyOf(b))),
    patents: [...ds.patents].sort(
      (a, b) => cmp(keyOf(a), keyOf(b)) || cmp(a.patentNo, b.patentNo) || cmp(a.useCode, b.useCode),
    ),
    exclusivities: [...ds.exclusivities].sort((a, b) => cmp(keyOf(a), keyOf(b)) || cmp(a.code, b.code)),
  };
}

const fetchText = (url: string) => fetchWithRetry(url).then((r) => r.text());

/**
 * Fetches FDA's patent use code and exclusivity code lists. When both lists are
 * fetched and look complete they REPLACE the previous definitions entirely, so a
 * definition FDA corrected or withdrew is never kept. Only when FDA cannot be
 * reached (or returns an incomplete list) are the previous definitions reused;
 * `retrievedAt` then stays at the date they were actually retrieved.
 */
export async function loadCodeDefinitions(
  ds: Dataset,
  skip: boolean,
  previous: CodeDefinitions | null,
  fetcher: (url: string) => Promise<string> = fetchText,
): Promise<{ codes: CodeDefinitions; retrievedAt: string | null }> {
  let patentUse: Record<string, string> | null = null;
  let exclusivity: Record<string, string> | null = null;
  let retrievedAt: string | null = null;

  if (!skip) {
    try {
      const [p, e] = await Promise.all([fetcher(SOURCE.patentUseCodesUrl), fetcher(SOURCE.exclusivityCodesUrl)]);
      patentUse = parseCodeDefinitionTable(p);
      exclusivity = parseCodeDefinitionTable(e);
      if (Object.keys(patentUse).length < 1000 || Object.keys(exclusivity).length < 20) {
        throw new Error(
          `code tables look incomplete (${Object.keys(patentUse).length} use codes, ${Object.keys(exclusivity).length} exclusivity codes)`,
        );
      }
      retrievedAt = new Date().toISOString();
    } catch (err) {
      log(`WARNING: could not refresh code definitions (${(err as Error).message}); keeping previous definitions`);
      patentUse = null;
      exclusivity = null;
    }
  }

  // Fresh lists replace the previous ones; the previous ones are only a fallback.
  const allUse = patentUse ?? previous?.patentUseCodes ?? {};
  const allExcl = exclusivity ?? previous?.exclusivityCodes ?? {};

  const usedUse = new Set(ds.patents.map((p) => p.useCode).filter(Boolean));
  const usedExcl = new Set(ds.exclusivities.map((e) => e.code));
  const codes: CodeDefinitions = { patentUseCodes: {}, exclusivityCodes: {} };
  for (const code of [...usedUse].sort()) if (allUse[code]) codes.patentUseCodes[code] = allUse[code];
  for (const [code, def] of Object.entries(allExcl)) {
    // Keep base codes (NCE, ODE, PED...) plus every specific code the data references.
    if (!/-\d+$/.test(code) || usedExcl.has(code)) codes.exclusivityCodes[code] = def;
  }
  const missingUse = [...usedUse].filter((c) => !codes.patentUseCodes[c]);
  const missingExcl = [...usedExcl].filter((c) => !codes.exclusivityCodes[c]);
  if (missingUse.length) log(`note: ${missingUse.length} patent use codes have no published definition (e.g. ${missingUse.slice(0, 5).join(', ')})`);
  if (missingExcl.length) log(`note: ${missingExcl.length} exclusivity codes have no published definition (e.g. ${missingExcl.slice(0, 5).join(', ')})`);

  return { codes, retrievedAt: retrievedAt ?? null };
}

/** Compare dictionary contents, not JSON key ordering or retrieval timestamps. */
function sameDefinitions(a: CodeDefinitions, b: CodeDefinitions): boolean {
  const sameMap = (x: Record<string, string>, y: Record<string, string>) =>
    Object.keys(x).length === Object.keys(y).length &&
    Object.keys(x).every((key) => Object.hasOwn(y, key) && x[key] === y[key]);
  return sameMap(a.patentUseCodes, b.patentUseCodes) && sameMap(a.exclusivityCodes, b.exclusivityCodes);
}

function latest(values: (string | null)[]): string | null {
  let max: string | null = null;
  for (const v of values) if (v && (!max || v > max)) max = v;
  return max;
}

export async function run(opts: Options): Promise<'updated' | 'unchanged'> {
  const OUT_DIR = opts.outDir ?? DEFAULT_OUT_DIR;
  const STAGING_DIR = `${OUT_DIR}.staging`;
  const PREVIOUS_DIR = `${OUT_DIR}.previous`;
  try {
    return await runInner(opts, OUT_DIR, STAGING_DIR, PREVIOUS_DIR);
  } catch (err) {
    rmSync(STAGING_DIR, { recursive: true, force: true });
    throw err;
  }
}

async function runInner(opts: Options, OUT_DIR: string, STAGING_DIR: string, PREVIOUS_DIR: string): Promise<'updated' | 'unchanged'> {
  const previousMeta = readJson<DatasetMeta>(path.join(OUT_DIR, 'meta.json'));
  const previousCodes = readJson<CodeDefinitions>(path.join(OUT_DIR, 'codes.json'));

  // 1. Acquire the ZIP.
  let zipBytes: Uint8Array;
  let fileName: string | null;
  let lastModified: string | null = null;
  if (opts.zip) {
    log(`using local ZIP ${opts.zip}`);
    zipBytes = new Uint8Array(readFileSync(opts.zip));
    fileName = path.basename(opts.zip);
  } else {
    log(`downloading ${SOURCE.downloadUrl}`);
    const res = await fetchWithRetry(SOURCE.downloadUrl);
    zipBytes = new Uint8Array(await res.arrayBuffer());
    fileName = fileNameFromDisposition(res.headers.get('content-disposition'));
    const lm = res.headers.get('last-modified');
    lastModified = lm && !Number.isNaN(Date.parse(lm)) ? new Date(lm).toISOString() : null;
    mkdirSync(RAW_DIR, { recursive: true });
    writeFileSync(path.join(RAW_DIR, fileName ?? 'orange-book.zip'), zipBytes);
  }
  // Lets the workflow run the independent verifier (scripts/verify_dataset.py) on the same file.
  setOutput('zip_path', opts.zip ? path.resolve(opts.zip) : path.join(RAW_DIR, fileName ?? 'orange-book.zip'));
  if (zipBytes.length < 100_000) throw new Error(`downloaded file is only ${zipBytes.length} bytes; refusing to continue`);
  const sha256 = createHash('sha256').update(zipBytes).digest('hex');
  log(`file ${fileName ?? '(unnamed)'} - ${zipBytes.length} bytes - sha256 ${sha256}`);

  // 2. The ZIP and the separately maintained FDA code lists can change independently.
  const zipUnchanged = previousMeta?.source.sha256 === sha256 && previousMeta.schemaVersion === SCHEMA_VERSION;
  const unchanged = (reason: string): 'unchanged' => {
    log(reason);
    summary(reason);
    setOutput('changed', 'false');
    return 'unchanged';
  };
  if (zipUnchanged && !opts.force && opts.skipCodes) {
    return unchanged('FDA ZIP is unchanged; code refresh explicitly skipped.');
  }

  // 3. Parse and validate.
  const raw = extract(zipBytes);
  const dataset = sortDataset({
    products: parseProducts(raw.products),
    patents: parsePatents(raw.patents),
    exclusivities: parseExclusivity(raw.exclusivity),
  });
  const counts = computeCounts(dataset);
  log(`parsed ${counts.products} products, ${counts.patentRows} patent rows, ${counts.exclusivityRows} exclusivity rows`);

  const { errors, warnings } = validateDataset(dataset, previousMeta?.counts ?? null);
  for (const w of warnings) log(`warning: ${w}`);
  if (errors.length) {
    for (const e of errors.slice(0, 50)) log(`ERROR: ${e}`);
    throw new Error(`validation failed with ${errors.length} error(s); published dataset left unchanged`);
  }

  // 4. Code definitions.
  const { codes, retrievedAt } = await loadCodeDefinitions(dataset, opts.skipCodes, previousCodes);
  if (zipUnchanged && !opts.force) {
    if (retrievedAt === null) {
      return unchanged('FDA ZIP is unchanged; code lists could not be refreshed. Keeping published data.');
    }
    if (previousCodes && sameDefinitions(codes, previousCodes)) {
      return unchanged('FDA ZIP and published code definitions are unchanged.');
    }
    log('FDA ZIP is unchanged, but published code definitions have changed; rebuilding dataset.');
  }

  // 5. Encode and stage.
  const encoded = encodeDataset(dataset);
  const meta: DatasetMeta = {
    schemaVersion: SCHEMA_VERSION,
    // Retain the source provenance for a code-only update; the ZIP is byte-identical.
    source: zipUnchanged && !opts.force && previousMeta ? previousMeta.source : {
      pageUrl: SOURCE.pageUrl,
      downloadUrl: SOURCE.downloadUrl,
      fileName,
      lastModified: lastModified ?? (opts.zip ? previousMeta?.source.lastModified ?? null : null),
      sha256,
      bytes: zipBytes.length,
      retrievedAt: new Date().toISOString(),
    },
    codeDefinitions: {
      patentUseCodesUrl: SOURCE.patentUseCodesUrl,
      exclusivityCodesUrl: SOURCE.exclusivityCodesUrl,
      retrievedAt: retrievedAt ?? previousMeta?.codeDefinitions.retrievedAt ?? null,
    },
    processedAt: new Date().toISOString(),
    counts,
    latestApprovalDate: latest(dataset.products.map((p) => p.approvalDate)),
    latestPatentSubmissionDate: latest(dataset.patents.map((p) => p.submissionDate)),
  };

  rmSync(STAGING_DIR, { recursive: true, force: true });
  mkdirSync(STAGING_DIR, { recursive: true });
  writeFileSync(path.join(STAGING_DIR, 'orangebook.json'), JSON.stringify(encoded));
  writeFileSync(path.join(STAGING_DIR, 'codes.json'), JSON.stringify(codes));
  writeFileSync(path.join(STAGING_DIR, 'meta.json'), `${JSON.stringify(meta, null, 2)}\n`);

  // 6. Verify what was written by reading it back.
  const reread = decodeDataset(readJson<EncodedDataset>(path.join(STAGING_DIR, 'orangebook.json'))!);
  const recount = computeCounts(reread);
  if (JSON.stringify(recount) !== JSON.stringify(counts)) {
    throw new Error('staged dataset does not round-trip; published dataset left unchanged');
  }
  readJson(path.join(STAGING_DIR, 'codes.json'));
  readJson(path.join(STAGING_DIR, 'meta.json'));

  // 7. Swap staging into place, restoring the previous dataset if anything goes wrong.
  rmSync(PREVIOUS_DIR, { recursive: true, force: true });
  const hadPrevious = existsSync(OUT_DIR);
  if (hadPrevious) renameSync(OUT_DIR, PREVIOUS_DIR);
  try {
    renameSync(STAGING_DIR, OUT_DIR);
  } catch (err) {
    if (hadPrevious) renameSync(PREVIOUS_DIR, OUT_DIR);
    throw err;
  }
  rmSync(PREVIOUS_DIR, { recursive: true, force: true });

  log(`published ${fileName ?? 'dataset'} to public/data`);
  summary(
    [
      zipUnchanged && !opts.force ? '### Orange Book code definitions updated' : '### Orange Book data updated',
      `- Source file: \`${fileName}\` (sha256 \`${sha256.slice(0, 12)}…\`)`,
      `- Products: ${counts.products.toLocaleString('en-US')} · Applications: ${counts.applications.toLocaleString('en-US')}`,
      `- Patent rows: ${counts.patentRows.toLocaleString('en-US')} (${counts.distinctPatents.toLocaleString('en-US')} distinct patents)`,
      `- Exclusivity rows: ${counts.exclusivityRows.toLocaleString('en-US')}`,
      warnings.length ? `- Warnings: ${warnings.join('; ')}` : '- No validation warnings',
    ].join('\n'),
  );
  setOutput('changed', 'true');
  setOutput('file_name', fileName ?? '');
  return 'updated';
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run(parseArgs(process.argv.slice(2))).catch((err: Error) => {
    console.error(`[data] FAILED: ${err.message}`);
    setOutput('changed', 'false');
    process.exitCode = 1;
  });
}
