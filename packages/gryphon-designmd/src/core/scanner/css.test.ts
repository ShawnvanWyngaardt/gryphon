import { describe, expect, it } from 'vitest';

import type { Occurrence } from '../types.js';
import { scanCss } from './css.js';

/** `value @ line:column [category]`, which is easy to read in a failing test. */
function found(source: string, syntax: 'css' | 'scss' = 'css'): string[] {
  const result = scanCss(source, 'a.css', { syntax });
  if (result.error !== undefined) throw new Error(result.error);
  return result.occurrences.map((o) => `${o.value} @ ${o.line}:${o.column} [${o.category}]`);
}

describe('scanCss: colours', () => {
  it('finds hex, named and functional colours with their exact position', () => {
    const css =
      '.a {\n  color: #6366f1;\n  background-color: rgb(1 2 3);\n  border-color: red;\n}\n';
    expect(found(css)).toEqual([
      '#6366f1 @ 2:10 [color]',
      'rgb(1 2 3) @ 3:21 [color]',
      'red @ 4:17 [color]',
    ]);
  });

  it('finds the colour inside shorthands and gradients, and ignores the rest', () => {
    const css =
      '.a { border: 1px solid #ddd; background: url(a.png) linear-gradient(#fff, oklch(60% 0.1 250)); }';
    expect(found(css)).toEqual([
      '#ddd @ 1:24 [color]',
      '#fff @ 1:69 [color]',
      'oklch(60% 0.1 250) @ 1:75 [color]',
    ]);
  });

  it('covers every colour property in SPEC FR2', () => {
    const props = [
      'color',
      'background',
      'background-color',
      'border-color',
      'border-top-color',
      'border',
      'border-left',
      'outline-color',
      'outline',
      'fill',
      'stroke',
      'text-decoration-color',
      'caret-color',
      'accent-color',
    ];
    const css = props.map((p) => `.a { ${p}: #123456; }`).join('\n');
    expect(found(css)).toHaveLength(props.length);
  });

  it('allows currentColor, transparent, var() and CSS-wide keywords (AC2.2)', () => {
    const css =
      '.a { color: currentColor; background: transparent; border-color: var(--line, #fff); fill: inherit; stroke: none; outline-color: revert; }';
    expect(found(css)).toEqual([]);
  });

  it('ignores colours in properties we do not check, such as box-shadow', () => {
    expect(found('.a { box-shadow: 0 1px 2px #000; }')).toEqual([]);
  });
});

describe('scanCss: sizes', () => {
  it('finds each part of a spacing shorthand with its own column', () => {
    expect(found('.a {\n  padding: 8px 13px;\n}')).toEqual([
      '8px @ 2:12 [spacing]',
      '13px @ 2:16 [spacing]',
    ]);
  });

  it('covers margin, padding, gap and inset properties, including logical ones', () => {
    const props = [
      'margin',
      'margin-top',
      'margin-inline',
      'padding-block-end',
      'gap',
      'row-gap',
      'column-gap',
      'inset',
      'inset-inline-start',
      'top',
      'right',
      'bottom',
      'left',
    ];
    const css = props.map((p) => `.a { ${p}: 13px; }`).join('\n');
    expect(found(css)).toHaveLength(props.length);
  });

  it('finds radius and font size values', () => {
    expect(
      found('.a { border-radius: 10px 2px; border-top-left-radius: 3px; font-size: 1.1rem; }'),
    ).toEqual([
      '10px @ 1:21 [radius]',
      '2px @ 1:26 [radius]',
      '3px @ 1:55 [radius]',
      '1.1rem @ 1:71 [fontSize]',
    ]);
  });

  it('allows 0, auto, percentages, viewport units and keywords (AC2.2)', () => {
    expect(
      found(
        '.a { margin: 0 auto; padding: 0px 5% 2vw; font-size: larger; top: 50%; gap: normal; }',
      ),
    ).toEqual([]);
  });

  it('finds hard-coded values inside calc(), but not var()', () => {
    expect(found('.a { padding: calc(var(--space-md) + 3px); margin: var(--m, 7px); }')).toEqual([
      '3px @ 1:38 [spacing]',
    ]);
  });

  it('keeps negative values whole', () => {
    expect(found('.a { margin-top: -12px; }')).toEqual(['-12px @ 1:18 [spacing]']);
  });

  it('ignores sizes in properties we do not check, such as width and border width', () => {
    expect(found('.a { width: 13px; border: 3px solid; line-height: 22px; }')).toEqual([]);
  });
});

describe('scanCss: fonts', () => {
  it('checks only the first family in a stack, quoted or not (D1, approved in PR 15)', () => {
    expect(
      found('.a { font-family: "Inter Display", Atkinson Hyperlegible Next, sans-serif; }'),
    ).toEqual(['"Inter Display" @ 1:19 [fontFamily]']);
    expect(found('.a { font-family: Atkinson Hyperlegible Next, Inter; }')).toEqual([
      'Atkinson Hyperlegible Next @ 1:19 [fontFamily]',
    ]);
  });

  it('does not check fallbacks behind a variable or a system font', () => {
    expect(found('.a { font-family: var(--font-body), Inter, sans-serif; }')).toEqual([]);
    expect(found('.a { font-family: $body-font, Inter; }', 'scss')).toEqual([]);
    expect(found('.a { font-family: system-ui, -apple-system, "Segoe UI", Roboto; }')).toEqual([
      'system-ui @ 1:19 [fontFamily]',
    ]);
  });

  it('reads the size and the first family from the font shorthand, but not the line height', () => {
    expect(found('.a { font: italic 700 15px/1.4 Inter, serif; }')).toEqual([
      '15px @ 1:23 [fontSize]',
      'Inter @ 1:32 [fontFamily]',
    ]);
  });

  it('ignores font shorthands that are system keywords', () => {
    expect(found('.a { font: inherit; } .b { font: caption; }')).toEqual([]);
  });
});

describe('scanCss: definitions are not usages (AC2.4)', () => {
  it('skips custom property definitions', () => {
    expect(found(':root { --brand: #6366f1; --space: 13px; }')).toEqual([]);
  });

  it('skips @font-face, which defines a font instead of using one (found in G3-11)', () => {
    expect(
      found(
        "@font-face { font-family: 'Inter Core'; src: url(a.woff2); font-weight: 400; }\n.a { font-family: Inter; }",
      ),
    ).toEqual(['Inter @ 2:19 [fontFamily]']);
  });

  it('skips SCSS variable definitions, and allows SCSS variables as values', () => {
    expect(found('$brand: #6366f1;\n.a { color: $brand; padding: $space-md; }', 'scss')).toEqual(
      [],
    );
  });
});

describe('scanCss: local redefinitions of colours (D3, approved in PR 15)', () => {
  const scan = (source: string, tokenSource?: boolean): string[] =>
    scanCss(
      source,
      'a.css',
      tokenSource === undefined ? { syntax: 'css' } : { syntax: 'css', tokenSource },
    ).occurrences.map((o) => `${o.property} ${o.value} @ ${o.line}:${o.column} [${o.category}]`);

  it('checks a colour defined in a custom property outside a token file', () => {
    expect(scan('.hero {\n  --hero-orange: #f34213;\n}')).toEqual([
      '--hero-orange #f34213 @ 2:18 [color]',
    ]);
  });

  it('treats a file with :root custom properties as a token file, including its dark mode blocks', () => {
    expect(
      scan(':root { --brand: #6366f1; }\n.dark { --brand: #818cf8; }\n.a { --local: #123456; }'),
    ).toEqual([]);
  });

  it('finds :root inside @media too', () => {
    expect(
      scan('@media (prefers-color-scheme: dark) { :root { --bg: #000; } }\n.a { --x: #fff; }'),
    ).toEqual([]);
  });

  it('treats a file with a Tailwind @theme block as a token file (Shawn, review of PR 70)', () => {
    expect(scan('@theme {\n  --color-brand: #6366f1;\n}\n.a { --local: #123456; }')).toEqual([]);
  });

  it('counts @theme with options, such as inline or static, and in SCSS', () => {
    expect(scan('@theme inline { --color-brand: #6366f1; }\n.a { --x: #123456; }')).toEqual([]);
    expect(scan('@theme static { --color-brand: #6366f1; }\n.a { --x: #123456; }')).toEqual([]);
    expect(
      scanCss('@theme { --color-brand: #6366f1; }\n.a { --x: #123456; }', 'a.scss', {
        syntax: 'scss',
      }).occurrences,
    ).toEqual([]);
  });

  it('does not count an @theme block with no custom properties, or other at-rules', () => {
    expect(scan('@theme {}\n.a { --x: #123456; }')).toEqual(['--x #123456 @ 2:11 [color]']);
    expect(scan('@layer base { .a { --x: #123456; } }')).toEqual(['--x #123456 @ 1:25 [color]']);
  });

  it('follows an explicit decision either way', () => {
    expect(scan('.a { --x: #123456; }', true)).toEqual([]);
    expect(scan(':root { --brand: #6366f1; }', false)).toEqual(['--brand #6366f1 @ 1:18 [color]']);
  });

  it('checks only colours: sizes and fonts in custom properties are ambiguous', () => {
    expect(scan('.a { --gap: 13px; --font: Inter; --radius: 3px; }')).toEqual([]);
  });

  it('allows var() and colour keywords in a definition', () => {
    expect(scan('.a { --x: var(--brand); --y: currentColor; --z: transparent; }')).toEqual([]);
  });

  it('finds colours inside gradients in a definition', () => {
    expect(scan('.a { --cta: linear-gradient(90deg, var(--brand) 10%, #ff7a18 80%); }')).toEqual([
      '--cta #ff7a18 @ 1:54 [color]',
    ]);
  });

  it('still skips SCSS $variable definitions', () => {
    expect(scanCss('$brand: #6366f1;', 'a.scss', { syntax: 'scss' }).occurrences).toEqual([]);
  });
});

describe('scanCss: variables defined in token files (G4-05)', () => {
  const variables = (source: string, tokenSource?: boolean) =>
    scanCss(
      source,
      'a.css',
      tokenSource === undefined ? { syntax: 'css' } : { syntax: 'css', tokenSource },
    ).variables;

  it('returns every custom property a token file defines, with its value as written', () => {
    expect(
      variables(':root {\n  --space-2: 8px;\n  --ink: #111 ;\n  --link: var(--ink);\n}'),
    ).toEqual([
      { name: '--space-2', value: '8px', scope: ':root' },
      { name: '--ink', value: '#111', scope: ':root' },
      { name: '--link', value: 'var(--ink)', scope: ':root' },
    ]);
  });

  it('includes definitions outside :root in a token file, such as a scoped palette', () => {
    expect(variables('.coord { --navy: #084887; }', true)).toEqual([
      { name: '--navy', value: '#084887', scope: '.coord' },
    ]);
  });

  it('records the selector a variable is defined under, because var() only works inside it', () => {
    expect(
      variables(
        '@media (prefers-color-scheme: dark) { :root { --bg: #000; } }\n.coord, .x { --r: 8px; }',
      ),
    ).toEqual([
      { name: '--bg', value: '#000', scope: ':root' },
      { name: '--r', value: '8px', scope: '.coord, .x' },
    ]);
  });

  it('returns @theme variables as page-wide, because Tailwind defines them on :root', () => {
    expect(variables('@theme {\n  --color-brand: #6366f1;\n  --spacing-md: 16px;\n}')).toEqual([
      { name: '--color-brand', value: '#6366f1', scope: ':root' },
      { name: '--spacing-md', value: '16px', scope: ':root' },
    ]);
  });

  it('leaves out @theme reference variables: Tailwind does not write them to the page', () => {
    expect(
      variables(
        '@theme reference {\n  --color-brand: #6366f1;\n}\n@theme inline { --color-ink: #111; }',
      ),
    ).toEqual([{ name: '--color-ink', value: '#111', scope: ':root' }]);
  });

  it('still treats a file with only @theme reference as a token file', () => {
    expect(
      scanCss('@theme reference { --color-brand: #6366f1; }', 'a.css', { syntax: 'css' })
        .occurrences,
    ).toEqual([]);
  });

  it('returns nothing for a file that is not a token file', () => {
    expect(variables('.a { --x: #123456; }')).toEqual([]);
    expect(variables(':root { --brand: #6366f1; }', false)).toEqual([]);
  });

  it('returns nothing for a file it cannot parse', () => {
    expect(variables(':root { --a: 1px;')).toEqual([]);
  });
});

describe('scanCss: Tailwind @apply (G4-02b)', () => {
  const applied = (source: string, tailwind: boolean, syntax: 'css' | 'scss' = 'css') =>
    scanCss(source, 'a.css', { syntax, tailwind }).occurrences.map(
      (o) => `${o.value} ${o.resolved ?? ''} @ ${o.line}:${o.column} [${o.property}]`,
    );

  it('reads the classes in @apply, with their positions', () => {
    expect(applied('.a {\n  @apply p-4  bg-[#123456];\n  color: red;\n}', true)).toEqual([
      'red  @ 3:10 [color]',
      'p-4 1rem @ 2:10 [class]',
      'bg-[#123456] #123456 @ 2:15 [class]',
    ]);
  });

  it('reads @apply in SCSS and in nested rules', () => {
    expect(applied('.a { &:hover { @apply md:p-2; } }', true, 'scss')).toEqual([
      'md:p-2 0.5rem @ 1:23 [class]',
    ]);
  });

  it('ignores @apply when the project does not use Tailwind', () => {
    expect(applied('.a { @apply p-4; }', false)).toEqual([]);
  });

  it('uses the project theme', async () => {
    const { mergeThemes, readTheme } = await import('./tailwind-project.js');
    const theme = mergeThemes([readTheme('@theme { --spacing-gutter: 24px; }', 'css')]);
    const found = scanCss('.a { @apply p-gutter p-3; }', 'a.css', {
      syntax: 'css',
      tailwind: true,
      theme,
    });
    expect(found.occurrences.map((o) => o.value)).toEqual(['p-3']);
  });
});

describe('scanCss: SCSS', () => {
  it('finds values in nested rules and media queries, with correct lines', () => {
    const scss =
      '.card {\n  @media (min-width: 600px) {\n    .title {\n      color: #222;\n    }\n  }\n}\n';
    expect(found(scss, 'scss')).toEqual(['#222 @ 4:14 [color]']);
  });

  it('ignores // comments and interpolation', () => {
    const scss =
      '// color: #fff;\n.a {\n  #{$side}-color: #333;\n  padding: #{$x}px;\n  margin: 4px; // was 6px\n}\n';
    expect(found(scss, 'scss')).toEqual(['4px @ 5:11 [spacing]']);
  });

  it('finds raw values passed to SCSS functions', () => {
    expect(found('.a { color: darken(#336699, 10%); }', 'scss')).toEqual([
      '#336699 @ 1:20 [color]',
    ]);
  });
});

describe('scanCss: comments, values across lines and positions', () => {
  it('ignores values inside comments', () => {
    expect(found('/* color: red; */ .a { color: /* was red */ blue; }')).toEqual([
      'blue @ 1:45 [color]',
    ]);
  });

  it('gets positions right when a value spans lines', () => {
    expect(found('.a {\n  padding:\n    4px\n    13px;\n}')).toEqual([
      '4px @ 3:5 [spacing]',
      '13px @ 4:5 [spacing]',
    ]);
  });

  it('handles Windows line endings', () => {
    expect(found('.a {\r\n  color: red;\r\n}\r\n')).toEqual(['red @ 2:10 [color]']);
  });

  it('applies line and column offsets, for CSS inside a Vue file (G4-01)', () => {
    const result = scanCss('.a { color: red; }', 'a.vue', {
      syntax: 'css',
      lineOffset: 10,
      columnOffset: 2,
    });
    const first: Occurrence | undefined = result.occurrences[0];
    expect(first).toEqual({
      file: 'a.vue',
      line: 11,
      column: 15,
      property: 'color',
      value: 'red',
      category: 'color',
    });
  });

  it('records the property in lower case', () => {
    expect(scanCss('.a { COLOR: red; }', 'a.css', { syntax: 'css' }).occurrences[0]?.property).toBe(
      'color',
    );
  });
});

describe('scanCss: ignore comments (G4-03, AC2.6)', () => {
  const ignore = (source: string, syntax: 'css' | 'scss' = 'css') =>
    scanCss(source, 'a.css', { syntax }).ignore;

  it('marks the line after a gryphon-ignore-next-line comment', () => {
    expect(
      ignore('.a {\n  /* gryphon-ignore-next-line */\n  color: red;\n  padding: 3px;\n}'),
    ).toEqual({
      file: false,
      lines: [3],
    });
  });

  it('uses the line after the end of a comment that spans lines', () => {
    expect(
      ignore('.a {\n  /* gryphon-ignore-next-line:\n     partner logo */\n  color: red;\n}').lines,
    ).toEqual([4]);
  });

  it('accepts SCSS // comments', () => {
    expect(ignore('.a {\n  // gryphon-ignore-next-line\n  color: red;\n}', 'scss').lines).toEqual([
      3,
    ]);
  });

  it('ignores the whole file with gryphon-ignore-file before any rule', () => {
    expect(ignore('/* gryphon-ignore-file: generated */\n.a { color: red; }').file).toBe(true);
  });

  it('does not ignore the file when the comment comes after a rule', () => {
    expect(ignore('.a { color: red; }\n/* gryphon-ignore-file */').file).toBe(false);
  });

  it('still reports the occurrences, so the CLI can count what was suppressed', () => {
    const result = scanCss('/* gryphon-ignore-next-line */\n.a { color: red; }', 'a.css', {
      syntax: 'css',
    });
    expect(result.occurrences).toHaveLength(1);
    expect(result.ignore.lines).toEqual([2]);
  });

  it('applies the line offset, for CSS inside a Vue file', () => {
    const result = scanCss('/* gryphon-ignore-next-line */\n.a { color: red; }', 'a.vue', {
      syntax: 'css',
      lineOffset: 10,
    });
    expect(result.ignore.lines).toEqual([12]);
  });
});

describe('scanCss: broken files (AC2.8)', () => {
  it('returns an error instead of throwing', () => {
    const result = scanCss('.a { color: red;', 'broken.css', { syntax: 'css' });
    expect(result.occurrences).toEqual([]);
    expect(result.error).toMatch(/^could not parse: .*Unclosed block/);
  });

  it('returns an error for broken SCSS too', () => {
    const result = scanCss('.a {\n  color: red;\n', 'broken.scss', { syntax: 'scss' });
    expect(result.occurrences).toEqual([]);
    expect(result.error).toMatch(/^could not parse: .*\(line 1\)$/);
  });
});
