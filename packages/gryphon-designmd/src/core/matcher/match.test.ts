import { describe, expect, it } from 'vitest';

import { parseDesignMd } from '../parser/parse.js';
import type { Category, Occurrence, TokenSet } from '../types.js';
import { createMatcher, ungovernedCategories } from './match.js';

function tokenSet(yaml: string): TokenSet {
  const result = parseDesignMd(`---\n${yaml}---\n`);
  if (!result.ok) throw new Error(result.error.message);
  return result.tokens;
}

const tokens = tokenSet(`colors:
  primary: "#1B1A17"
  tertiary: "#1F5C45"
  neutral: "#F6F3EC"
  ink: "{colors.primary}"
typography:
  body:
    fontFamily: Atkinson Hyperlegible Next
    fontSize: 16px
  code:
    fontFamily: "Atkinson Hyperlegible Mono"
    fontSize: 0.875rem
  hero:
    fontSize: 2.5em
rounded:
  none: 0px
  sm: 2px
  md: 4px
spacing:
  xs: 4px
  sm: 8px
  md: 16px
  lg: 24px
components:
  button:
    padding: 12px
`);

const match = createMatcher(tokens);

function occ(category: Category, value: string, property = 'x'): Occurrence {
  return { file: 'a.css', line: 3, column: 5, property, value, category };
}

describe('colours', () => {
  it('a value equal to a token is a raw-token-value warning, whatever the spelling', () => {
    for (const value of ['#1B1A17', '#1b1a17', 'rgb(27 26 23)']) {
      expect(match(occ('color', value))).toMatchObject({
        rule: 'raw-token-value',
        severity: 'warning',
        nearest: { path: 'colors.primary', value: '#1B1A17', distance: 0 },
      });
    }
  });

  it('when two tokens have the same value, the first defined wins (ADR 0005)', () => {
    expect(match(occ('color', '#1b1a17'))?.nearest?.path).toBe('colors.primary');
  });

  it('an off-token colour is an error with the nearest token by OKLab distance', () => {
    const finding = match(occ('color', '#205d46', 'color'));
    expect(finding).toMatchObject({
      rule: 'off-token',
      severity: 'error',
      file: 'a.css',
      line: 3,
      column: 5,
      property: 'color',
      value: '#205d46',
      category: 'color',
      nearest: { path: 'colors.tertiary', value: '#1F5C45' },
      approximate: false,
    });
    expect(finding?.nearest?.distance).toBeGreaterThan(0);
    expect(finding?.nearest?.distance).toBeLessThan(0.02);
    expect(finding?.message).toBe(
      '#205d46 is not a DESIGN.md colour. It looks the same as colors.tertiary (#1F5C45): use the token.',
    );
  });

  it('says when no token is close', () => {
    const finding = match(occ('color', '#6366f1'));
    expect(finding?.nearest?.distance).toBeGreaterThan(0.1);
    expect(finding?.message).toBe(
      '#6366f1 is not a DESIGN.md colour, and no token is close. Nearest is colors.tertiary (#1F5C45). If this colour is intended, add it to DESIGN.md.',
    );
  });

  it('a medium distance gets a plain "nearest" message', () => {
    expect(match(occ('color', '#2e6b54'))?.message).toBe(
      '#2e6b54 is not a DESIGN.md colour. Nearest token: colors.tertiary (#1F5C45).',
    );
  });

  it('the same colour with a different opacity is off-token, and the message says why', () => {
    const finding = match(occ('color', 'rgb(27 26 23 / 50%)'));
    expect(finding?.rule).toBe('off-token');
    expect(finding?.nearest).toMatchObject({ path: 'colors.primary', distance: 0 });
    expect(finding?.message).toContain('different opacity');
  });

  it('returns null for values it cannot judge', () => {
    expect(match(occ('color', 'currentColor'))).toBeNull();
    expect(match(occ('color', 'var(--brand)'))).toBeNull();
  });
});

describe('sizes', () => {
  it('compares spacing only with spacing tokens, including component padding', () => {
    expect(match(occ('spacing', '12px'))).toMatchObject({
      rule: 'raw-token-value',
      nearest: { path: 'components.button.padding', distance: 0 },
    });
  });

  it('suggests the nearest spacing.* token, not a closer component padding (review of PR 46)', () => {
    expect(match(occ('spacing', '13px'))).toMatchObject({
      rule: 'off-token',
      nearest: { path: 'spacing.md', value: '16px', distance: 3 },
      message: '13px is not a DESIGN.md spacing value. Nearest token: spacing.md (16px), 3px away.',
    });
  });

  it('names the spacing.* token when a component padding has the same value', () => {
    const both = createMatcher(
      tokenSet('spacing:\n  sm: 8px\ncomponents:\n  chip:\n    padding: 8px\n'),
    );
    expect(both(occ('spacing', '8px'))?.nearest?.path).toBe('spacing.sm');
    const componentFirst = createMatcher(
      tokenSet('components:\n  chip:\n    padding: 8px\nspacing:\n  sm: 8px\n'),
    );
    expect(componentFirst(occ('spacing', '8px'))?.nearest?.path).toBe('spacing.sm');
  });

  it('falls back to component paddings when DESIGN.md has no spacing.* tokens', () => {
    const only = createMatcher(tokenSet('components:\n  chip:\n    padding: 12px\n'));
    expect(only(occ('spacing', '13px'))).toMatchObject({
      nearest: { path: 'components.chip.padding', distance: 1 },
    });
  });

  it('does the same for radius: rounded.* first, component radii as fallback', () => {
    const radius = createMatcher(
      tokenSet('rounded:\n  md: 8px\ncomponents:\n  card:\n    rounded: 5px\n'),
    );
    expect(radius(occ('radius', '4px'))?.nearest).toMatchObject({
      path: 'rounded.md',
      distance: 4,
    });
    expect(radius(occ('radius', '5px'))?.nearest).toMatchObject({
      path: 'components.card.rounded',
      distance: 0,
    });
  });

  it('compares radius only with rounded tokens', () => {
    expect(match(occ('radius', '3px'))).toMatchObject({
      nearest: { path: 'rounded.sm', distance: 1 },
    });
  });

  it('compares font sizes only with typography font sizes, across units', () => {
    expect(match(occ('fontSize', '14px'))).toMatchObject({
      rule: 'raw-token-value',
      nearest: { path: 'typography.code.fontSize', value: '0.875rem', distance: 0 },
    });
    expect(match(occ('fontSize', '1rem'))?.nearest?.path).toBe('typography.body.fontSize');
  });

  it('ties go to the token defined first', () => {
    // 6px is 2px from both xs (4px) and sm (8px).
    expect(match(occ('spacing', '6px'))?.nearest?.path).toBe('spacing.xs');
  });

  it('matches negative spacing on its absolute value', () => {
    expect(match(occ('spacing', '-8px'))).toMatchObject({
      rule: 'raw-token-value',
      nearest: { path: 'spacing.sm', distance: 0 },
    });
  });

  it('allows 0 in any unit, and returns null for values it cannot convert', () => {
    expect(match(occ('spacing', '0'))).toBeNull();
    expect(match(occ('spacing', '0px'))).toBeNull();
    expect(match(occ('spacing', '50%'))).toBeNull();
    expect(match(occ('spacing', 'auto'))).toBeNull();
  });

  it('uses the configured root size', () => {
    const at10 = createMatcher(tokens, { rootPx: 10 });
    expect(at10(occ('fontSize', '1.6rem'))).toMatchObject({
      rule: 'raw-token-value',
      nearest: { path: 'typography.body.fontSize' },
    });
  });
});

describe('em values are approximate (review of PR 10)', () => {
  it('marks a finding approximate when the value in the code uses em', () => {
    const finding = match(occ('spacing', '1em'));
    expect(finding).toMatchObject({ rule: 'raw-token-value', approximate: true });
    expect(finding?.message).toContain(
      'Approximate: em is measured as if the parent font size were 16px.',
    );
  });

  it('marks a finding approximate when the matched token uses em', () => {
    expect(match(occ('fontSize', '40px'))).toMatchObject({
      nearest: { path: 'typography.hero.fontSize' },
      approximate: true,
    });
  });

  it('does not mark px and rem findings approximate', () => {
    expect(match(occ('spacing', '1rem'))?.approximate).toBe(false);
    expect(match(occ('color', '#000'))?.approximate).toBe(false);
  });
});

describe('font families', () => {
  it('a family from DESIGN.md is a raw-token-value warning, ignoring case and quotes', () => {
    expect(match(occ('fontFamily', '"atkinson hyperlegible mono"'))).toMatchObject({
      rule: 'raw-token-value',
      nearest: { path: 'typography.code.fontFamily', distance: 0 },
    });
  });

  it('an unknown family is an error that lists the allowed families', () => {
    expect(match(occ('fontFamily', 'Inter'))).toMatchObject({
      rule: 'off-token',
      nearest: null,
      message:
        'Inter is not a DESIGN.md font family. DESIGN.md defines: Atkinson Hyperlegible Next, Atkinson Hyperlegible Mono.',
    });
  });

  it('allows generic family keywords', () => {
    for (const generic of [
      'sans-serif',
      'serif',
      'monospace',
      'system-ui',
      'ui-monospace',
      // Vendor names for the system font, found in G3-11.
      '-apple-system',
      'BlinkMacSystemFont',
    ]) {
      expect(match(occ('fontFamily', generic))).toBeNull();
    }
  });
});

describe('a category with no tokens at all (D2, approved in PR 15)', () => {
  const colorsOnly = tokenSet('colors:\n  primary: "#000"\n');

  it('is not checked: values in it give no finding', () => {
    const m = createMatcher(colorsOnly);
    expect(m(occ('radius', '4px'))).toBeNull();
    expect(m(occ('spacing', '13px'))).toBeNull();
    expect(m(occ('fontSize', '14px'))).toBeNull();
    expect(m(occ('fontFamily', 'Inter'))).toBeNull();
    // Colours are governed, so they are still checked.
    expect(m(occ('color', 'red'))?.rule).toBe('off-token');
  });

  it('is listed by ungovernedCategories, in a fixed order', () => {
    expect(ungovernedCategories(colorsOnly)).toEqual([
      'fontFamily',
      'fontSize',
      'spacing',
      'radius',
    ]);
    expect(ungovernedCategories(tokens)).toEqual([]);
  });

  it('counts tokens that cannot be used for matching as missing', () => {
    // A spacing token that is not a dimension is skipped by the parser.
    expect(
      ungovernedCategories(tokenSet('colors:\n  a: "#000"\nspacing:\n  cols: 12\n')),
    ).toContain('spacing');
  });
});

describe('fix', () => {
  it('is left empty until G4-05 writes fixes in the file’s own style', () => {
    expect(match(occ('spacing', '13px'))?.fix).toBeNull();
  });
});

describe('Tailwind classes (G4-02a)', () => {
  const cls = (category: Category, value: string, resolved: string): Occurrence => ({
    ...occ(category, value, 'class'),
    resolved,
  });

  it('judges the CSS value a class stands for, and names both in the message', () => {
    expect(match(cls('spacing', 'p-4', '1rem'))).toMatchObject({
      value: 'p-4',
      rule: 'raw-token-value',
      message: 'p-4 (1rem) is the value of spacing.md: use the token instead.',
    });
    expect(match(cls('spacing', 'p-[13px]', '13px'))).toMatchObject({
      rule: 'off-token',
      message:
        'p-[13px] (13px) is not a DESIGN.md spacing value. Nearest token: spacing.md (16px), 3px away.',
    });
    expect(match(cls('color', 'bg-indigo-500', 'oklch(58.5% 0.233 277.117)'))?.message).toMatch(
      /^bg-indigo-500 \(oklch\(58\.5% 0\.233 277\.117\)\) is not a DESIGN\.md colour/,
    );
    expect(match(cls('fontFamily', "font-['Inter']", "'Inter'"))?.message).toMatch(
      /^font-\['Inter'\] \('Inter'\) is not a DESIGN\.md font family/,
    );
  });

  it('keeps the resolved value out of the finding, so the JSON report stays schema v1', () => {
    const finding = match(cls('radius', 'rounded-lg', '0.5rem'));
    expect(finding).not.toBeNull();
    expect(finding).not.toHaveProperty('resolved');
  });
});
