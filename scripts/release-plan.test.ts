import { describe, expect, it } from 'vitest';

import { newEnoughNpm, releasePlan } from './release-plan.mjs';

const pkg = { version: '1.2.3' };

describe('releasePlan: what a version tag releases (G4-19)', () => {
  it('releases a plain version as latest and moves the major tag', () => {
    expect(releasePlan('v1.2.3', pkg)).toEqual({
      ok: true,
      version: '1.2.3',
      npmTag: 'latest',
      majorTag: 'v1',
    });
  });

  it('releases a pre-release as next and leaves the major tag alone', () => {
    expect(releasePlan('v2.0.0-rc.1', { version: '2.0.0-rc.1' })).toEqual({
      ok: true,
      version: '2.0.0-rc.1',
      npmTag: 'next',
      majorTag: '',
    });
  });

  it.each([
    ['v1.2', 'not a release tag'],
    ['1.2.3', 'not a release tag'],
    ['v1.2.3; rm -rf /', 'not a release tag'],
    ['v01.2.3', 'not a release tag'],
  ])('refuses the tag %s', (tag, message) => {
    expect(releasePlan(tag, pkg)).toMatchObject({
      ok: false,
      error: expect.stringContaining(message),
    });
  });

  it('refuses a tag that does not match package.json', () => {
    expect(releasePlan('v1.2.4', pkg)).toEqual({
      ok: false,
      error:
        'Tag v1.2.4 does not match the package version 1.2.3. Bump the version in a release PR first.',
    });
  });

  it('refuses a private package, so nothing goes out before Gate 5', () => {
    expect(releasePlan('v1.2.3', { ...pkg, private: true })).toMatchObject({
      ok: false,
      error: expect.stringContaining('private'),
    });
  });
});

describe('newEnoughNpm: Trusted Publishing needs npm 11.5.1 or newer', () => {
  it.each([
    ['11.5.1', true],
    ['11.19.1', true],
    ['12.0.0', true],
    ['11.5.0', false],
    ['10.9.9', false],
    ['11.4.99', false],
  ])('%s: %s', (version, expected) => {
    expect(newEnoughNpm(version)).toBe(expected);
  });
});
