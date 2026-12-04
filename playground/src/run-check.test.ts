import { describe, expect, it } from 'vitest';

import { EXAMPLE } from './example.js';
import { runCheck } from './run-check.js';

const DESIGN = '---\ncolors:\n  primary: "#1B1A17"\nspacing:\n  sm: 8px\n---\n';

describe('runCheck: the playground check (G4-11b, AC7.1)', () => {
  it('checks pasted CSS against a pasted DESIGN.md', () => {
    const result = runCheck(DESIGN, '.a {\n  color: #6366f1;\n  padding: 8px;\n}', 'css');
    expect(result.kind).toBe('report');
    if (result.kind !== 'report') return;
    expect(result.report.findings.map((f) => `${f.line}:${f.column} ${f.rule} ${f.value}`)).toEqual(
      ['2:10 off-token #6366f1'],
    );
    expect(result.report.notices.some((n) => n.kind === 'no-variable')).toBe(true);
  });

  it('reads SCSS and Vue by the type picked', () => {
    const scss = runCheck(DESIGN, '$x: 1px;\n.a { margin: 13px; }', 'scss');
    expect(scss.kind === 'report' && scss.report.findings[0]?.line).toBe(2);
    const vue = runCheck(DESIGN, '<template><i style="color: red"></i></template>', 'vue');
    expect(vue.kind === 'report' && vue.report.findings[0]?.value).toBe('red');
  });

  it('explains a DESIGN.md problem in plain words, with its line', () => {
    expect(runCheck('# Just prose', '.a {}', 'css')).toEqual({
      kind: 'design-error',
      message:
        'No design tokens found in DESIGN.md. Tokens go in YAML front matter: a block at the very top of the file that starts and ends with a line of three dashes (---). Prose alone is not checked.',
    });
    const broken = runCheck('---\ncolors:\n  ink: "{colors.nope}"\n---\n', '', 'css');
    expect(broken).toEqual({
      kind: 'design-error',
      message: 'Line 3: colors.ink refers to {colors.nope}, which is not defined in DESIGN.md.',
    });
  });

  it('reports code that cannot be parsed as skipped, not as a crash', () => {
    const result = runCheck(DESIGN, '.a {', 'css');
    expect(result.kind === 'report' && result.report.skipped[0]?.reason).toMatch(
      /^could not parse/,
    );
  });

  it('gives errors, warnings and a fix on the built-in example', () => {
    const result = runCheck(EXAMPLE.design, EXAMPLE.code, EXAMPLE.kind);
    expect(result.kind).toBe('report');
    if (result.kind !== 'report') return;
    const rules = new Set(result.report.findings.map((f) => f.rule));
    expect(rules).toEqual(new Set(['off-token', 'raw-token-value']));
    expect(result.report.findings.some((f) => f.fix !== null)).toBe(true);
  });
});
