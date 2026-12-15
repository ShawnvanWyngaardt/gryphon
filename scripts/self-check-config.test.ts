import { describe, expect, it } from 'vitest';

import { disallowedExcludes, ruleOverrides } from './self-check-config.mjs';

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

// Shawn, review of PR 84: a `rules` setting such as `"off-token": "off"`
// would hide every error and the self-check would still pass. This repo's
// config may not change any rule.
describe('ruleOverrides', () => {
  it('allows no rules setting', () => {
    expect(ruleOverrides({ exclude: ['examples/**'] })).toEqual([]);
    expect(ruleOverrides({ rules: {} })).toEqual([]);
  });

  it('rejects a rule turned off', () => {
    expect(ruleOverrides({ rules: { 'off-token': 'off' } })).toEqual(['off-token']);
  });

  it('rejects any rule setting, even a stricter one', () => {
    expect(
      ruleOverrides({ rules: { 'raw-token-value': 'error', 'off-token': 'warning' } }),
    ).toEqual(['raw-token-value', 'off-token']);
  });
});
