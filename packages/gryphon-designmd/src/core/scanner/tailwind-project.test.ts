import { describe, expect, it } from 'vitest';

import { mergeThemes, readTheme } from './tailwind-project.js';

describe('readTheme (G4-02b, AC2.5)', () => {
  it('reads @theme names per namespace, as shadcn-vue writes them', () => {
    const css = `@import "tailwindcss";
@theme inline {
  --color-primary: var(--primary);
  --color-brand-500: #6366f1;
  --radius-lg: var(--radius);
  --radius-xl: calc(var(--radius) * 1.4);
  --spacing-gutter: 24px;
  --text-body: 15px;
  --text-body--line-height: 1.5;
  --font-heading: 'Inter', sans-serif;
  --font-weight-bold: 700;
  --breakpoint-3xl: 1600px;
}
:root {
  --radius: 0.625rem;
  --primary: oklch(0.596 0.145 163.225);
}`;
    const { theme, variables } = readTheme(css, 'css');
    expect(theme.names).toEqual({
      color: { primary: 'var(--primary)', 'brand-500': '#6366f1' },
      radius: { lg: 'var(--radius)', xl: 'calc(var(--radius) * 1.4)' },
      spacing: { gutter: '24px' },
      text: { body: '15px' },
      font: { heading: "'Inter', sans-serif" },
    });
    expect(variables).toMatchObject({
      '--radius': '0.625rem',
      '--primary': 'oklch(0.596 0.145 163.225)',
    });
  });

  it('reads @theme reference names too: Tailwind still makes their classes', () => {
    // `reference` writes no variables (so no var() fixes, see css.ts), but
    // `bg-brand` still works, so a class fix from it is right (Tailwind v4.3.5).
    const { theme } = readTheme('@theme reference { --color-brand: #6366f1; }', 'css');
    expect(theme.names.color).toEqual({ brand: '#6366f1' });
  });

  it('reads every @theme form, and only @theme blocks', () => {
    const css =
      '@theme { --color-a: #000; }\n@theme static { --color-b: #111; }\n.x { --color-c: #222; }';
    expect(Object.keys(readTheme(css, 'css').theme.names.color)).toEqual(['a', 'b']);
  });

  it('records a namespace reset and a new spacing step', () => {
    const css = '@theme { --color-*: initial; --spacing: 4px; --color-ink: #111; }';
    const { theme } = readTheme(css, 'css');
    expect(theme.reset).toEqual(['color']);
    expect(theme.spacingStep).toBe('4px');
    expect(theme.names.color).toEqual({ ink: '#111' });
  });

  it('treats --*: initial as a reset of every namespace', () => {
    expect(readTheme('@theme { --*: initial; }', 'css').theme.reset).toEqual([
      'color',
      'spacing',
      'radius',
      'text',
      'font',
    ]);
  });

  it('reads SCSS, and returns an empty theme for a file it cannot parse', () => {
    expect(readTheme('$x: 1px;\n@theme { --color-a: #000; }', 'scss').theme.names.color).toEqual({
      a: '#000',
    });
    expect(readTheme('@theme { --color-a: #000;', 'css').theme.names.color).toEqual({});
  });
});

describe('mergeThemes', () => {
  it('merges files, later names winning, and resolves one level of var()', () => {
    const a = readTheme(
      '@theme inline { --color-primary: var(--primary); --radius-lg: var(--radius); }',
      'css',
    );
    const b = readTheme(
      ':root { --primary: #1B1A17; --radius: 0.5rem; }\n@theme { --color-ink: #111; }',
      'css',
    );
    const theme = mergeThemes([a, b]);
    expect(theme.names.color).toEqual({ primary: 'var(--primary)', ink: '#111' });
    expect(theme.resolved.color).toEqual({ primary: '#1B1A17', ink: '#111' });
    expect(theme.resolved.radius).toEqual({ lg: '0.5rem' });
  });

  it('leaves out values it cannot resolve: calc, unknown or chained var()', () => {
    const theme = mergeThemes([
      readTheme(
        ':root { --a: var(--b); --b: #000; }\n@theme { --radius-xl: calc(1rem * 2); --color-x: var(--nope); --color-y: var(--a); }',
        'css',
      ),
    ]);
    expect(theme.resolved.radius).toEqual({});
    expect(theme.resolved.color).toEqual({});
    expect(Object.keys(theme.names.color)).toEqual(['x', 'y']);
  });

  it('combines resets and keeps the last spacing step', () => {
    const theme = mergeThemes([
      readTheme('@theme { --color-*: initial; --spacing: 4px; }', 'css'),
      readTheme('@theme { --spacing: 0.3rem; }', 'css'),
    ]);
    expect(theme.reset).toEqual(['color']);
    expect(theme.spacingStep).toBe('0.3rem');
  });
});

describe('mergeThemes: only page-wide values (found dogfooding shadcn-vue)', () => {
  it('resolves var() from :root and html only, not from .dark or a media query', () => {
    const theme = mergeThemes([
      readTheme(
        `@theme inline { --color-sidebar: var(--sidebar); --color-card: var(--card); --color-ink: var(--ink); }
:root { --sidebar: #fafafa; }
.dark { --sidebar: #171717; }
@media (prefers-color-scheme: dark) { :root { --card: #000; } }
html { --ink: #111; }`,
        'css',
      ),
    ]);
    expect(theme.resolved.color).toEqual({ sidebar: '#fafafa', ink: '#111' });
  });
});
