import { describe, expect, it } from 'vitest';

import { disallowedExcludes } from './self-check-excludes.mjs';

// Review of PR 69: the self-check took any `exclude` in gryphon.config.json
// as fine, so excluding playground/src/App.vue made it pass. Only the
// worked examples, which drift on purpose, may be left out.
describe('disallowedExcludes', () => {
  it('allows the worked examples', () => {
    expect(disallowedExcludes(['examples/**'])).toEqual([]);
  });

  it('allows no exclude at all', () => {
    expect(disallowedExcludes(undefined)).toEqual([]);
    expect(disallowedExcludes([])).toEqual([]);
  });

  it('rejects a playground file', () => {
    expect(disallowedExcludes(['examples/**', 'playground/src/App.vue'])).toEqual([
      'playground/src/App.vue',
    ]);
  });

  it('rejects wider or look-alike patterns', () => {
    expect(disallowedExcludes(['**', 'examples/../playground/**', 'examples*/**'])).toEqual([
      '**',
      'examples/../playground/**',
      'examples*/**',
    ]);
  });
});
