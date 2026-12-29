// Packs gryphon-designmd as npm would publish it, installs the tarball in
// an empty project, and checks that it works there: the `gryphon` command,
// the library import, its types and the JSON schema (G4-19). This is what
// an npm user gets, not what the workspace sees.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import console from 'node:console';
import process from 'node:process';

const root = join(import.meta.dirname, '..');
const pkgDir = join(root, 'packages/gryphon-designmd');
const { version } = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'));
const work = mkdtempSync(join(tmpdir(), 'gryphon-pack-'));
const problems = [];
const run = (cmd, args, cwd, ok = [0]) => {
  try {
    return {
      code: 0,
      out: execFileSync(cmd, args, {
        cwd,
        encoding: 'utf8',
        stdio: 'pipe',
        // npm is a .cmd file on Windows, which needs a shell.
        shell: process.platform === 'win32',
      }),
    };
  } catch (error) {
    if (!ok.includes(error.status)) throw error;
    return { code: error.status, out: `${error.stdout ?? ''}${error.stderr ?? ''}` };
  }
};
/** The first lines of a failure, enough to see why. */
const firstLines = (text) => text.split('\n').slice(0, 4).join('\n');

try {
  // 1. The tarball holds the build, the schema and the docs, nothing else.
  const [pack] = JSON.parse(run('npm', ['pack', '--json', '--pack-destination', work], pkgDir).out);
  const allowed =
    /^(package\.json|README\.md|LICENSE|dist\/package\.json|dist\/src\/(core|cli)\/.+\.(js|d\.ts)|schema\/report-v1\.schema\.json)$/;
  for (const { path } of pack.files) {
    if (!allowed.test(path) || path.includes('.test.'))
      problems.push(`unexpected file in the package: ${path}`);
  }
  console.log(`${pack.filename}: ${pack.entryCount} files, ${(pack.size / 1024).toFixed(1)} KB`);

  // 2. Install it in an empty project, as a user would. No install scripts.
  const app = join(work, 'app');
  mkdirSync(app);
  writeFileSync(
    join(app, 'package.json'),
    '{ "name": "app", "private": true, "type": "module" }\n',
  );
  run(
    'npm',
    ['install', join(work, pack.filename), '--ignore-scripts', '--no-audit', '--no-fund'],
    app,
  );

  // 3. The command runs and finds a hard-coded colour.
  const bin = join(app, 'node_modules/.bin/gryphon');
  const shown = run('node', [bin, '--version'], app, [0, 1, 2]).out.trim();
  if (!shown.includes(version))
    problems.push(`gryphon --version printed "${firstLines(shown)}", not ${version}`);
  // The package README tells users to run `npx gryphon-designmd`. `--no`: never download.
  const viaNpx = run(
    'npm',
    ['exec', '--no', '--', 'gryphon-designmd', '--version'],
    app,
    [0, 1, 127],
  ).out.trim();
  if (!viaNpx.includes(version))
    problems.push(`npx gryphon-designmd --version printed "${firstLines(viaNpx)}"`);
  writeFileSync(join(app, 'DESIGN.md'), '---\ncolors:\n  primary: "#1B1A17"\n---\n');
  writeFileSync(join(app, 'a.css'), '.a { color: #6366f1; }\n');
  const checked = run('node', [bin, 'check'], app, [0, 1, 2]);
  if (checked.code !== 1 || !checked.out.includes('a.css'))
    problems.push(`gryphon check did not report a.css:\n${firstLines(checked.out)}`);

  // 4. The library imports, and the schema resolves.
  const lib = run(
    'node',
    [
      '--input-type=module',
      '-e',
      [
        "import { check, parseDesignMd } from 'gryphon-designmd';",
        "const schema = import.meta.resolve('gryphon-designmd/schema/report-v1.schema.json');",
        "console.log(typeof check, typeof parseDesignMd, schema.endsWith('.json'));",
      ].join('\n'),
    ],
    app,
    [0, 1],
  ).out.trim();
  if (lib !== 'function function true') problems.push(`library import gave "${firstLines(lib)}"`);

  // 5. The types work for a TypeScript user.
  writeFileSync(
    join(app, 'use.ts'),
    [
      "import { check, parseDesignMd, type Report } from 'gryphon-designmd';",
      'const parsed = parseDesignMd(\'---\\ncolors:\\n  a: "#000000"\\n---\\n\');',
      'if (parsed.ok) {',
      "  const report: Report = check({ designPath: 'DESIGN.md', tokens: parsed.tokens, files: [], toolVersion: '1' });",
      '  console.log(report.summary.errors);',
      '}',
    ].join('\n'),
  );
  const tsc = join(root, 'node_modules/typescript/bin/tsc');
  const types = run(
    'node',
    [
      tsc,
      '--noEmit',
      '--strict',
      '--module',
      'nodenext',
      '--moduleResolution',
      'nodenext',
      'use.ts',
    ],
    app,
    [0, 1, 2],
  );
  if (types.code !== 0) problems.push(`the types do not compile for a user:\n${types.out}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}

if (problems.length > 0) {
  console.error(`The npm package would not work for users:\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log('The packed package installs and works: command, library, types and schema.');
