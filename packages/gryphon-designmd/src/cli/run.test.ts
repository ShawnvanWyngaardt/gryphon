import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { Ajv2020 } from 'ajv/dist/2020.js';
import { afterEach, describe, expect, it } from 'vitest';

import schema from '../../schema/report-v1.schema.json' with { type: 'json' };
import { run } from './run.js';

const DESIGN = `---
name: Test
colors:
  primary: "#1B1A17"
  accent: "#1F5C45"
spacing:
  sm: 8px
  md: 16px
rounded:
  sm: 2px
typography:
  body:
    fontFamily: Inter
    fontSize: 16px
---
`;

/**
 * A token file with variables for three tokens. Since G4-05 a raw token
 * value is listed one by one only when a variable could replace it, so
 * tests about warnings need this file.
 */
const TOKEN_FILE = {
  'tokens.css': ':root {\n  --primary: #1B1A17;\n  --sm: 8px;\n  --md: 16px;\n}\n',
};

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** Creates a temporary project from a map of relative paths to contents. */
function project(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'gryphon-cli-'));
  dirs.push(dir);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  return dir;
}

async function cli(
  cwd: string,
  ...argv: string[]
): Promise<{ code: number; out: string; err: string }> {
  let out = '';
  let err = '';
  const code = await run(argv, {
    cwd,
    env: {},
    stdout: { write: (s: string) => void (out += s), isTTY: false },
    stderr: { write: (s: string) => void (err += s) },
  });
  return { code, out, err };
}

describe('gryphon check: results and exit codes (AC5.1, AC5.3)', () => {
  it('reports off-token values with file, line and column, and exits 1', async () => {
    const dir = project({
      'DESIGN.md': DESIGN,
      ...TOKEN_FILE,
      'src/a.css': '.a {\n  color: #6366f1;\n  padding: 8px 13px;\n}\n',
    });
    const { code, out } = await cli(dir, 'check');
    expect(code).toBe(1);
    expect(out).toContain('src/a.css');
    expect(out).toMatch(/2:10 +error +off-token +#6366f1 is not a DESIGN\.md colour/);
    expect(out).toMatch(/3:16 +error +off-token +13px is not a DESIGN\.md spacing value/);
    expect(out).toMatch(/3:12 +warning +raw-token-value +8px is the value of spacing\.sm/);
    expect(out).toContain('2 errors, 1 warning in 1 file (2 files checked)');
  });

  it('exits 0 when there are only warnings', async () => {
    const dir = project({ 'DESIGN.md': DESIGN, ...TOKEN_FILE, 'a.css': '.a { color: #1B1A17; }' });
    const { code, out } = await cli(dir, 'check');
    expect(code).toBe(0);
    expect(out).toContain('0 errors, 1 warning');
  });

  it('fails on warnings past --max-warnings', async () => {
    const dir = project({ 'DESIGN.md': DESIGN, ...TOKEN_FILE, 'a.css': '.a { color: #1B1A17; }' });
    expect((await cli(dir, 'check', '--max-warnings', '0')).code).toBe(1);
    expect((await cli(dir, 'check', '--max-warnings', '1')).code).toBe(0);
  });

  it('says so when everything follows DESIGN.md', async () => {
    const dir = project({
      'DESIGN.md': DESIGN,
      'a.css': '.a { color: var(--primary); margin: 0; }',
    });
    const { code, out } = await cli(dir, 'check');
    expect(code).toBe(0);
    expect(out).toContain('No problems found in 1 file.');
  });

  it('checks only the paths given', async () => {
    const dir = project({
      'DESIGN.md': DESIGN,
      'a/x.css': '.a { color: red; }',
      'b/y.css': '.a { color: blue; }',
    });
    const { out } = await cli(dir, 'check', 'a');
    expect(out).toContain('a/x.css');
    expect(out).not.toContain('b/y.css');
  });

  it('checks an absolute path outside the current folder, even inside a git repo', async () => {
    const other = project({ 'DESIGN.md': DESIGN, 'src/x.css': '.a { color: red; }' });
    const here = project({ 'README.md': '' });
    execFileSync('git', ['init', '-q'], { cwd: here });
    const { code, out } = await cli(
      here,
      'check',
      join(other, 'src'),
      '--design',
      join(other, 'DESIGN.md'),
    );
    expect(code).toBe(1);
    expect(out).toContain('(1 file checked)');
  });

  it('checks a relative path that goes up out of the current folder', async () => {
    const parent = project({
      'app/DESIGN.md': DESIGN,
      'app/src/x.css': '.a { color: red; }',
      'tool/README.md': '',
    });
    const { out } = await cli(
      join(parent, 'tool'),
      'check',
      '../app/src',
      '--design',
      '../app/DESIGN.md',
    );
    expect(out).toContain('../app/src/x.css');
  });

  it('reports Vue findings at their line and column in the .vue file (G4-01)', async () => {
    const dir = project({
      'DESIGN.md': DESIGN,
      'src/Card.vue':
        '<template>\n  <div style="padding: 13px"></div>\n</template>\n\n<style scoped>\n.a { color: #6366f1; }\n</style>\n',
    });
    const { code, out } = await cli(dir, 'check');
    expect(code).toBe(1);
    expect(out).toContain('src/Card.vue');
    expect(out).toMatch(/2:24 +error +off-token +13px/);
    expect(out).toMatch(/6:13 +error +off-token +#6366f1/);
  });

  it('reports a Vue file it could not parse without stopping', async () => {
    const dir = project({
      'DESIGN.md': DESIGN,
      'Bad.vue': '<template><div></template>',
      'ok.css': '.a { color: red; }',
    });
    const { out } = await cli(dir, 'check');
    expect(out).toMatch(/Bad\.vue: skipped, could not parse: /);
    expect(out).toContain('ok.css');
  });

  it('reports files it could not parse without stopping (AC2.8)', async () => {
    const dir = project({
      'DESIGN.md': DESIGN,
      'bad.css': '.a { color: red;',
      'ok.css': '.a { color: blue; }',
    });
    const { code, out } = await cli(dir, 'check');
    expect(code).toBe(1);
    expect(out).toContain('bad.css: skipped, could not parse: Unclosed block');
    expect(out).toContain('ok.css');
  });
});

describe('gryphon check: DESIGN.md problems exit 2 (AC5.3)', () => {
  it('exits 2 when DESIGN.md is missing', async () => {
    const { code, err } = await cli(project({ 'a.css': '' }), 'check');
    expect(code).toBe(2);
    expect(err).toContain('Could not read DESIGN.md');
  });

  // On Windows and macOS the file system ignores case, so reading
  // DESIGN.md finds design.md and the parser reports the missing front
  // matter instead. Both outcomes tell the user what to do.
  const caseSensitive = (dir: string): boolean => {
    writeFileSync(join(dir, 'probe.TXT'), '');
    return !existsSync(join(dir, 'probe.txt'));
  };

  it('names a design.md with other letter case when DESIGN.md is missing (G4-24)', async () => {
    const dir = project({ 'design.md': '# Design', 'a.css': '' });
    const { code, err } = await cli(dir, 'check');
    expect(code).toBe(2);
    expect(err).toContain(
      caseSensitive(dir)
        ? 'Could not read DESIGN.md at DESIGN.md. Found design.md: pass --design design.md, or set "design" in gryphon.config.json.'
        : 'Tokens go in YAML front matter',
    );
  });

  it('looks for the other letter case in the folder of the path given', async () => {
    const dir = project({ 'docs/Design.MD': '# Design', 'a.css': '' });
    const { err } = await cli(dir, 'check', '--design', 'docs/DESIGN.md');
    expect(err).toContain(
      caseSensitive(dir)
        ? 'Found docs/Design.MD: pass --design docs/Design.MD'
        : 'Tokens go in YAML front matter',
    );
  });

  it('gives the usual advice when no file with that name exists in any case', async () => {
    const { err } = await cli(project({ 'a.css': '' }), 'check', '--design', 'nope/DESIGN.md');
    expect(err).toBe(
      'Could not read DESIGN.md at nope/DESIGN.md. Run gryphon in your project root, or pass --design <path>.\n',
    );
  });

  it('exits 2 with the parser message and line when DESIGN.md is invalid', async () => {
    const dir = project({ 'DESIGN.md': '---\ncolors:\n  ink: "{colors.nope}"\n---\n' });
    const { code, err } = await cli(dir, 'check');
    expect(code).toBe(2);
    expect(err).toContain(
      'DESIGN.md:3:8: colors.ink refers to {colors.nope}, which is not defined in DESIGN.md.',
    );
  });

  it('prints DESIGN.md warnings to stderr and carries on', async () => {
    const dir = project({
      'DESIGN.md': DESIGN.replace('name: Test', 'name: Test\nmotion:\n  fast: 1s'),
      'a.css': '',
    });
    const { code, err } = await cli(dir, 'check');
    expect(code).toBe(0);
    expect(err).toMatch(/DESIGN\.md:\d+:\d+: warning: "motion" is not a token group/);
  });

  it('skips categories DESIGN.md has no tokens for, with one notice each (D2)', async () => {
    const dir = project({
      'DESIGN.md': '---\ncolors:\n  primary: "#1B1A17"\n---\n',
      'a.css': '.a { color: red; padding: 13px; border-radius: 3px; }',
    });
    const { code, out, err } = await cli(dir, 'check');
    expect(code).toBe(1);
    expect(out).toContain('1 error, 0 warnings');
    expect(out).not.toContain('13px');
    expect(err).toContain('DESIGN.md defines no spacing tokens, so spacing was not checked.');
    expect(err).toContain('DESIGN.md defines no radius tokens, so radius was not checked.');
    expect(err).toContain(
      'DESIGN.md defines no font family tokens, so font families were not checked.',
    );
  });

  it('reads DESIGN.md from --design', async () => {
    const dir = project({ 'docs/DESIGN.md': DESIGN, 'a.css': '.a { color: #1B1A17; }' });
    expect((await cli(dir, 'check', '--design', 'docs/DESIGN.md')).code).toBe(0);
  });
});

describe('gryphon check: gryphon.config.json (G4-04, AC2.7)', () => {
  const css = '.a { color: #6366f1; padding: 8px; }';

  it('turns a rule off or changes its severity', async () => {
    const dir = project({
      'DESIGN.md': DESIGN,
      'a.css': css,
      'gryphon.config.json': JSON.stringify({
        rules: { 'raw-token-value': 'off', 'off-token': 'warning' },
      }),
    });
    const { code, out } = await cli(dir, 'check');
    expect(code).toBe(0);
    expect(out).toContain('0 errors, 1 warning');
    expect(out).toMatch(/warning +off-token +#6366f1/);
  });

  it('can make raw-token-value an error', async () => {
    const dir = project({
      'DESIGN.md': DESIGN,
      ...TOKEN_FILE,
      'a.css': '.a { padding: 8px; }',
      'gryphon.config.json': '{ "rules": { "raw-token-value": "error" } }',
    });
    expect((await cli(dir, 'check')).code).toBe(1);
  });

  it('applies include and exclude globs to the files found', async () => {
    const dir = project({
      'DESIGN.md': DESIGN,
      'src/a.css': css,
      'src/legacy/old.css': css,
      'other/b.css': css,
      'gryphon.config.json': '{ "include": ["src/**"], "exclude": ["**/legacy/**"] }',
    });
    const { out } = await cli(dir, 'check');
    expect(out).toContain('(1 file checked)');
    expect(out).toContain('src/a.css');
  });

  it('reads DESIGN.md from the config, and --design wins over it', async () => {
    const dir = project({
      'docs/DESIGN.md': DESIGN,
      'a.css': '.a { padding: 8px; }',
      'gryphon.config.json': '{ "design": "docs/DESIGN.md" }',
    });
    expect((await cli(dir, 'check')).code).toBe(0);
    expect((await cli(dir, 'check', '--design', 'nope.md')).code).toBe(2);
  });

  it('uses rootPx for rem values', async () => {
    const dir = project({
      'DESIGN.md': DESIGN,
      ...TOKEN_FILE,
      'a.css': '.a { padding: 1rem; }',
      'gryphon.config.json': '{ "rootPx": 8 }',
    });
    expect((await cli(dir, 'check')).out).toContain('1rem is the value of spacing.sm');
  });

  it('reads a config from --config', async () => {
    const dir = project({
      'DESIGN.md': DESIGN,
      ...TOKEN_FILE,
      'a.css': css,
      'ci/g.json': '{ "rules": { "off-token": "off" } }',
    });
    const { code, out } = await cli(dir, 'check', '--config', 'ci/g.json');
    // off-token is off, so only the raw-token-value warning for 8px is left.
    expect(code).toBe(0);
    expect(out).toContain('0 errors, 1 warning');
    expect(out).not.toContain('off-token');
  });

  it('uses tokenSources to decide where tokens may be defined (D3)', async () => {
    const files = {
      'DESIGN.md': DESIGN,
      // No :root, so without config this file is checked like any other.
      'styles/tokens.css': '.theme { --ink: #1B1A17; --other: #f34213; }',
      'src/hero.css': '.hero { --hero-orange: #f34213; --hero-ink: #1B1A17; }',
    };
    // Without config, neither file has :root, so both are checked.
    const auto = (await cli(project(files), 'check')).out;
    expect(auto).toContain('styles/tokens.css');
    expect(auto).toContain('src/hero.css');
    const dir = project({ ...files, 'gryphon.config.json': '{ "tokenSources": ["styles/**"] }' });
    const { out } = await cli(dir, 'check');
    expect(out).not.toContain('styles/tokens.css');
    expect(out).toMatch(/error +off-token +#f34213/);
    expect(out).toMatch(
      /warning +raw-token-value +#1B1A17 is the value of colors\.primary: use the token instead\. The variable is defined only inside \.theme\. Fix: var\(--ink\)/,
    );
  });

  it('exits 2 with a clear message for an invalid config', async () => {
    const dir = project({
      'DESIGN.md': DESIGN,
      'gryphon.config.json': '{ "rules": { "off-token": "loud" } }',
    });
    const { code, err } = await cli(dir, 'check');
    expect(code).toBe(2);
    expect(err).toContain('rule "off-token" must be "error", "warning" or "off".');
  });
});

describe('gryphon check: summary when categories were skipped (review of PR 19)', () => {
  it('says "in the checked categories" when DESIGN.md left some out', async () => {
    const dir = project({
      'DESIGN.md': '---\ncolors:\n  primary: "#1B1A17"\n---\n',
      'a.css': '.a { padding: 13px; }',
    });
    expect((await cli(dir, 'check')).out).toContain(
      'No problems found in the checked categories in 1 file.',
    );
  });

  it('keeps the plain wording when every category was checked', async () => {
    const dir = project({ 'DESIGN.md': DESIGN, 'a.css': '.a { margin: 0; }' });
    expect((await cli(dir, 'check')).out).toContain('No problems found in 1 file.');
  });
});

describe('gryphon check: ignore comments (G4-03, AC2.6)', () => {
  it('suppresses a finding and counts it in the summary', async () => {
    const dir = project({
      'DESIGN.md': DESIGN,
      'a.css':
        '.a {\n  /* gryphon-ignore-next-line: partner logo */\n  color: #6366f1;\n  padding: 13px;\n}',
    });
    const { code, out } = await cli(dir, 'check');
    expect(code).toBe(1);
    expect(out).not.toContain('#6366f1');
    expect(out).toContain('13px');
    expect(out).toContain('1 suppressed by ignore comments.');
  });

  it('can make the run pass when every error is suppressed', async () => {
    const dir = project({
      'DESIGN.md': DESIGN,
      'a.css': '/* gryphon-ignore-file */\n.a { color: #6366f1; }',
    });
    const { code, out } = await cli(dir, 'check');
    expect(code).toBe(0);
    expect(out).toContain('1 suppressed by ignore comments.');
  });

  it('counts suppressions in the JSON report', async () => {
    const dir = project({
      'DESIGN.md': DESIGN,
      'a.css': '/* gryphon-ignore-file */\n.a { color: red; padding: 8px; }',
    });
    const report = JSON.parse((await cli(dir, 'check', '--format', 'json')).out);
    expect(report.summary).toMatchObject({ errors: 0, warnings: 0, suppressed: 2 });
  });

  it('does not count a finding whose rule is turned off in the config', async () => {
    const dir = project({
      'DESIGN.md': DESIGN,
      'a.css': '/* gryphon-ignore-file */\n.a { padding: 8px; }',
      'gryphon.config.json': '{ "rules": { "raw-token-value": "off" } }',
    });
    expect((await cli(dir, 'check')).out).not.toContain('suppressed');
    // Control: with the rule on, the same file counts one suppression.
    const control = project({
      'DESIGN.md': DESIGN,
      'a.css': '/* gryphon-ignore-file */\n.a { padding: 8px; }',
    });
    expect((await cli(control, 'check')).out).toContain('1 suppressed by ignore comments.');
  });
});

describe('gryphon check: suggested fixes (G4-05, AC3.3)', () => {
  const TOKENS = ':root {\n  --primary: #1B1A17;\n  --space-sm: 8px;\n}\n';

  it('suggests the project own variable, in the JSON report and in the text', async () => {
    const dir = project({
      'DESIGN.md': DESIGN,
      'styles/tokens.css': TOKENS,
      'a.css': '.a { color: #1B1A17; padding: 8px; }',
    });
    const report = JSON.parse((await cli(dir, 'check', '--format', 'json')).out);
    expect(
      report.findings.map((f: { value: string; fix: string | null }) => [f.value, f.fix]),
    ).toEqual([
      ['#1B1A17', 'var(--primary)'],
      ['8px', 'var(--space-sm)'],
    ]);
    const { out } = await cli(dir, 'check');
    expect(out).toMatch(
      /#1B1A17 is the value of colors\.primary: use the token instead\. Fix: var\(--primary\)/,
    );
  });

  it('takes fixes from token files outside the paths given, but checks only the paths (PR 70)', async () => {
    const dir = project({
      'DESIGN.md': DESIGN,
      'styles/tokens.css': TOKENS,
      'src/a.css': '.a { color: #1B1A17; padding: 8px; }',
      'src/b.css': '.b { color: red; }',
    });
    const whole = JSON.parse((await cli(dir, 'check', '--format', 'json')).out);
    const report = JSON.parse((await cli(dir, 'check', 'src/a.css', '--format', 'json')).out);
    expect(report.findings).toEqual(
      whole.findings.filter((f: { file: string }) => f.file === 'src/a.css'),
    );
    expect(report.findings.map((f: { fix: string | null }) => f.fix)).toEqual([
      'var(--primary)',
      'var(--space-sm)',
    ]);
    expect(report.summary.files).toBe(1);
  });

  it('does not lend the current folder variables to paths outside it', async () => {
    const parent = project({
      'app/DESIGN.md': DESIGN,
      'app/src/a.css': '.a { padding: 8px; }',
      'tool/tokens.css': TOKENS,
    });
    const { out } = await cli(
      join(parent, 'tool'),
      'check',
      '../app/src',
      '--design',
      '../app/DESIGN.md',
      '--format',
      'json',
    );
    expect(JSON.parse(out).findings).toEqual([]);
  });

  it('replaces warnings that have no variable with one notice per token', async () => {
    const dir = project({
      'DESIGN.md': DESIGN,
      'styles/tokens.css': TOKENS,
      'a.css': '.a { font-size: 16px; }\n.b { font-size: 1rem; }',
      'b.css': '.c { font-size: 16px; }',
    });
    const { code, out, err } = await cli(dir, 'check', '--max-warnings', '0');
    expect(code).toBe(0);
    expect(out).toContain('No problems found in 3 files.');
    expect(err).toContain(
      '3 values in 2 files equal typography.body.fontSize (16px), but no CSS variable in your token files has that value. They are not listed one by one: define a variable for it to get a fix on each line.',
    );
  });

  it('still reports errors when no variable exists', async () => {
    const dir = project({ 'DESIGN.md': DESIGN, 'a.css': '.a { font-size: 13px; }' });
    const { code, out } = await cli(dir, 'check');
    expect(code).toBe(1);
    expect(out).toContain('off-token');
  });

  it('does not count suppressed values in the notice', async () => {
    const dir = project({
      'DESIGN.md': DESIGN,
      'a.css': '/* gryphon-ignore-next-line */\n.a { font-size: 16px; }\n.b { font-size: 16px; }',
    });
    const { err, out } = await cli(dir, 'check');
    expect(err).toContain('1 value in 1 file equals typography.body.fontSize (16px)');
    expect(out).toContain('1 suppressed by ignore comments.');
  });

  it('uses Google naming when the config asks for it, and then lists every value', async () => {
    const dir = project({
      'DESIGN.md': DESIGN,
      'gryphon.config.json': '{ "fixNaming": "google" }',
      'a.css': '.a { color: #1B1A17; font-size: 16px; }',
    });
    const { out, err } = await cli(dir, 'check', '--format', 'json');
    const report = JSON.parse(out);
    expect(report.findings.map((f: { fix: string | null }) => f.fix)).toEqual([
      'var(--color-primary)',
      'var(--text-body)',
    ]);
    expect(err).not.toContain('no CSS variable');
  });
});

describe('gryphon check: Tailwind classes in Vue templates (G4-02a, AC2.5)', () => {
  const vue = '<template>\n  <div class="flex p-[13px] p-2 bg-indigo-500"></div>\n</template>\n';

  it('checks class attributes when a CSS file imports Tailwind', async () => {
    const dir = project({
      'DESIGN.md': DESIGN,
      'app.css': '@import "tailwindcss";\n',
      'a.vue': vue,
    });
    const { code, out, err } = await cli(dir, 'check');
    expect(code).toBe(1);
    expect(out).toMatch(
      /2:20 +error +off-token +p-\[13px\] \(13px\) is not a DESIGN\.md spacing value/,
    );
    expect(out).toMatch(
      /2:33 +error +off-token +bg-indigo-500 \(oklch\(58\.5% 0\.233 277\.117\)\) is not a DESIGN\.md colour/,
    );
    // p-2 is 8px, the value of spacing.sm, but no variable or theme name has it yet.
    expect(err).toContain('1 value in 1 file equals spacing.sm (8px)');
  });

  it('checks class attributes when package.json depends on tailwindcss', async () => {
    const dir = project({
      'DESIGN.md': DESIGN,
      'package.json': JSON.stringify({ devDependencies: { tailwindcss: '4.3.5' } }),
      'a.vue': vue,
    });
    expect((await cli(dir, 'check')).out).toContain('p-[13px] (13px)');
  });

  it('leaves class attributes alone in a project without Tailwind', async () => {
    const dir = project({
      'DESIGN.md': DESIGN,
      'package.json': JSON.stringify({ dependencies: { bootstrap: '5.3.0' } }),
      'a.vue': vue,
    });
    const { code, out } = await cli(dir, 'check');
    expect(code).toBe(0);
    expect(out).toContain('No problems found in 1 file.');
  });

  it('uses the project @theme: theme names are on-token, and classes get theme fixes (G4-02b)', async () => {
    const dir = project({
      'DESIGN.md': DESIGN,
      'app.css':
        '@import "tailwindcss";\n@theme inline { --color-primary: var(--primary); --spacing-sm: 8px; }\n:root { --primary: #1B1A17; }\n.b { @apply p-[13px]; }\n',
      'a.vue':
        '<template>\n  <i class="bg-primary p-2 bg-[#1B1A17]" :class="[on && \'m-[13px]\']"></i>\n</template>\n',
    });
    const report = JSON.parse((await cli(dir, 'check', '--format', 'json')).out);
    expect(
      report.findings.map(
        (f: { file: string; value: string; fix: string | null }) => `${f.file} ${f.value} ${f.fix}`,
      ),
    ).toEqual([
      'a.vue p-2 p-sm',
      'a.vue bg-[#1B1A17] bg-primary',
      'a.vue m-[13px] null',
      'app.css p-[13px] null',
    ]);
  });

  it('lets the config switch class checking on or off', async () => {
    const on = project({
      'DESIGN.md': DESIGN,
      'gryphon.config.json': '{ "tailwind": true }',
      'a.vue': vue,
    });
    expect((await cli(on, 'check')).out).toContain('p-[13px] (13px)');
    const off = project({
      'DESIGN.md': DESIGN,
      'gryphon.config.json': '{ "tailwind": false }',
      'app.css': '@import "tailwindcss";',
      'a.vue': vue,
    });
    expect((await cli(off, 'check')).out).toContain('No problems found in 2 files.');
  });

  it('reports the class as written in the JSON report, with no extra fields', async () => {
    const dir = project({ 'DESIGN.md': DESIGN, 'app.css': '@tailwind utilities;', 'a.vue': vue });
    const report = JSON.parse((await cli(dir, 'check', '--format', 'json')).out);
    expect(new Ajv2020({ strict: true }).compile(schema)(report)).toBe(true);
    expect(
      report.findings.map((f: { value: string; property: string }) => `${f.property} ${f.value}`),
    ).toEqual(['class p-[13px]', 'class bg-indigo-500']);
  });
});

describe('gryphon check: notices in the JSON report (G4-08a)', () => {
  it('lists skipped categories and values with no variable, with the same words as stderr', async () => {
    const dir = project({
      'DESIGN.md':
        '---\ncolors:\n  primary: "#1B1A17"\ntypography:\n  body:\n    fontSize: 16px\n---\n',
      'a.css': '.a { font-size: 16px; }\n.b { font-size: 16px; color: red; }',
    });
    const { out, err } = await cli(dir, 'check', '--format', 'json');
    const report = JSON.parse(out);
    expect(new Ajv2020({ strict: true }).compile(schema)(report)).toBe(true);
    expect(report.notices).toEqual([
      {
        kind: 'category-not-checked',
        category: 'fontFamily',
        message: 'DESIGN.md defines no font family tokens, so font families were not checked.',
      },
      {
        kind: 'category-not-checked',
        category: 'spacing',
        message: 'DESIGN.md defines no spacing tokens, so spacing was not checked.',
      },
      {
        kind: 'category-not-checked',
        category: 'radius',
        message: 'DESIGN.md defines no radius tokens, so radius was not checked.',
      },
      {
        kind: 'no-variable',
        token: 'typography.body.fontSize',
        value: '16px',
        count: 2,
        files: 1,
        message:
          '2 values in 1 file equal typography.body.fontSize (16px), but no CSS variable in your token files has that value. They are not listed one by one: define a variable for it to get a fix on each line.',
      },
    ]);
    for (const notice of report.notices) expect(err).toContain(notice.message);
  });
});

describe('gryphon check: file discovery (AC2.9)', () => {
  it('checks .css, .scss and .vue, and skips node_modules, dist, build and coverage', async () => {
    const dir = project({
      'DESIGN.md': DESIGN,
      'a.css': '.a { color: red; }',
      'b.scss': '.b { color: red; }',
      'c.vue': '<style>.c { color: red; }</style>',
      'node_modules/x/x.css': '.x { color: red; }',
      'dist/d.css': '.d { color: red; }',
      'build/e.css': '.e { color: red; }',
      'coverage/f.css': '.f { color: red; }',
    });
    const { out } = await cli(dir, 'check');
    expect(out).toContain('3 errors, 0 warnings in 3 files (3 files checked)');
    expect(out).toContain('c.vue');
    expect(out).not.toMatch(/node_modules|dist\/|build\/|coverage\//);
  });

  it('respects .gitignore inside a git repository', async () => {
    const dir = project({
      'DESIGN.md': DESIGN,
      '.gitignore': 'generated/\n',
      'a.css': '.a { color: red; }',
      'generated/g.css': '.g { color: red; }',
    });
    execFileSync('git', ['init', '-q'], { cwd: dir });
    const { out } = await cli(dir, 'check');
    expect(out).toContain('(1 file checked)');
    expect(out).not.toContain('generated');
  });
});

describe('gryphon check: symlinks (G4-16, finding 1)', () => {
  // A link is followed only if its real path stays inside the project, so
  // a pull request cannot make the Action read and print a file elsewhere.
  // 'junction' makes folder links work on Windows without admin rights.
  const linkDir = (target: string, path: string): void => symlinkSync(target, path, 'junction');

  it('does not check files behind a folder link that leaves the project', async () => {
    const outside = project({ 'secret.css': '.s { color: red; }' });
    const dir = project({ 'DESIGN.md': DESIGN, 'a.css': '.a { color: red; }' });
    linkDir(outside, join(dir, 'styles'));
    const { out, err } = await cli(dir, 'check');
    expect(out).toContain('(1 file checked)');
    expect(out).not.toContain('secret');
    expect(err).toContain('Not checked: styles links outside the project.');
  });

  it('follows a folder link that stays inside the project', async () => {
    const dir = project({ 'DESIGN.md': DESIGN, 'real/a.css': '.a { color: red; }' });
    linkDir(join(dir, 'real'), join(dir, 'shared'));
    const { out, err } = await cli(dir, 'check');
    expect(out).toContain('(2 files checked)');
    expect(err).not.toContain('Not checked');
  });

  it('stops at a link back to a folder above it', async () => {
    const dir = project({ 'DESIGN.md': DESIGN, 'a.css': '.a { color: red; }' });
    linkDir(dir, join(dir, 'loop'));
    const { code, out } = await cli(dir, 'check');
    expect(code).toBe(1);
    expect(out).toContain('(1 file checked)');
  });

  it('prints the notice as ::notice with --format github', async () => {
    const outside = project({ 'secret.css': '.s { color: red; }' });
    const dir = project({ 'DESIGN.md': DESIGN, 'a.css': '.a { color: red; }' });
    linkDir(outside, join(dir, 'styles'));
    const { out } = await cli(dir, 'check', '--format', 'github');
    expect(out).toContain('::notice title=gryphon::Not checked: styles links outside the project.');
    expect(out).not.toContain('secret');
  });

  it('does not read a path given through a folder link that leaves the project', async () => {
    const outside = project({ 'secret.css': 'SECRET_TOKEN', 'sub/s2.css': 'SECRET_TOKEN' });
    const dir = project({ 'DESIGN.md': DESIGN, 'a.css': '.a { color: red; }' });
    linkDir(outside, join(dir, 'link'));
    const { out, err } = await cli(dir, 'check', 'link/secret.css', 'link/sub');
    expect(out + err).not.toContain('SECRET_TOKEN');
    expect(err).toContain('Not checked: link/secret.css links outside the project.');
    expect(err).toContain('Not checked: link/sub links outside the project.');
  });

  it('does not read file or folder links that leave the project in a git repository', async (ctx) => {
    const outside = project({ 'secret.txt': 'SECRET_TOKEN=abc', 's.css': '.s { color: red; }' });
    const dir = project({ 'DESIGN.md': DESIGN, 'a.css': '.a { color: red; }' });
    try {
      // File links need admin rights or developer mode on Windows.
      symlinkSync(join(outside, 'secret.txt'), join(dir, 'leak.css'));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EPERM') ctx.skip();
      throw error;
    }
    symlinkSync(outside, join(dir, 'styles'), 'dir');
    execFileSync('git', ['init', '-q'], { cwd: dir });
    const { out, err } = await cli(dir, 'check');
    expect(out).toContain('(1 file checked)');
    expect(out + err).not.toContain('SECRET_TOKEN');
    expect(err).toContain('Not checked: leak.css links outside the project.');
    expect(err).toContain('Not checked: styles links outside the project.');
  });
});

describe('gryphon check: missing paths and nothing to check (review of PR 70)', () => {
  it('exits 2 and names a path that does not exist', async () => {
    const dir = project({ 'DESIGN.md': DESIGN, 'a.css': '.a { color: red; }' });
    const { code, out, err } = await cli(dir, 'check', 'src/nope.css');
    expect(code).toBe(2);
    expect(out).toBe('');
    expect(err).toBe(
      'Could not find src/nope.css. Check the path, or run gryphon in your project root.\n',
    );
  });

  it('names every missing path, and checks none of the others', async () => {
    const dir = project({ 'DESIGN.md': DESIGN, 'a.css': '.a { color: red; }' });
    execFileSync('git', ['init', '-q'], { cwd: dir });
    const { code, out, err } = await cli(dir, 'check', 'a.css', 'x', 'y.css');
    expect(code).toBe(2);
    expect(out).toBe('');
    expect(err).toContain('Could not find x.');
    expect(err).toContain('Could not find y.css.');
  });

  it('exits 0 with a clear notice when no paths are given and no files are found', async () => {
    const dir = project({ 'DESIGN.md': DESIGN, 'src/app.ts': '' });
    const { code, out } = await cli(dir, 'check');
    expect(code).toBe(0);
    expect(out).toBe('Nothing to check: found no CSS, SCSS or Vue files in this folder.\n');
    expect(out).not.toContain('No problems found');
  });

  it('says the same when the paths given exist but hold no files to check', async () => {
    const dir = project({ 'DESIGN.md': DESIGN, 'src/app.ts': '', 'a.css': '.a { color: red; }' });
    const { code, out } = await cli(dir, 'check', 'src');
    expect(code).toBe(0);
    expect(out).toBe('Nothing to check: found no CSS, SCSS or Vue files in the paths given.\n');
  });

  it('keeps stdout valid JSON and writes the notice to stderr with --format json', async () => {
    const dir = project({ 'DESIGN.md': DESIGN });
    const { code, out, err } = await cli(dir, 'check', '--format', 'json');
    expect(code).toBe(0);
    expect(JSON.parse(out).summary.files).toBe(0);
    expect(err).toContain('Nothing to check: found no CSS, SCSS or Vue files in this folder.');
  });

  it('writes the notice as a GitHub notice with --format github', async () => {
    const dir = project({ 'DESIGN.md': DESIGN });
    const { code, out } = await cli(dir, 'check', '--format', 'github');
    expect(code).toBe(0);
    expect(out).toBe(
      '::notice title=gryphon::Nothing to check: found no CSS, SCSS or Vue files in this folder.\n',
    );
  });
});

describe('gryphon check: --format github (review of PR 46)', () => {
  it('writes one GitHub annotation per finding, notices and a summary line', async () => {
    const dir = project({
      'DESIGN.md': '---\ncolors:\n  primary: "#1B1A17"\nspacing:\n  sm: 8px\n---\n',
      'tokens.css': ':root { --sm: 8px; }',
      'src/a, b.css': '.a {\n  color: #6366f1;\n  padding: 8px;\n}\n',
      'bad.scss': '.x {',
    });
    const { code, out } = await cli(dir, 'check', '--format', 'github');
    expect(code).toBe(1);
    expect(out.split('\n')).toEqual([
      '::error file=src/a%2C b.css,line=2,col=10,title=gryphon off-token::#6366f1 is not a DESIGN.md colour, and no token is close. Nearest is colors.primary (#1B1A17). If this colour is intended, add it to DESIGN.md.',
      '::warning file=src/a%2C b.css,line=3,col=12,title=gryphon raw-token-value::8px is the value of spacing.sm: use the token instead. Fix: var(--sm)',
      expect.stringMatching(
        /^::warning file=bad\.scss,title=gryphon skipped::Not checked: could not parse: /,
      ),
      '::notice title=gryphon::DESIGN.md defines no font family tokens, so font families were not checked.',
      '::notice title=gryphon::DESIGN.md defines no font size tokens, so font sizes were not checked.',
      '::notice title=gryphon::DESIGN.md defines no radius tokens, so radius was not checked.',
      '1 error, 1 warning in 1 file (3 files checked)',
      '',
    ]);
  });

  it('writes DESIGN.md warnings as annotations on DESIGN.md', async () => {
    const dir = project({
      'DESIGN.md': DESIGN.replace('name: Test', 'name: Test\nmotion:\n  fast: 1s'),
      'a.css': '',
    });
    const { out, err } = await cli(dir, 'check', '--format', 'github');
    expect(out).toMatch(
      /^::warning file=DESIGN\.md,line=\d+,col=\d+,title=gryphon DESIGN\.md::"motion" is not a token group/m,
    );
    expect(err).toBe('');
  });

  it('never prints lines that a problem matcher for ESLint output would take', async () => {
    const dir = project({ 'DESIGN.md': DESIGN, 'a.css': '.a { color: #6366f1; }' });
    const { out } = await cli(dir, 'check', '--format', 'github');
    expect(out).not.toMatch(/^\s+\d+:\d+\s+(error|warning)/m);
  });

  it('lists github in the help and in the error for an unknown format', async () => {
    expect((await cli(project({}), '--help')).out).toContain('--format text|json|github');
    expect((await cli(project({}), 'check', '--format', 'xml')).err).toContain(
      '--format must be text, json or github, not "xml".',
    );
  });
});

describe('gryphon check: output (AC5.2, AC5.4)', () => {
  it('prints a report that matches the JSON schema with --format json', async () => {
    const dir = project({
      'DESIGN.md': DESIGN,
      ...TOKEN_FILE,
      'a.css': '.a { color: #6366f1; padding: 1em; }',
    });
    const { code, out } = await cli(dir, 'check', '--format', 'json');
    expect(code).toBe(1);
    const report = JSON.parse(out);
    const validate = new Ajv2020({ strict: true }).compile(schema);
    expect(validate(report)).toBe(true);
    expect(report.summary).toMatchObject({ files: 2, errors: 1, warnings: 1 });
    expect(report.findings[1]).toMatchObject({ value: '1em', approximate: true });
  });

  it('never uses colour as the only signal, and adds no colour codes when not a terminal', async () => {
    const dir = project({ 'DESIGN.md': DESIGN, 'a.css': '.a { color: red; }' });
    const { out } = await cli(dir, 'check');
    expect(out).toContain('error');
    // eslint-disable-next-line no-control-regex
    expect(out).not.toMatch(/\u001b\[/);
  });

  it('uses colour in a terminal, unless NO_COLOR is set', async () => {
    const dir = project({ 'DESIGN.md': DESIGN, 'a.css': '.a { color: red; }' });
    let out = '';
    const io = (env: Record<string, string>) => ({
      cwd: dir,
      env,
      stdout: { write: (s: string) => void (out += s), isTTY: true },
      stderr: { write: () => undefined },
    });
    await run(['check'], io({}));
    // eslint-disable-next-line no-control-regex
    expect(out).toMatch(/\u001b\[/);
    out = '';
    await run(['check'], io({ NO_COLOR: '1' }));
    // eslint-disable-next-line no-control-regex
    expect(out).not.toMatch(/\u001b\[/);
  });

  it('marks approximate em findings in text output', async () => {
    const dir = project({ 'DESIGN.md': DESIGN, ...TOKEN_FILE, 'a.css': '.a { padding: 1em; }' });
    expect((await cli(dir, 'check')).out).toContain('Approximate: em is measured');
  });
});

describe('gryphon: help, version and bad usage (AC5.2)', () => {
  it('prints help and exits 0', async () => {
    const { code, out } = await cli(project({}), '--help');
    expect(code).toBe(0);
    expect(out).toContain('Usage: gryphon check [paths...]');
  });

  it('prints the version', async () => {
    const { code, out } = await cli(project({}), '--version');
    expect(code).toBe(0);
    expect(out.trim()).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('exits 2 on an unknown option or command, with a hint', async () => {
    for (const argv of [
      ['check', '--nope'],
      ['lint'],
      ['check', '--format', 'xml'],
      ['check', '--max-warnings', 'x'],
    ]) {
      const { code, err } = await cli(project({}), ...argv);
      expect(code).toBe(2);
      expect(err).toContain('gryphon --help');
    }
  });
});
