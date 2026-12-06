/**
 * Vite plugin that writes THIRD-PARTY-NOTICES.txt into the build output.
 *
 * The production bundle contains code and fonts from npm packages whose
 * licenses (MIT, SIL Open Font License) require their copyright and license
 * text to accompany copies. The minifier drops license comments, so this
 * plugin copies each package's license file instead. The package list is the
 * runtime dependency tree from package.json "dependencies" (not dev tools,
 * which are never shipped). The build fails if the bundle contains a module
 * from any other package, or if a package has no license file, so the notice
 * cannot silently fall out of date.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';

interface Pkg {
  name: string;
  version: string;
  license: string;
  licenseText: string;
}

function packageDir(name: string, root: string): string {
  const dir = path.join(root, 'node_modules', name);
  if (!existsSync(path.join(dir, 'package.json'))) throw new Error(`third-party notices: ${name} is not installed`);
  return dir;
}

/** Runtime dependencies of the project, followed transitively through each package's "dependencies". */
export function runtimePackages(root: string): Pkg[] {
  const seen = new Map<string, Pkg>();
  const visit = (name: string) => {
    if (seen.has(name)) return;
    const dir = packageDir(name, root);
    const json = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')) as {
      version: string;
      license?: string;
      dependencies?: Record<string, string>;
    };
    const file = readdirSync(dir).find((f) => /^(licen[cs]e|copying)(\.(md|txt))?$/i.test(f));
    if (!file) throw new Error(`third-party notices: ${name} ships no license file`);
    seen.set(name, {
      name,
      version: json.version,
      license: json.license ?? 'see license text',
      licenseText: readFileSync(path.join(dir, file), 'utf8').trim(),
    });
    for (const dep of Object.keys(json.dependencies ?? {})) visit(dep);
  };
  const project = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')) as { dependencies?: Record<string, string> };
  for (const dep of Object.keys(project.dependencies ?? {})) visit(dep);
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** "react-dom" from ".../node_modules/react-dom/cjs/x.js", "@scope/pkg" for scoped packages. */
function packageOf(id: string): string | null {
  const m = /[\\/]node_modules[\\/]((?:@[^\\/]+[\\/])?[^\\/]+)/.exec(id.split('?')[0]);
  return m ? m[1].replace('\\', '/') : null;
}

export function thirdPartyNotices(): Plugin {
  let root = process.cwd();
  return {
    name: 'pharmdb-third-party-notices',
    apply: 'build',
    configResolved(config) {
      root = config.root;
    },
    generateBundle() {
      const pkgs = runtimePackages(root);
      const listed = new Set(pkgs.map((p) => p.name));
      const bundled = new Set<string>();
      for (const id of this.getModuleIds()) {
        const name = packageOf(id);
        if (name) bundled.add(name);
      }
      const unlisted = [...bundled].filter((n) => !listed.has(n));
      if (unlisted.length) throw new Error(`third-party notices: bundled packages missing from the notice: ${unlisted.join(', ')}`);

      const text = [
        'PharmDB includes the following third-party software in this website build.',
        'Each package is used under the license reproduced below.',
        "PharmDB's own code is under the MIT License (see LICENSE in the source repository);",
        'the FDA data and its terms are described in NOTICE.md there.',
        '',
        ...pkgs.flatMap((p) => ['='.repeat(78), `${p.name} ${p.version} (${p.license})`, '='.repeat(78), p.licenseText, '']),
      ].join('\n');
      this.emitFile({ type: 'asset', fileName: 'THIRD-PARTY-NOTICES.txt', source: text });
    },
  };
}
