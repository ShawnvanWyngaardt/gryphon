import { familyKey } from './matcher/match.js';
import { parseColor } from './values/color.js';
import { parseDimension } from './values/dimension.js';
import { EMPTY_THEME, type Namespace, type ProjectTheme } from './scanner/tailwind-project.js';
import { resolveClass } from './scanner/tailwind.js';
import type { Category, CssVariable, Finding, NearestToken } from './types.js';

export type { CssVariable } from './types.js';

/**
 * How a suggested fix names its CSS variable (AC3.3, changed in PR 34):
 * - `project`: the project's own variable with the token's value, read
 *   from its token files. No fix when there is none.
 * - `google`: the name `@google/design.md export --format css-tailwind`
 *   gives the token, for projects that use that export.
 */
export type FixNaming = 'project' | 'google';

/** A suggested fix. */
export interface SuggestedFix {
  /** The text to use instead of the value, such as `var(--space-2)`. */
  text: string;
  /** Set when the variable is defined only under this selector, so the fix works only inside it. */
  scope: string | null;
}

/**
 * Below this OKLab distance an off-token colour gets a fix. Stricter than
 * SAME_COLOR (0.02), which only decides the message: on shadcn-vue, light
 * blue, green and purple tints were 0.013 to 0.018 from a neutral grey,
 * and a fix would have erased their colour (ADR 0005, G4-02b).
 */
export const FIX_COLOR = 0.005;

/** The Tailwind theme namespace for each category. */
const NAMESPACE: Record<Category, Namespace> = {
  color: 'color',
  fontFamily: 'font',
  fontSize: 'text',
  spacing: 'spacing',
  radius: 'radius',
};

export interface FixerOptions {
  /** The project's Tailwind theme, for class fixes (G4-02b). */
  theme?: ProjectTheme;
  naming?: FixNaming;
  /** px per rem and em. Default 16. */
  rootPx?: number;
}

/** The token group prefixes Google's css-tailwind export uses. */
const GOOGLE_PREFIX: Record<string, string> = {
  colors: 'color',
  spacing: 'spacing',
  rounded: 'radius',
};

/** Google's variable name for a token path, or null when the export has none. */
export function googleVariableName(path: string): string | null {
  const [group, ...rest] = path.split('.');
  if (group === 'typography' && rest.length === 2) {
    const [name, property] = rest;
    if (property === 'fontSize') return `--text-${name}`;
    if (property === 'fontFamily') return `--font-${name}`;
    return null;
  }
  const prefix = GOOGLE_PREFIX[group ?? ''];
  return prefix === undefined || rest.length === 0 ? null : `--${prefix}-${rest.join('-')}`;
}

/** The part of a token path a project's variable would be named after. */
function tokenKey(path: string): string {
  const [group, ...rest] = path.split('.');
  return group === 'typography' ? (rest[0] ?? '') : rest.join('-');
}

const namedAfter = (name: string, key: string): boolean =>
  key !== '' && (name === `--${key}` || name.endsWith(`-${key}`));

type SizeCategory = 'spacing' | 'radius' | 'fontSize';

/**
 * Words in a variable name that say which kind of size it holds. Token
 * names alone are not enough: `--text-body-md` and `--space-md` both end
 * in `md`, and both are 16px in this repo's playground (bug found in PR 67).
 */
const SIZE_WORDS: Record<SizeCategory, ReadonlySet<string>> = {
  spacing: new Set(['space', 'spacing', 'gap', 'gutter', 'inset', 'margin', 'padding', 'stack']),
  fontSize: new Set(['text', 'font', 'fs', 'type', 'typography']),
  radius: new Set(['radius', 'rounded', 'round', 'corner', 'corners']),
};

/** The size categories a variable's name points at, from its words. */
const sizeKinds = (name: string): SizeCategory[] => {
  const words = name.replace(/^--/, '').toLowerCase().split('-');
  return (Object.keys(SIZE_WORDS) as SizeCategory[]).filter((c) =>
    words.some((w) => SIZE_WORDS[c].has(w)),
  );
};

/** Selectors whose variables work on the whole page. */
const isGlobal = (scope: string): boolean =>
  scope.split(',').some((s) => s.trim() === ':root' || s.trim().toLowerCase() === 'html');

const alphaOf = (value: string): number | null => {
  const color = parseColor(value);
  return color === null ? null : Math.round(color.alpha * 255);
};

/**
 * Builds a function that suggests a fix for a finding, as text such as
 * `var(--space-2)`. The fix is never applied (AC3.3). It returns null
 * when there is no safe suggestion:
 * - an off-token size: the nearest token is a different size, so using
 *   it would change the layout;
 * - an off-token colour that does not look the same as its nearest
 *   token, or differs only in opacity;
 * - with `project` naming, when no variable has the token's value.
 */
export function createFixer(
  variables: readonly CssVariable[],
  options: FixerOptions = {},
): (finding: Finding) => SuggestedFix | null {
  const rootPx = options.rootPx ?? 16;
  const naming = options.naming ?? 'project';
  const cache = new Map<string, SuggestedFix | null>();
  const theme = options.theme ?? EMPTY_THEME;
  const themeNames = new Map<string, string | null>();

  /** The theme name in this category's namespace with the token's value, cached per token. */
  const themeName = (finding: Finding, nearest: NearestToken): string | null => {
    const key = `${finding.category}\u0000${nearest.path}\u0000${nearest.value}`;
    if (!themeNames.has(key)) {
      const names = Object.entries(theme.resolved[NAMESPACE[finding.category]]);
      themeNames.set(key, names.find(([, value]) => sameValue(finding, value))?.[0] ?? null);
    }
    return themeNames.get(key) ?? null;
  };

  const sameValue = (finding: Finding, value: string): boolean => {
    const token = finding.nearest?.value ?? '';
    switch (finding.category) {
      case 'color': {
        const a = parseColor(token);
        const b = parseColor(value);
        return (
          a !== null &&
          b !== null &&
          a.rgb.every((c, i) => c === b.rgb[i]) &&
          Math.round(a.alpha * 255) === Math.round(b.alpha * 255)
        );
      }
      case 'fontFamily':
        return familyKey(value.split(',')[0] ?? '') === familyKey(token);
      default: {
        const a = parseDimension(token, rootPx);
        return a !== null && a === parseDimension(value, rootPx);
      }
    }
  };

  return (finding) => {
    const nearest = finding.nearest;
    if (nearest === null) return null;
    // A Tailwind class is fixed with another class from the project's
    // @theme (G4-02b), never with a CSS variable. Its CSS value is
    // worked out again from the class as written.
    const cls = finding.property === 'class' ? resolveClass(finding.value, theme) : null;
    if (finding.property === 'class' && cls === null) return null;
    if (finding.rule === 'off-token') {
      // Only a colour that looks the same, with the same opacity, can be
      // swapped for the token without changing the page.
      const looksSame =
        finding.category === 'color' &&
        nearest.distance > 0 &&
        nearest.distance < FIX_COLOR &&
        alphaOf(cls?.resolved ?? finding.value) === alphaOf(nearest.value);
      if (!looksSame) return null;
    }
    if (cls !== null) {
      // Theme names are resolved with page-wide (light) values, so they
      // cannot be trusted for a class that only applies in dark mode.
      if (/(^|:)dark:/.test(cls.prefix)) return null;
      const name = themeName(finding, nearest);
      return name === null ? null : { text: `${cls.prefix}${name}${cls.suffix}`, scope: null };
    }
    if (naming === 'google') {
      const name = googleVariableName(nearest.path);
      return name === null ? null : { text: `var(${name})`, scope: null };
    }
    // The answer depends only on the token, so look it up once per token.
    // Without this, a large project parses every variable again for every
    // finding (2.2 to 3.0 s instead of about 1 s in the benchmark).
    const cacheKey = `${finding.category}\u0000${nearest.path}\u0000${nearest.value}`;
    if (cache.has(cacheKey)) return cache.get(cacheKey) ?? null;
    const result = lookup(finding, nearest);
    cache.set(cacheKey, result);
    return result;
  };

  function lookup(finding: Finding, nearest: NearestToken): SuggestedFix | null {
    const key = tokenKey(nearest.path);
    const candidates = variables.filter(
      (v) => !/^var\(/i.test(v.value) && sameValue(finding, v.value),
    );
    // A size alone does not say what it is for: 8px can be spacing or a
    // radius. So for sizes the variable must also be named after the token,
    // and its name must not say it is another kind of size.
    const sizes = finding.category !== 'color' && finding.category !== 'fontFamily';
    const fitsCategory = (v: CssVariable): boolean => {
      const kinds = sizeKinds(v.name);
      return kinds.length === 0 || kinds.includes(finding.category as SizeCategory);
    };
    // Best first: defined globally, because a scoped variable may not
    // exist where the value is used; then named after the token.
    const rank = (v: CssVariable): number =>
      (isGlobal(v.scope) ? 0 : 2) + (namedAfter(v.name, key) ? 0 : 1);
    const ranked = candidates
      .filter((v) => !sizes || (namedAfter(v.name, key) && fitsCategory(v)))
      .sort((a, b) => rank(a) - rank(b));
    const chosen = ranked[0];
    if (chosen === undefined) return null;
    return { text: `var(${chosen.name})`, scope: isGlobal(chosen.scope) ? null : chosen.scope };
  }
}
