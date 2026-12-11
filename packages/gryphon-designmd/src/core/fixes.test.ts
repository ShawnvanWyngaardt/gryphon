import { describe, expect, it } from 'vitest';

import { createFixer, googleVariableName, type CssVariable, type FixerOptions } from './fixes.js';
import { mergeThemes, readTheme } from './scanner/tailwind-project.js';
import type { Category, Finding, RuleId } from './types.js';

/** A finding with only the fields the fixer reads. */
function finding(
  category: Category,
  rule: RuleId,
  path: string | null,
  tokenValue = '',
  distance = 0,
): Finding {
  return {
    file: 'a.css',
    line: 1,
    column: 1,
    property: 'x',
    value: tokenValue,
    category,
    rule,
    severity: rule === 'off-token' ? 'error' : 'warning',
    nearest: path === null ? null : { path, value: tokenValue, distance },
    fix: null,
    message: '',
    approximate: false,
  };
}

const vars = (entries: Record<string, string>, scope = ':root'): CssVariable[] =>
  Object.entries(entries).map(([name, value]) => ({ name, value, scope }));

/** The fix text only, for tests that are not about scope. */
const fixText = (variables: CssVariable[], options?: FixerOptions) => {
  // One fixer for all calls, as in the CLI, so its cache is exercised.
  const fixer = createFixer(variables, options);
  return (f: Finding): string | null => fixer(f)?.text ?? null;
};

describe('createFixer: the project own variable first (AC3.3, decided in PR 34)', () => {
  const fix = fixText(
    vars({
      '--space-2': '8px',
      '--radius': '8px',
      '--r': '8px',
      '--navy': '#084887',
      '--surface': '#fff',
      '--on-navy': '#FFFFFF',
      '--font-mono': "'Roboto Mono', monospace",
      '--link': 'var(--navy)',
    }),
  );

  it('suggests the variable with the same colour, whatever its name', () => {
    expect(fix(finding('color', 'raw-token-value', 'colors.navy', '#084887'))).toBe('var(--navy)');
    expect(fix(finding('color', 'raw-token-value', 'colors.primary', 'rgb(8 72 135)'))).toBe(
      'var(--navy)',
    );
  });

  it('prefers the variable named after the token when several have the value', () => {
    expect(fix(finding('color', 'raw-token-value', 'colors.on-navy', '#FFFFFF'))).toBe(
      'var(--on-navy)',
    );
    expect(fix(finding('color', 'raw-token-value', 'colors.surface', '#FFFFFF'))).toBe(
      'var(--surface)',
    );
  });

  it('needs the token name in the variable name for sizes, so a radius is never offered for spacing', () => {
    expect(fix(finding('spacing', 'raw-token-value', 'spacing.space-2', '8px'))).toBe(
      'var(--space-2)',
    );
    expect(fix(finding('radius', 'raw-token-value', 'rounded.r', '8px'))).toBe('var(--r)');
    expect(fix(finding('fontSize', 'raw-token-value', 'typography.body.fontSize', '8px'))).toBe(
      null,
    );
  });

  it('matches a font family by its first family', () => {
    expect(
      fix(finding('fontFamily', 'raw-token-value', 'typography.label.fontFamily', 'Roboto Mono')),
    ).toBe('var(--font-mono)');
  });

  it('returns null when no variable has the value', () => {
    expect(fix(finding('color', 'raw-token-value', 'colors.danger', '#C62828'))).toBe(null);
  });

  it('ignores variables whose value is another variable', () => {
    const only = fixText(vars({ '--link': 'var(--navy)' }));
    expect(only(finding('color', 'raw-token-value', 'colors.navy', '#084887'))).toBe(null);
  });

  it('uses rootPx to compare rem and px', () => {
    const remFix = fixText(vars({ '--space-2': '0.5rem' }), { rootPx: 16 });
    expect(remFix(finding('spacing', 'raw-token-value', 'spacing.space-2', '8px'))).toBe(
      'var(--space-2)',
    );
  });
});

describe('createFixer: a size variable must fit the category (bug found in PR 67)', () => {
  // This repo's playground: both are 16px, and both names end in "md".
  // Defined in this order, so the font-size variable came first.
  const both = vars({ '--text-body-md': '16px', '--space-md': '16px' });

  it('fixes 16px spacing with the spacing variable, not a font-size one', () => {
    expect(fixText(both)(finding('spacing', 'raw-token-value', 'spacing.md', '16px'))).toBe(
      'var(--space-md)',
    );
  });

  it('fixes a 16px font size with the font-size variable, not a spacing one', () => {
    const fix = fixText(vars({ '--space-md': '16px', '--font-size-md': '16px' }));
    expect(fix(finding('fontSize', 'raw-token-value', 'typography.md.fontSize', '16px'))).toBe(
      'var(--font-size-md)',
    );
  });

  it('gives no fix rather than a variable named for another category', () => {
    const fix = fixText(vars({ '--text-body-md': '16px', '--radius-md': '16px' }));
    expect(fix(finding('spacing', 'raw-token-value', 'spacing.md', '16px'))).toBeNull();
    expect(
      fixText(vars({ '--space-md': '16px' }))(
        finding('fontSize', 'raw-token-value', 'typography.md.fontSize', '16px'),
      ),
    ).toBeNull();
  });

  it('still accepts a variable whose name says no category', () => {
    expect(
      fixText(vars({ '--md': '16px' }))(
        finding('spacing', 'raw-token-value', 'spacing.md', '16px'),
      ),
    ).toBe('var(--md)');
  });
});

describe('createFixer: off-token findings', () => {
  const fix = fixText(vars({ '--navy': '#084887', '--space-2': '8px' }));

  it('suggests a colour that looks the same as a token', () => {
    expect(fix(finding('color', 'off-token', 'colors.navy', '#084887', 0.004))).toBe('var(--navy)');
  });

  it('does not suggest a colour that only looks close, or one with another opacity', () => {
    expect(fix(finding('color', 'off-token', 'colors.navy', '#084887', 0.05))).toBe(null);
    expect(fix(finding('color', 'off-token', 'colors.navy', '#084887', 0))).toBe(null);
  });

  it('never suggests a different size: that would change the layout', () => {
    expect(fix(finding('spacing', 'off-token', 'spacing.space-2', '8px', 2))).toBe(null);
  });

  it('returns null without a nearest token', () => {
    expect(fix(finding('fontFamily', 'off-token', null))).toBe(null);
  });
});

describe('createFixer: Google naming (config fixNaming "google")', () => {
  const fix = fixText([], { naming: 'google' });

  it('names variables like @google/design.md export --format css-tailwind', () => {
    expect(fix(finding('color', 'raw-token-value', 'colors.navy', '#084887'))).toBe(
      'var(--color-navy)',
    );
    expect(fix(finding('spacing', 'raw-token-value', 'spacing.space-2', '8px'))).toBe(
      'var(--spacing-space-2)',
    );
    expect(fix(finding('radius', 'raw-token-value', 'rounded.r-lg', '16px'))).toBe(
      'var(--radius-r-lg)',
    );
    expect(
      fix(finding('fontSize', 'raw-token-value', 'typography.label-md.fontSize', '12px')),
    ).toBe('var(--text-label-md)');
    expect(
      fix(finding('fontFamily', 'raw-token-value', 'typography.body.fontFamily', 'Inter')),
    ).toBe('var(--font-body)');
  });

  it('gives no name for paths the export does not cover', () => {
    expect(googleVariableName('typography.body.lineHeight')).toBe(null);
    expect(googleVariableName('components.button.backgroundColor')).toBe(null);
  });
});

describe('createFixer: opacity and scope (G4-05, scheduler run)', () => {
  it('does not suggest a variable for a colour with another opacity', () => {
    const fix = fixText(vars({ '--bg': '#F7F8FA' }));
    expect(fix(finding('color', 'off-token', 'colors.bg', '#F7F8FA', 0.004))).toBe('var(--bg)');
    const translucent = {
      ...finding('color', 'off-token', 'colors.bg', '#F7F8FA', 0.004),
      value: 'rgba(247, 245, 251, 0.75)',
    };
    expect(fix(translucent)).toBe(null);
  });

  it('prefers a :root variable to one defined under another selector', () => {
    const fix = createFixer([
      ...vars({ '--surface': '#fff' }, '.coord'),
      ...vars({ '--white': '#fff' }),
    ]);
    expect(fix(finding('color', 'raw-token-value', 'colors.surface', '#FFFFFF'))).toEqual({
      text: 'var(--white)',
      scope: null,
    });
  });

  it('says where a scoped variable works when it is the only one', () => {
    const fix = createFixer(vars({ '--bg': '#F7F8FA' }, '.coord'));
    expect(fix(finding('color', 'raw-token-value', 'colors.bg', '#F7F8FA'))).toEqual({
      text: 'var(--bg)',
      scope: '.coord',
    });
  });

  it('counts html as global too', () => {
    const fix = createFixer(vars({ '--bg': '#F7F8FA' }, 'html'));
    expect(fix(finding('color', 'raw-token-value', 'colors.bg', '#F7F8FA'))?.scope).toBe(null);
  });
});

describe('createFixer: Tailwind classes (G4-02a)', () => {
  it('suggests no CSS variable for a class: the fix there is a class name, in G4-02b', () => {
    const fix = fixText(vars({ '--space-2': '8px' }));
    const cls = {
      ...finding('spacing', 'raw-token-value', 'spacing.space-2', '8px'),
      property: 'class',
    };
    expect(fix(cls)).toBe(null);
  });

  it('gives a class no fix even after the same token was cached for CSS', () => {
    const fix = fixText(vars({ '--space-2': '8px' }));
    const css = finding('spacing', 'raw-token-value', 'spacing.space-2', '8px');
    expect(fix(css)).toBe('var(--space-2)');
    expect(fix({ ...css, property: 'class' })).toBe(null);
  });
});

describe('createFixer: one lookup per token (benchmark, PR 40)', () => {
  it('keys the lookup on category, path and value, not the path alone', () => {
    const fix = fixText(vars({ '--a': '#111111', '--b': '#222222' }));
    expect(fix(finding('color', 'raw-token-value', 'colors.x', '#111111'))).toBe('var(--a)');
    expect(fix(finding('color', 'raw-token-value', 'colors.x', '#222222'))).toBe('var(--b)');
    expect(fix(finding('spacing', 'raw-token-value', 'colors.x', '#111111'))).toBe(null);
    expect(fix(finding('color', 'raw-token-value', 'colors.x', '#111111'))).toBe('var(--a)');
  });

  it('still applies the off-token rules on every finding', () => {
    const fix = fixText(vars({ '--navy': '#084887' }));
    expect(fix(finding('color', 'off-token', 'colors.navy', '#084887', 0.004))).toBe('var(--navy)');
    expect(fix(finding('color', 'off-token', 'colors.navy', '#084887', 0.05))).toBe(null);
  });
});

describe('createFixer: Tailwind class fixes from the project theme (G4-02b, AC3.3)', () => {
  const theme = mergeThemes([
    readTheme(
      '@theme inline { --color-primary: var(--primary); --spacing-gutter: 24px; --radius-card: 12px; --text-body: 15px; }\n:root { --primary: #1B1A17; }',
      'css',
    ),
  ]);
  const fix = fixText(vars({ '--primary': '#1B1A17' }), { theme });
  const cls = (
    category: Category,
    value: string,
    rule: RuleId,
    path: string,
    tokenValue: string,
    distance = 0,
  ) => ({
    ...finding(category, rule, path, tokenValue, distance),
    property: 'class',
    value,
  });

  it('swaps the value for the theme name with the same value, keeping variants and modifiers', () => {
    expect(
      fix(cls('color', 'md:hover:bg-[#1B1A17]', 'raw-token-value', 'colors.primary', '#1B1A17')),
    ).toBe('md:hover:bg-primary');
    expect(fix(cls('spacing', '-mt-6', 'raw-token-value', 'spacing.lg', '24px'))).toBe(
      '-mt-gutter',
    );
    expect(fix(cls('radius', 'rounded-tl-[12px]', 'raw-token-value', 'rounded.md', '12px'))).toBe(
      'rounded-tl-card',
    );
    expect(
      fix(cls('fontSize', 'text-[15px]/6!', 'raw-token-value', 'typography.body.fontSize', '15px')),
    ).toBe('text-body/6!');
  });

  it('suggests a colour class that looks the same, as for CSS', () => {
    expect(fix(cls('color', 'bg-[#1C1A17]', 'off-token', 'colors.primary', '#1B1A17', 0.003))).toBe(
      'bg-primary',
    );
  });

  it('gives no fix when no theme name has the value, or for an off-token size', () => {
    expect(fix(cls('spacing', 'p-2', 'raw-token-value', 'spacing.sm', '8px'))).toBe(null);
    expect(fix(cls('spacing', 'p-[25px]', 'off-token', 'spacing.lg', '24px', 1))).toBe(null);
  });

  it('never suggests a CSS variable for a class', () => {
    const noTheme = fixText(vars({ '--space-sm': '8px' }));
    expect(noTheme(cls('spacing', 'p-2', 'raw-token-value', 'spacing.sm', '8px'))).toBe(null);
  });
});

describe('createFixer: no class fix in dark mode (found dogfooding shadcn-vue)', () => {
  it('gives a dark: class no fix, because theme names are resolved for light mode', () => {
    const theme = mergeThemes([
      readTheme(
        '@theme inline { --color-sidebar: var(--sidebar); }\n:root { --sidebar: #171717; }',
        'css',
      ),
    ]);
    const fix = fixText([], { theme });
    const base = finding('color', 'raw-token-value', 'colors.dark-sidebar', '#171717');
    expect(fix({ ...base, property: 'class', value: 'bg-neutral-900' })).toBe('bg-sidebar');
    expect(fix({ ...base, property: 'class', value: 'dark:bg-neutral-900' })).toBe(null);
    expect(fix({ ...base, property: 'class', value: 'md:dark:hover:bg-neutral-900' })).toBe(null);
  });
});

describe('createFixer: a fix needs a nearly identical colour (dogfooding shadcn-vue, ADR 0005)', () => {
  it('does not swap a light tint for a grey, even when the message says it looks the same', () => {
    const fix = fixText(vars({ '--secondary': 'oklch(0.97 0 0)' }));
    // bg-blue-50 against shadcn's secondary: 0.014 apart, below SAME_COLOR.
    expect(fix(finding('color', 'off-token', 'colors.secondary', 'oklch(0.97 0 0)', 0.014))).toBe(
      null,
    );
    expect(fix(finding('color', 'off-token', 'colors.secondary', 'oklch(0.97 0 0)', 0.0049))).toBe(
      'var(--secondary)',
    );
  });
});
