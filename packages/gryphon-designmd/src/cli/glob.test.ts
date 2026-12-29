import { describe, expect, it } from 'vitest';

import { matchesAny } from './glob.js';

describe('matchesAny: the small glob subset used in gryphon.config.json', () => {
  it.each([
    ['**/*.css', 'a.css', true],
    ['**/*.css', 'src/deep/a.css', true],
    ['**/*.css', 'a.scss', false],
    ['*.vue', 'App.vue', true],
    ['*.vue', 'src/App.vue', false],
    ['src/**', 'src/a/b.css', true],
    ['src/**', 'srcx/a.css', false],
    ['**/legacy/**', 'src/legacy/old.css', true],
    ['**/legacy/**', 'legacy/old.css', true],
    ['a/?.css', 'a/b.css', true],
    ['a/?.css', 'a/bc.css', false],
    ['styles/tokens.css', 'styles/tokens.css', true],
    ['styles/tokens.css', 'styles/tokensXcss', false],
  ] as const)('%s matches %s: %s', (glob, path, expected) => {
    expect(matchesAny([glob], path)).toBe(expected);
  });

  it('accepts Windows separators in globs and paths (review of PR 21)', () => {
    expect(matchesAny(['src\\legacy\\**'], 'src/legacy/old.css')).toBe(true);
    expect(matchesAny(['src/**'], 'src\\a\\b.css')).toBe(true);
    expect(matchesAny(['**\\*.vue'], 'src\\App.vue')).toBe(true);
    expect(matchesAny(['styles\\tokens.css'], 'styles/tokens.css')).toBe(true);
    expect(matchesAny(['src\\*.css'], 'src\\deep\\a.css')).toBe(false);
  });

  it('is false for an empty list', () => {
    expect(matchesAny([], 'a.css')).toBe(false);
  });
});

describe('matchesAny: no catastrophic backtracking (G4-16, finding 5)', () => {
  // The config comes from the pull request, so a glob must not hang the job.
  it('answers at once for many ** against a deep path', () => {
    const glob = `${'**/'.repeat(8)}x`;
    const path = `${'a/'.repeat(60)}y`;
    const start = performance.now();
    expect(matchesAny([glob], path)).toBe(false);
    expect(performance.now() - start).toBeLessThan(500);
  });

  it('answers at once for many * in one folder name', () => {
    const start = performance.now();
    expect(matchesAny([`${'*a'.repeat(20)}b`], 'a'.repeat(200))).toBe(false);
    expect(performance.now() - start).toBeLessThan(500);
  });

  // The regex this matcher replaced, as the reference for small inputs.
  function oldRegExp(glob: string): RegExp {
    let pattern = '';
    for (let i = 0; i < glob.length; i++) {
      const ch = glob[i] ?? '';
      if (ch === '*' && glob[i + 1] === '*') {
        if (glob[i + 2] === '/') {
          pattern += '(?:.*/)?';
          i += 2;
        } else {
          pattern += '.*';
          i += 1;
        }
      } else if (ch === '*') pattern += '[^/]*';
      else if (ch === '?') pattern += '[^/]';
      else pattern += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
    return new RegExp(`^${pattern}$`);
  }

  it('gives the same answer as the old regex on every small case', () => {
    const globs = [
      '**',
      '**/',
      '**/*',
      '*/**',
      'a/**/b',
      'a**',
      '**a',
      '?/*',
      'a/?*',
      '**/**/a',
      '*.css',
      '**/*.c?s',
      'a/**',
      '***',
      'a*/b',
    ];
    const paths = [
      '',
      'a',
      'b',
      'a/b',
      'a/a/b',
      'ab/b',
      'x/a',
      'a.css',
      'd/a.cs',
      'd/e/a.css',
      'a/',
      '/a',
      'aa/b/a',
    ];
    for (const glob of globs) {
      for (const path of paths) {
        expect([glob, path, matchesAny([glob], path)]).toEqual([
          glob,
          path,
          oldRegExp(glob).test(path),
        ]);
      }
    }
  });
});
