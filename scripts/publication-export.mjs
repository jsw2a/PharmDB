#!/usr/bin/env node
/**
 * Copies the files listed in publication/allowlist.txt, as committed at a git
 * revision (default HEAD), into an empty directory. Uncommitted changes and
 * files not on the list are never copied.
 *
 *   node scripts/publication-export.mjs OUTDIR [REVISION]
 *
 * Fails if OUTDIR is not empty or if a listed file does not exist at REVISION.
 * Prints the committed files that were left out, for review.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const [outDir, rev = 'HEAD'] = process.argv.slice(2);
if (!outDir) {
  console.error('usage: node scripts/publication-export.mjs OUTDIR [REVISION]');
  process.exit(2);
}
if (existsSync(outDir) && readdirSync(outDir).length) {
  console.error(`${outDir} is not empty`);
  process.exit(1);
}

const git = (...args) => execFileSync('git', args, { maxBuffer: 1 << 30 });
const listed = readFileSync('publication/allowlist.txt', 'utf8')
  .split(/\r?\n/)
  .map((l) => l.trim())
  .filter((l) => l && !l.startsWith('#'));
const committed = new Set(git('ls-tree', '-r', '--name-only', rev).toString().split('\n').filter(Boolean));

const missing = listed.filter((f) => !committed.has(f));
if (missing.length) {
  console.error(`listed but not committed at ${rev}:\n  ${missing.join('\n  ')}`);
  process.exit(1);
}
for (const file of listed) {
  const target = path.join(outDir, file);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, git('show', `${rev}:${file}`));
}
const left = [...committed].filter((f) => !listed.includes(f));
console.log(`Exported ${listed.length} files from ${rev} to ${outDir}.`);
console.log(`Not exported (${left.length}): ${left.join(', ') || 'none'}`);
