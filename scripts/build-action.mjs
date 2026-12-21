// Bundles the GitHub Action into action/dist/index.js (ADR 0006), with
// the licences of every bundled package in action/dist/licenses.txt.
// CI rebuilds and fails if the committed files differ.

import console from 'node:console';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';

import { build } from 'esbuild';

const root = resolve(import.meta.dirname, '..');
const out = join(root, 'action', 'dist');
const packageDir = join(root, 'packages/gryphon-designmd');
const { dependencies } = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8'));

// Resolve from our package, not the repo root: npm may hoist another
// tool's copy to the root (vue-tsc brings its own @vue/compiler-dom), and
// the bundle must contain the version our package pins.
const compilerDom = join(
  dirname(
    createRequire(join(packageDir, 'package.json')).resolve('@vue/compiler-dom/package.json'),
  ),
  'dist/compiler-dom.esm-browser.prod.js',
);
mkdirSync(out, { recursive: true });

const result = await build({
  entryPoints: [join(root, 'packages/gryphon-designmd/src/action/main.ts')],
  outfile: join(out, 'index.js'),
  bundle: true,
  platform: 'node',
  target: 'node24',
  format: 'esm',
  minify: true,
  legalComments: 'none',
  metafile: true,
  // Vue's browser build of the template parser has no Babel; the Node
  // build pulls in @babel/parser (about 0.5 MB) only for expressions we
  // never compile (ADR 0004). The playground uses the same build.
  alias: {
    '@vue/compiler-dom': compilerDom,
  },
  // Bundled CommonJS packages call require() for Node modules.
  banner: {
    js: "import{createRequire as __cr}from'node:module';const require=__cr(import.meta.url);",
  },
  logLevel: 'warning',
});

// Licences: one block per package found in the bundle's inputs.
const packages = new Map();
for (const input of Object.keys(result.metafile.inputs)) {
  const match = /node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(input);
  if (match === null) continue;
  const dir = join(root, input.slice(0, match.index + match[0].length));
  if (packages.has(match[1])) continue;
  const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  const file = readdirSync(dir).find((name) => /^(licen[cs]e|copying)/i.test(name));
  packages.set(match[1], {
    version: manifest.version,
    license: manifest.license,
    text:
      file === undefined
        ? '(no licence file in the package)'
        : readFileSync(join(dir, file), 'utf8').trim(),
  });
}
// Every bundled package we depend on directly must be the pinned version.
const wrong = [...packages]
  .filter(([name, p]) => dependencies[name] !== undefined && dependencies[name] !== p.version)
  .map(([name, p]) => `${name}: bundled ${p.version}, package.json pins ${dependencies[name]}`);
if (wrong.length > 0) {
  console.error(`The bundle has other versions than our package pins:\n  ${wrong.join('\n  ')}`);
  process.exit(1);
}

const names = [...packages.keys()].sort();
const licenses = names
  .map((name) => {
    const p = packages.get(name);
    return `${name} ${p.version} (${p.license})\n\n${p.text}`;
  })
  .join(`\n\n${'-'.repeat(72)}\n\n`);
writeFileSync(
  join(out, 'licenses.txt'),
  `Third-party code bundled in action/dist/index.js.\n\n${'-'.repeat(72)}\n\n${licenses}\n`,
);
console.log(
  `Built action/dist/index.js with ${names.length} bundled packages: ${names.join(', ')}.`,
);
