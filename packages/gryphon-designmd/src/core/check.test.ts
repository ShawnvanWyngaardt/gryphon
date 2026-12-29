import { describe, expect, it } from 'vitest';

import { check } from './check.js';
import { parseDesignMd } from './parser/parse.js';
import type { TokenSet } from './types.js';

function tokens(yaml: string): TokenSet {
  const parsed = parseDesignMd(`---\n${yaml}---\n`);
  if (!parsed.ok) throw new Error(parsed.error.message);
  return parsed.tokens;
}

const TOKENS = tokens('colors:\n  primary: "#1B1A17"\nspacing:\n  sm: 8px\n');

const run = (files: Record<string, string>, options = {}) =>
  check({
    designPath: 'DESIGN.md',
    tokens: TOKENS,
    files: Object.entries(files).map(([path, text]) => ({ path, text })),
    toolVersion: '0.0.0',
    options,
  });

describe('check: the whole pipeline on in-memory files (G4-11a)', () => {
  it('checks CSS, SCSS and Vue text and builds the report, with no file system', () => {
    const report = run({
      'a.css': '.a { color: #6366f1; }',
      'b.scss': '$x: 1px;\n.b { margin: 13px; }',
      'C.vue': '<template><i style="color: red"></i></template>',
    });
    expect(report.summary).toMatchObject({ files: 3, errors: 3, warnings: 0 });
    expect(report.findings.map((f) => `${f.file}:${f.line}:${f.column} ${f.value}`)).toEqual([
      'C.vue:1:28 red',
      'a.css:1:13 #6366f1',
      'b.scss:2:14 13px',
    ]);
  });

  it('reports categories it did not check, and values with no variable, as notices', () => {
    const report = run({ 'a.css': '.a { padding: 8px; }' });
    expect(report.notices.map((n) => n.kind)).toEqual([
      'category-not-checked',
      'category-not-checked',
      'category-not-checked',
      'no-variable',
    ]);
    expect(report.notices[0]?.message).toBe(
      'DESIGN.md defines no font family tokens, so font families were not checked.',
    );
  });

  it('suggests a fix from a token file among the files', () => {
    const report = run({ 'tokens.css': ':root { --sm: 8px; }', 'a.css': '.a { padding: 8px; }' });
    expect(report.findings.map((f) => f.fix)).toEqual(['var(--sm)']);
  });

  it('suggests a fix from an @theme file, and does not check its definitions', () => {
    const report = run({
      'app.css': '@import "tailwindcss";\n@theme { --color-ink: #1B1A17; --spacing-sm: 8px; }',
      'a.css': '.a { color: #1B1A17; padding: 8px; }',
    });
    expect(report.findings.map((f) => `${f.file} ${f.value} ${f.fix}`)).toEqual([
      'a.css #1B1A17 var(--color-ink)',
      'a.css 8px var(--spacing-sm)',
    ]);
  });

  it('applies rule settings, ignore comments and parse errors', () => {
    const report = run(
      {
        'a.css': '.a { color: #6366f1; }\n/* gryphon-ignore-next-line */\n.b { color: #ff0000; }',
        'bad.scss': '.x {',
      },
      { rules: { 'off-token': 'warning' } },
    );
    expect(report.summary).toMatchObject({ errors: 0, warnings: 1, suppressed: 1, skipped: 1 });
  });

  it('uses the token-source decision it is given (D3)', () => {
    const files = { 'theme.css': '.t { --brand: #123456; }' };
    expect(run(files).summary.errors).toBe(1);
    expect(
      run(files, { isTokenSource: (path: string) => path === 'theme.css' }).summary.errors,
    ).toBe(0);
  });

  it('reads context files for variables, theme and Tailwind, but never judges or counts them (PR 69)', () => {
    const report = check({
      designPath: 'DESIGN.md',
      tokens: TOKENS,
      files: [
        { path: 'a.css', text: '.a { padding: 8px; }' },
        { path: 'b.vue', text: '<template><i class="p-[13px]"></i></template>' },
      ],
      contextFiles: [
        { path: 'tokens.css', text: ':root { --sm: 8px; }\n.t { color: red; }' },
        { path: 'app.css', text: '@import "tailwindcss";\n.x { margin: 13px; }' },
        { path: 'broken.css', text: '.a {' },
      ],
      toolVersion: '0.0.0',
    });
    expect(report.findings.map((f) => `${f.file} ${f.value} ${f.fix ?? '-'}`)).toEqual([
      'a.css 8px var(--sm)',
      'b.vue p-[13px] -',
    ]);
    expect(report.summary).toMatchObject({ files: 2, skipped: 0 });
  });

  it('detects Tailwind from the files, unless told', () => {
    const vue = '<template><i class="p-[13px]"></i></template>';
    expect(run({ 'a.vue': vue }).summary.errors).toBe(0);
    expect(run({ 'a.vue': vue, 'app.css': '@import "tailwindcss";' }).summary.errors).toBe(1);
    expect(run({ 'a.vue': vue }, { tailwind: true }).summary.errors).toBe(1);
    expect(
      run({ 'a.vue': vue, 'app.css': '@import "tailwindcss";' }, { tailwind: false }).summary
        .errors,
    ).toBe(0);
  });
});

describe('check: files over 1 MB are skipped (G4-16, finding 5)', () => {
  // A pull request must not be able to slow its own check for minutes:
  // a 0.8 MB template nested 77,000 deep took 4.8 s in Vue's parser.
  const big = `${'.a { color: red; }\n'.repeat(60_000)}`; // about 1.1 MB

  it('skips a checked file over 1 MB with a reason, and checks the rest', () => {
    const report = run({ 'big.css': big, 'a.css': '.a { color: #6366f1; }' });
    expect(report.skipped).toEqual([
      { file: 'big.css', reason: 'larger than 1 MB (1.1 MB), so not checked' },
    ]);
    expect(report.findings.map((f) => f.file)).toEqual(['a.css']);
  });

  it('checks a file of exactly 1 MB', () => {
    const text = `.a { color: red; }${' '.repeat(1024 * 1024 - 18)}`;
    expect(text.length).toBe(1024 * 1024);
    expect(run({ 'a.css': text }).skipped).toEqual([]);
  });
});
