import { describe, expect, it } from 'vitest';

import * as core from './index.js';
import { SPEC_VERSION } from './index.js';

describe('core entry point', () => {
  it('targets the alpha DESIGN.md spec', () => {
    expect(SPEC_VERSION).toBe('alpha');
  });

  // From v1.0.0 every export is public API under semver. Adding one is a
  // decision for Shawn, not a side effect of a refactor (G4-19).
  it('exports only the public API', () => {
    expect(Object.keys(core).sort()).toEqual([
      'REPORT_SCHEMA_VERSION',
      'SPEC_VERSION',
      'check',
      'parseDesignMd',
    ]);
  });
});
