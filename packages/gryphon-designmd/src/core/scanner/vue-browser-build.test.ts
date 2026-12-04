import { describe, expect, it, vi } from 'vitest';

// The Action bundles Vue's browser build of the template parser, which
// has no Babel (ADR 0004). Run the Vue scanner on that build, in Node,
// where `document` does not exist.
vi.mock(
  '@vue/compiler-dom',
  () => import('@vue/compiler-dom/dist/compiler-dom.esm-browser.prod.js'),
);

const { scanVue } = await import('./vue.js');

describe('scanVue on the browser build of the Vue parser (Action bundle)', () => {
  it('parses markup with entities without needing a DOM', () => {
    expect(typeof (globalThis as { document?: unknown }).document).toBe('undefined');
    const sfc = [
      '<template>',
      '  <p title="Tom &amp; Jerry">a &lt; b &copy;</p>',
      '  <i class="[&>svg]:p-4 p-[13px]" style="color: #6366f1"></i>',
      '</template>',
      '<style>',
      '.a { content: "&amp;"; margin: 13px; }',
      '</style>',
    ].join('\n');
    const result = scanVue(sfc, 'a.vue', { tailwind: true });
    expect(result.error).toBeUndefined();
    expect(result.occurrences.map((o) => `${o.value} @ ${o.line}:${o.column}`)).toEqual([
      '[&>svg]:p-4 @ 3:13',
      'p-[13px] @ 3:25',
      '#6366f1 @ 3:49',
      '13px @ 6:32',
    ]);
  });
});
