/**
 * Publication safeguards: the third-party notice shipped with the build, and
 * the disclosure scan run on files before they are published.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { runtimePackages } from '../../scripts/third-party-notices.ts';

const root = path.join(import.meta.dirname, '..', '..');

describe('third-party notices', () => {
  it('covers every runtime dependency with its license text, and no dev tools', () => {
    const pkgs = runtimePackages(root);
    const names = pkgs.map((p) => p.name);
    expect(names).toEqual(expect.arrayContaining(['react', 'react-dom', 'react-router', 'scheduler', '@fontsource-variable/inter']));
    expect(names).not.toContain('vite');
    expect(names).not.toContain('typescript');
    for (const p of pkgs) expect(p.licenseText.length, p.name).toBeGreaterThan(200);
    expect(pkgs.find((p) => p.name === '@fontsource-variable/inter')?.licenseText).toContain('SIL OPEN FONT LICENSE');
  });
});

function scan(files: Record<string, string | Buffer>, extra: string[] = []): { code: number; out: string } {
  const dir = mkdtempSync(path.join(tmpdir(), 'pharmdb-scan-'));
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), body);
  }
  try {
    return { code: 0, out: execFileSync('node', [path.join(root, 'scripts', 'disclosure-scan.mjs'), dir, ...extra], { encoding: 'utf8' }) };
  } catch (err) {
    const e = err as { status: number; stdout: string };
    return { code: e.status, out: e.stdout };
  }
}

describe('disclosure scan', () => {
  it('passes clean files and GitHub no-reply addresses', () => {
    const r = scan({ 'a.md': 'Author: 123+someone@users.noreply.github.com\nPlain text.\n' });
    expect(r.code).toBe(0);
    expect(r.out).toContain('No findings.');
  });

  // Samples are assembled at run time so that this file itself passes the scan.
  it.each([
    ['personal e-mail', `contact: someone${'@'}example.edu`, 'e-mail address'],
    ['AI session link', `see https://claude${'.ai/code/'}${'session_'}0123456789abcdef`, 'AI session link or id'],
    ['pull-request link', `https://github.com/o/r/${'pull'}/12`, 'pull-request reference'],
    ['workflow run link', `https://github.com/o/r/actions/${'runs'}/123456789`, 'workflow run reference'],
    ['hosting configuration', `[[d1_${'databases'}]]`, 'previous hosting configuration'],
    ['local path', `built in /${'home'}/someone/project/`, 'local file path'],
    ['telephone number', `call (434) ${'555'}-0100`, 'telephone number'],
    ['token', `token ghp_${'a'.repeat(36)}`, 'credential-like string'],
  ])('flags a %s, masked', (_label, text, pattern) => {
    const r = scan({ 'docs/x.md': `ok\n${text}\n` });
    expect(r.code).toBe(1);
    expect(r.out).toContain(`${pattern}: `);
    expect(r.out).not.toContain(text.split(' ').pop());
  });

  it('flags personal terms from a separate file, and PNG text metadata', () => {
    const terms = path.join(mkdtempSync(path.join(tmpdir(), 'pharmdb-terms-')), 'terms.txt');
    writeFileSync(terms, '# comment\nJane Example\nlva\n');
    const chunk = (type: string, data: Buffer) => {
      const len = Buffer.alloc(4);
      len.writeUInt32BE(data.length);
      return Buffer.concat([len, Buffer.from(type, 'latin1'), data, Buffer.alloc(4)]);
    };
    const png = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', Buffer.alloc(13)),
      chunk('tEXt', Buffer.from('Comment\0hello', 'latin1')),
      chunk('IEND', Buffer.alloc(0)),
    ]);
    // Terms match whole words only: "lva" must not match inside "valvastatin".
    const r = scan({ 'README.md': 'by jane example\nvalvastatin\n', 'shot.png': png }, ['--terms', terms]);
    expect(r.code).toBe(1);
    expect(r.out).toContain('personal term #1: ');
    expect(r.out).not.toContain('personal term #2: ');
    expect(r.out).toContain('PNG metadata chunk: ');
  });
});
