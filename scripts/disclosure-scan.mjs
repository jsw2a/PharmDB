#!/usr/bin/env node
/**
 * Disclosure scan for files about to be published.
 *
 *   node scripts/disclosure-scan.mjs DIR [DIR ...] [--terms FILE] [--message FILE]
 *
 * Scans every file under each DIR (text and binary; binary files are read as
 * Latin-1 so embedded strings are found), PNG metadata chunks, and optionally a
 * commit message, for information that should not become public:
 *
 *   - e-mail addresses other than GitHub no-reply addresses;
 *   - private AI-assistant session links and identifiers;
 *   - private branch names, pull-request and workflow-run references, and
 *     the names of the private repositories;
 *   - configuration of the previous hosting setup (database and account ids);
 *   - local file-system paths;
 *   - strings that look like credentials;
 *   - telephone numbers (North American format);
 *   - any term listed in --terms FILE (one per line, case-insensitive, matched
 *     as a whole word so that e.g. a short term does not match inside a drug name). Keep
 *     that file outside the repository: it holds the personal details to look for.
 *
 * Findings are printed masked (pattern name, file, line, first characters only)
 * so the report itself does not repeat what it found. Exit status 1 if anything
 * was found, 0 if the files are clean.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const PATTERNS = [
  ['e-mail address', /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g],
  ['AI session link or id', /claude\.ai\/(?:code|chat)\/\S+|\bsession_[A-Za-z0-9]{12,}|Claude-Sessio[n]:/g],
  ['private branch name', /\bclaude\/[a-z]+-[a-z]+-[A-Za-z0-9]{6}\b/g],
  ['pull-request reference', /\/pull\/\d+|\bPR #\d+|refs\/pull\//g],
  ['workflow run reference', /\/actions\/runs\/\d+|\brun \d{9,}\b/g],
  ['private repository name', /PharmDB-(?:showcase|private-archive)\b/gi],
  ['previous hosting configuration', /\bwrangl[e]r\.toml\b|\bd1_databases\b|\bdatabase_id\b|\baccount_id\b/g],
  ['telephone number', /(?<![\w.-])(?:\+1[ .-]?)?\(?\d{3}\)?[ .-]\d{3}[ .-]\d{4}(?![\w.-])/g],
  ['UUID (possible private identifier)', /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi],
  ['local file path', /\/home\/[a-z][\w.-]*\/|\/root\/|\/tmp\/claude|[A-Za-z]:\\Users\\|\/Users\/[a-z][\w.-]*\//g],
  [
    'credential-like string',
    /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|sk-[A-Za-z0-9-]{20,}|AKIA[0-9A-Z]{16}|xox[abpr]-[A-Za-z0-9-]{10,})\b|-----BEGIN [A-Z ]*PRIVATE KEY-----/g,
  ],
];

/** Matches that are expected in published files. Each needs a reason. */
const ALLOWED = [
  // GitHub-provided no-reply addresses (the owner's commits, the Actions bot).
  { pattern: 'e-mail address', test: (m) => /@users\.noreply\.github\.com$/i.test(m) },
  // Disclosure of AI assistance in commit trailers.
  { pattern: 'e-mail address', test: (m) => m === 'noreply@anthropic.com' },
  // Third-party license texts must be reproduced verbatim, including their authors' addresses.
  { pattern: 'e-mail address', test: (_m, file) => path.basename(file) === 'THIRD-PARTY-NOTICES.txt' },
];

function parseArgs(argv) {
  const out = { dirs: [], terms: [], message: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--terms') {
      out.terms = readFileSync(argv[++i], 'utf8')
        .split(/\r?\n/)
        .map((t) => t.trim())
        .filter((t) => t && !t.startsWith('#'));
    } else if (argv[i] === '--message') out.message = argv[++i];
    else out.dirs.push(argv[i]);
  }
  if (!out.dirs.length && !out.message) {
    console.error('usage: node scripts/disclosure-scan.mjs DIR [DIR ...] [--terms FILE] [--message FILE]');
    process.exit(2);
  }
  return out;
}

function* walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      yield* walk(full);
    } else if (entry.isFile()) yield full;
  }
}

const mask = (s) => (s.length <= 4 ? '****' : `${s.slice(0, 3)}…(${s.length} chars)`);
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Text-bearing PNG chunks (tEXt, zTXt, iTXt, eXIf, tIME) are metadata that could carry personal details. */
function pngMetadataChunks(buf) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (!buf.subarray(0, 8).equals(sig)) return null;
  const found = [];
  for (let off = 8; off + 8 <= buf.length; ) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('latin1', off + 4, off + 8);
    if (['tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME'].includes(type)) found.push(type);
    off += 12 + len;
  }
  return found;
}

function scanText(label, text, patterns, findings) {
  const lines = text.split('\n');
  lines.forEach((line, i) => {
    for (const [name, re] of patterns) {
      re.lastIndex = 0;
      for (const m of line.matchAll(re)) {
        if (ALLOWED.some((a) => a.pattern === name && a.test(m[0], label))) continue;
        findings.push(`${name}: ${label}:${i + 1}: ${mask(m[0])}`);
      }
    }
  });
}

const args = parseArgs(process.argv.slice(2));
/** Whole-word match: a boundary is required wherever the term starts or ends with a letter or digit. */
const termRe = (t) => new RegExp(`${/^\w/.test(t) ? '(?<![A-Za-z0-9])' : ''}${escapeRe(t)}${/\w$/.test(t) ? '(?![A-Za-z0-9])' : ''}`, 'gi');
const patterns = [...PATTERNS, ...args.terms.map((t, i) => [`personal term #${i + 1}`, termRe(t)])];
const findings = [];
let files = 0;
let pngs = 0;

for (const dir of args.dirs) {
  for (const file of walk(dir)) {
    files++;
    const buf = readFileSync(file);
    const rel = path.relative(process.cwd(), file);
    const png = pngMetadataChunks(buf);
    if (png) {
      pngs++;
      if (png.length) findings.push(`PNG metadata chunk: ${rel}: ${[...new Set(png)].join(', ')}`);
    }
    // Binary files are read as Latin-1 so that embedded ASCII strings are still found.
    const isText = !buf.subarray(0, 8000).includes(0);
    scanText(rel, buf.toString(isText ? 'utf8' : 'latin1'), patterns, findings);
  }
}
if (args.message) scanText('commit message', readFileSync(args.message, 'utf8'), patterns, findings);

console.log(`Scanned ${files} files (${pngs} PNG images)${args.message ? ' and the commit message' : ''}; ${args.terms.length} personal terms checked.`);
if (findings.length) {
  console.log(`${findings.length} finding(s):`);
  for (const f of findings) console.log(`  ${f}`);
  process.exit(1);
}
console.log('No findings.');
