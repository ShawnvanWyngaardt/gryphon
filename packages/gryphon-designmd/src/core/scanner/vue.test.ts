import { describe, expect, it, vi } from 'vitest';

import { scanVue } from './vue.js';

const SFC = `<template>
  <div class="card" style="color: #6366f1; padding: 13px">
    <p :style="{ color: '#fff' }">Hi</p>
    <span
      style="
        margin: 7px;
      "
    >x</span>
  </div>
</template>

<script setup lang="ts">
const color = '#123456';
</script>

<style scoped>
.card {
  margin: 13px;
}
</style>

<style lang="scss">
$x: #fff;
.a { color: darken(#336699, 10%); }
</style>
`;

function found(source: string): string[] {
  const result = scanVue(source, 'a.vue');
  if (result.error !== undefined) throw new Error(result.error);
  return result.occurrences.map((o) => `${o.value} @ ${o.line}:${o.column} [${o.category}]`);
}

describe('scanVue (G4-01)', () => {
  it('finds values in style attributes and style blocks, with positions in the .vue file', () => {
    // Positions computed independently from the fixture text.
    expect(found(SFC)).toEqual([
      '#6366f1 @ 2:35 [color]',
      '13px @ 2:53 [spacing]',
      '7px @ 6:17 [spacing]',
      '13px @ 18:11 [spacing]',
      '#336699 @ 24:20 [color]',
    ]);
  });

  it('records the file and property', () => {
    const first = scanVue(SFC, 'src/Card.vue').occurrences[0];
    expect(first).toMatchObject({ file: 'src/Card.vue', property: 'color' });
  });

  it('ignores bound :style, script code and SCSS variable definitions', () => {
    const values = found(SFC);
    expect(values.join(' ')).not.toMatch(/#fff|#123456/);
  });

  it('skips style blocks in languages we cannot parse, and external styles', () => {
    const sfc =
      '<style lang="less">.a { color: red; }</style>\n<style lang="stylus">.a\n  color red</style>\n<style src="./x.css"></style>\n<style>.b { color: blue; }</style>';
    expect(found(sfc)).toEqual(['blue @ 5:20 [color]']);
  });

  it('handles empty style blocks, components without a template, and Windows line endings', () => {
    expect(found('<style></style>')).toEqual([]);
    expect(found('<script setup>\nconst a = 1\n</script>\n')).toEqual([]);
    expect(found('<template>\r\n  <i style="color: red"></i>\r\n</template>\r\n')).toEqual([
      'red @ 2:20 [color]',
    ]);
  });

  it('finds style attributes in nested elements and components', () => {
    expect(found('<template><Card><b style="gap: 3px" /></Card></template>')).toEqual([
      '3px @ 1:32 [spacing]',
    ]);
  });

  it('checks local colour redefinitions in a component, but not :root tokens (D3)', () => {
    const sfc =
      '<style scoped>\n.hero { --hero-orange: #f34213; }\n</style>\n<style>\n:root { --brand: #000; }\n</style>';
    expect(found(sfc)).toEqual(['#f34213 @ 2:24 [color]']);
  });

  it('passes an explicit tokenSource decision to every style block', () => {
    const sfc = '<style>\n:root { --brand: #000; }\n.a { --x: #fff; }\n</style>';
    const values = (tokenSource: boolean): string[] =>
      scanVue(sfc, 'a.vue', { tokenSource }).occurrences.map((o) => o.value);
    expect(values(true)).toEqual([]);
    expect(values(false)).toEqual(['#000', '#fff']);
  });

  it('returns the variables of style blocks that are token sources (G4-05)', () => {
    const sfc =
      '<style>\n:root { --brand: #000; }\n</style>\n<style scoped>\n.a { --x: #fff; }\n</style>';
    expect(scanVue(sfc, 'a.vue').variables).toEqual([
      { name: '--brand', value: '#000', scope: ':root' },
    ]);
    expect(scanVue(sfc, 'a.vue', { tokenSource: true }).variables).toEqual([
      { name: '--brand', value: '#000', scope: ':root' },
      { name: '--x', value: '#fff', scope: '.a' },
    ]);
  });

  it('reads Tailwind classes in static class attributes, with positions in the .vue file (G4-02a)', () => {
    const sfc = [
      '<template>',
      '  <div class="flex p-4',
      '    md:text-[13px]">',
      '  </div>',
      '</template>',
    ].join('\n');
    const found = scanVue(sfc, 'a.vue', { tailwind: true }).occurrences.map(
      (o) => `${o.value} ${o.resolved} @ ${o.line}:${o.column} [${o.category}]`,
    );
    expect(found).toEqual(['p-4 1rem @ 2:20 [spacing]', 'md:text-[13px] 13px @ 3:5 [fontSize]']);
  });

  it('reads class attributes, static and bound, only when the project uses Tailwind', () => {
    const sfc = '<template><i class="p-4" :class="\'p-8\'"></i></template>';
    expect(scanVue(sfc, 'a.vue').occurrences).toEqual([]);
    expect(scanVue(sfc, 'a.vue', { tailwind: true }).occurrences.map((o) => o.value)).toEqual([
      'p-4',
      'p-8',
    ]);
  });

  it('reads string literals in a bound :class (G4-02b)', () => {
    const sfc = [
      '<template>',
      `  <i :class="['p-4', on ? 'bg-black' : \`m-[3px]\`, { 'rounded-lg': x }]"></i>`,
      `  <b v-bind:class="\`p-\${n}\` + 'gap-2'"></b>`,
      '</template>',
    ].join('\n');
    const found = scanVue(sfc, 'a.vue', { tailwind: true }).occurrences.map(
      (o) => `${o.value} @ ${o.line}:${o.column}`,
    );
    expect(found).toEqual([
      'p-4 @ 2:16',
      'bg-black @ 2:28',
      'm-[3px] @ 2:41',
      'rounded-lg @ 2:54',
      'gap-2 @ 3:32',
    ]);
  });

  it('reads @apply in style blocks of a Tailwind project', () => {
    const sfc = '<style>\n.a { @apply p-4; }\n</style>';
    expect(
      scanVue(sfc, 'a.vue', { tailwind: true }).occurrences.map(
        (o) => `${o.value} @ ${o.line}:${o.column}`,
      ),
    ).toEqual(['p-4 @ 2:13']);
    expect(scanVue(sfc, 'a.vue').occurrences).toEqual([]);
  });

  it('reads class attributes without quotes too', () => {
    const sfc = '<template><i class=p-2></i></template>';
    expect(
      scanVue(sfc, 'a.vue', { tailwind: true }).occurrences.map((o) => `${o.value} @ ${o.column}`),
    ).toEqual(['p-2 @ 20']);
  });

  it('reads ignore comments in templates and in style blocks (G4-03)', () => {
    const sfc = [
      '<template>',
      '  <!-- gryphon-ignore-next-line -->',
      '  <i style="color: red"></i>',
      '  <b style="color: blue"></b>',
      '</template>',
      '<style>',
      '/* gryphon-ignore-next-line */',
      '.a { padding: 3px; }',
      '</style>',
    ].join('\n');
    expect(scanVue(sfc, 'a.vue').ignore).toEqual({ file: false, lines: [3, 8] });
  });

  it('ignores the whole file with an HTML comment before the first block', () => {
    expect(
      scanVue('<!-- gryphon-ignore-file -->\n<style>.a { color: red; }</style>', 'a.vue').ignore
        .file,
    ).toBe(true);
  });

  it('turns a gryphon-ignore-file comment in a style block into that block only', () => {
    const sfc =
      '<style>\n/* gryphon-ignore-file */\n.a { color: red; }\n</style>\n<style>\n.b { color: blue; }\n</style>';
    const result = scanVue(sfc, 'a.vue');
    expect(result.ignore.file).toBe(false);
    expect(result.ignore.lines).toContain(3);
    expect(result.ignore.lines).not.toContain(6);
  });

  it('returns an error for a broken template, without throwing (AC2.8)', () => {
    const result = scanVue('<template><div></template>', 'broken.vue');
    expect(result.occurrences).toEqual([]);
    expect(result.error).toMatch(/^could not parse: /);
  });

  it('reports a CSS error with its line in the .vue file, not in the block', () => {
    const result = scanVue(
      '<template><i /></template>\n\n<style>\n.a { color: red;\n</style>\n',
      'broken.vue',
    );
    expect(result.error).toMatch(/^could not parse: .*\(line 4\)$/);
  });
});

describe('scanVue: deep templates (G4-16, finding 4)', () => {
  // A context file is read on every run, so one deep template must not
  // stop every check with a stack overflow.
  it('scans a template nested 10,000 deep', () => {
    const depth = 10_000;
    const sfc = `<template>${'<div>'.repeat(depth)}<i class="p-4" :class="'p-8'"></i><!-- note -->${'</div>'.repeat(depth)}</template>`;
    const result = scanVue(sfc, 'a.vue', { tailwind: true });
    expect(result.occurrences.map((o) => o.value)).toEqual(['p-4', 'p-8']);
  });

  it('scans a template with 200,000 siblings', () => {
    const sfc = `<template><div>${'<b></b>'.repeat(200_000)}<i class="p-4"></i></div></template>`;
    expect(scanVue(sfc, 'a.vue', { tailwind: true }).occurrences.map((o) => o.value)).toEqual([
      'p-4',
    ]);
  });

  it('still finds an ignore comment deep in a template', () => {
    const depth = 10_000;
    const sfc = `<template>${'<div>'.repeat(depth)}<!-- gryphon-ignore-next-line --><i class="p-4"></i>${'</div>'.repeat(depth)}</template>`;
    expect(scanVue(sfc, 'a.vue', { tailwind: true }).ignore.lines).toHaveLength(1);
  });
});

describe('scanVue: no warnings from Vue (found building the playground)', () => {
  it('does not make the Node build of Vue print a warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      scanVue('<template><p title="a &amp; b">x</p></template>', 'a.vue');
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });
});
