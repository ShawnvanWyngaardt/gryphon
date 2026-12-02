import { describe, expect, it } from 'vitest';

import { mergeThemes, readTheme } from './tailwind-project.js';
import { resolveClass, tailwindOccurrences, usesTailwind } from './tailwind.js';

/** `category resolved`, or null, which is easy to read in a failing test. */
const r = (cls: string): string | null => {
  const found = resolveClass(cls);
  return found === null ? null : `${found.category} ${found.resolved}`;
};

describe('resolveClass: spacing (AC2.5)', () => {
  it.each([
    ['p-4', 'spacing 1rem'],
    ['px-0.5', 'spacing 0.125rem'],
    ['p-px', 'spacing 1px'],
    ['-mt-2', 'spacing -0.5rem'],
    ['gap-x-3', 'spacing 0.75rem'],
    ['space-y-6', 'spacing 1.5rem'],
    ['inset-x-1', 'spacing 0.25rem'],
    ['top-8', 'spacing 2rem'],
    ['p-[13px]', 'spacing 13px'],
    ['m-[1.5rem]', 'spacing 1.5rem'],
  ])('%s is %s', (cls, expected) => {
    expect(r(cls)).toBe(expected);
  });

  it.each(['p-0', 'p-auto', 'm-auto', 'p-[var(--gap)]', 'p-[calc(1rem+2px)]', 'p-4x', 'px'])(
    'does not judge %s',
    (cls) => {
      expect(r(cls)).toBe(null);
    },
  );
});

describe('resolveClass: radius', () => {
  it.each([
    ['rounded', 'radius 0.25rem'],
    ['rounded-lg', 'radius 0.5rem'],
    ['rounded-sm', 'radius 0.25rem'],
    ['rounded-tl-xl', 'radius 0.75rem'],
    ['rounded-l-lg', 'radius 0.5rem'],
    ['rounded-s', 'radius 0.25rem'],
    ['rounded-e-2xl', 'radius 1rem'],
    ['rounded-[10px]', 'radius 10px'],
  ])('%s is %s', (cls, expected) => {
    expect(r(cls)).toBe(expected);
  });

  it('does not judge rounded-none and rounded-full: they mean square and pill, not a size', () => {
    expect(r('rounded-none')).toBe(null);
    expect(r('rounded-full')).toBe(null);
    expect(r('rounded-t-full')).toBe(null);
  });
});

describe('resolveClass: font sizes and families', () => {
  it.each([
    ['text-sm', 'fontSize 0.875rem'],
    ['text-sm/6', 'fontSize 0.875rem'],
    ['text-9xl', 'fontSize 8rem'],
    ['text-[13px]', 'fontSize 13px'],
    ['text-[length:13px]', 'fontSize 13px'],
    ["font-['Open_Sans',sans-serif]", "fontFamily 'Open Sans'"],
    ['font-[Inter]', 'fontFamily Inter'],
  ])('%s is %s', (cls, expected) => {
    expect(r(cls)).toBe(expected);
  });

  it('allows the default font families: each starts with a system or generic family (AC2.3)', () => {
    expect(r('font-sans')).toBe(null);
    expect(r('font-serif')).toBe(null);
    expect(r('font-mono')).toBe(null);
  });

  it.each(['text-left', 'text-wrap', 'font-bold', 'font-[600]', 'text-[var(--size)]'])(
    'does not judge %s',
    (cls) => {
      expect(r(cls)).toBe(null);
    },
  );
});

describe('resolveClass: colours', () => {
  it.each([
    ['text-red-500', 'color oklch(63.7% 0.237 25.331)'],
    ['bg-white', 'color #fff'],
    ['bg-[#6366f1]', 'color #6366f1'],
    ['text-[#123456]', 'color #123456'],
    ['text-[color:rgb(1_2_3)]', 'color rgb(1 2 3)'],
    ['border-red-500', 'color oklch(63.7% 0.237 25.331)'],
    ['border-t-black', 'color #000'],
    ['ring-sky-500', 'color oklch(68.5% 0.169 237.323)'],
    ['from-indigo-500', 'color oklch(58.5% 0.233 277.117)'],
    ['bg-black/50', 'color color-mix(in oklab, #000 50%, transparent)'],
    ['bg-[#6366f1]/[0.37]', 'color color-mix(in oklab, #6366f1 37%, transparent)'],
  ])('%s is %s', (cls, expected) => {
    expect(r(cls)).toBe(expected);
  });

  it.each([
    'bg-transparent',
    'text-current',
    'bg-inherit',
    'border-2',
    'border',
    'bg-[url(a.png)]',
    'bg-[var(--brand)]',
    'bg-red-555',
    'bg-cover',
  ])('does not judge %s', (cls) => {
    expect(r(cls)).toBe(null);
  });
});

describe('resolveClass: variants and modifiers (AC2.5)', () => {
  it.each([
    ['md:hover:p-4', 'spacing 1rem'],
    ['[&:hover]:p-4', 'spacing 1rem'],
    ['group-hover/item:bg-black', 'color #000'],
    ['!p-4', 'spacing 1rem'],
    ['p-4!', 'spacing 1rem'],
    ['md:-mt-2', 'spacing -0.5rem'],
    ['dark:text-white', 'color #fff'],
  ])('%s is %s', (cls, expected) => {
    expect(r(cls)).toBe(expected);
  });

  it('ignores classes that are not Tailwind utilities', () => {
    expect(r('card')).toBe(null);
    expect(r('flex')).toBe(null);
    expect(r('hover:')).toBe(null);
  });
});

describe('tailwindOccurrences', () => {
  const at = (index: number) => ({ line: 1, column: index + 1 });

  it('reports each class with its position, the class as written and its CSS value', () => {
    expect(tailwindOccurrences('flex  md:p-4 text-[13px]', 'a.vue', at)).toEqual([
      {
        file: 'a.vue',
        line: 1,
        column: 7,
        property: 'class',
        value: 'md:p-4',
        resolved: '1rem',
        category: 'spacing',
      },
      {
        file: 'a.vue',
        line: 1,
        column: 14,
        property: 'class',
        value: 'text-[13px]',
        resolved: '13px',
        category: 'fontSize',
      },
    ]);
  });

  it('splits on whitespace like Tailwind, so a class broken by a space is not judged', () => {
    expect(tailwindOccurrences("font-['Open Sans'] p-2", 'a.vue', at).map((o) => o.value)).toEqual([
      'p-2',
    ]);
  });
});

describe('usesTailwind', () => {
  it('finds a Tailwind v4 import or a v3 directive', () => {
    expect(usesTailwind('@import "tailwindcss";')).toBe(true);
    expect(usesTailwind("@import 'tailwindcss' layer(base);")).toBe(true);
    expect(usesTailwind('@tailwind base;\n@tailwind utilities;')).toBe(true);
  });

  it('is false for other CSS', () => {
    expect(usesTailwind('@import "./tailwind-like.css";\n.a { color: red; }')).toBe(false);
  });
});

describe('resolveClass with the project theme (G4-02b, AC2.5)', () => {
  const theme = mergeThemes([
    readTheme(
      `@theme inline {
  --color-primary: var(--primary);
  --color-indigo-500: #4f46e5;
  --radius-lg: var(--radius);
  --spacing-gutter: 24px;
  --text-body: 15px;
  --font-heading: Inter;
}
:root { --primary: #1B1A17; --radius: 0.5rem; }`,
      'css',
    ),
  ]);
  const t = (cls: string): string | null => {
    const found = resolveClass(cls, theme);
    return found === null ? null : `${found.category} ${found.resolved}`;
  };

  it('never judges a class built from a theme name: that is the token in use', () => {
    expect(t('bg-primary')).toBe(null);
    expect(t('text-primary')).toBe(null);
    expect(t('md:hover:bg-primary/50')).toBe(null);
    expect(t('rounded-lg')).toBe(null);
    expect(t('rounded-tl-lg')).toBe(null);
    expect(t('p-gutter')).toBe(null);
    expect(t('text-body')).toBe(null);
    expect(t('font-heading')).toBe(null);
  });

  it('treats a theme name that shadows a default as the project token', () => {
    expect(t('bg-indigo-500')).toBe(null);
  });

  it('still judges default classes the theme does not name, and arbitrary values', () => {
    expect(t('bg-emerald-500')).toBe('color oklch(69.6% 0.17 162.48)');
    expect(t('rounded-xl')).toBe('radius 0.75rem');
    expect(t('p-[13px]')).toBe('spacing 13px');
  });

  it('does not judge default classes of a namespace the theme cleared', () => {
    const cleared = mergeThemes([
      readTheme('@theme { --color-*: initial; --radius-*: initial; }', 'css'),
    ]);
    expect(resolveClass('bg-emerald-500', cleared)).toBe(null);
    expect(resolveClass('rounded-xl', cleared)).toBe(null);
    expect(resolveClass('bg-[#123456]', cleared)?.resolved).toBe('#123456');
  });

  it('uses the theme spacing step', () => {
    const px = mergeThemes([readTheme('@theme { --spacing: 4px; }', 'css')]);
    expect(resolveClass('p-3', px)?.resolved).toBe('12px');
    expect(resolveClass('-mt-1.5', px)?.resolved).toBe('-6px');
    const odd = mergeThemes([readTheme('@theme { --spacing: var(--unit); }', 'css')]);
    expect(resolveClass('p-3', odd)).toBe(null);
  });

  it('splits a class around its value, so a fix can swap the value and keep the rest', () => {
    expect(resolveClass('md:!-mt-2', theme)).toMatchObject({ prefix: 'md:!-mt-', suffix: '' });
    expect(resolveClass('hover:bg-[#1B1A17]/50!', theme)).toMatchObject({
      prefix: 'hover:bg-',
      suffix: '/50!',
    });
    expect(resolveClass('rounded', theme)).toMatchObject({ prefix: 'rounded-', suffix: '' });
    expect(resolveClass('text-sm/6', theme)).toMatchObject({ prefix: 'text-', suffix: '/6' });
  });
});
