import { parseColor } from '../values/color.js';
import { parseDimension } from '../values/dimension.js';
import type { Category, Occurrence, SourcePosition } from '../types.js';
import { EMPTY_THEME, type Namespace, type ProjectTheme } from './tailwind-project.js';
import { COLOR, DEFAULT_RADIUS, RADIUS, SPACING_STEP, TEXT_SIZE } from './tailwind-theme.js';

/**
 * Reads Tailwind v4 utility classes (G4-02a, AC2.5). Each class is
 * turned into the CSS value it stands for, using Tailwind's default
 * theme (copied in tailwind-theme.ts, ADR 0004), so the matcher can
 * judge it like any other value. Nothing is compiled or run.
 *
 * Part 2 (G4-02b) adds the project's own `@theme` names (tailwind-project.ts).
 */

export interface ResolvedClass {
  category: Category;
  /** The CSS value the class stands for, such as `1rem` for `p-4`. */
  resolved: string;
  /** The class before its value, such as `md:-mt-` for `md:-mt-2`. */
  prefix: string;
  /** The class after its value: an opacity or line-height modifier and a trailing `!`. */
  suffix: string;
}

const SPACING_UTILITIES = new Set([
  'p', 'px', 'py', 'pt', 'pr', 'pb', 'pl', 'ps', 'pe',
  'm', 'mx', 'my', 'mt', 'mr', 'mb', 'ml', 'ms', 'me',
  'gap', 'gap-x', 'gap-y', 'space-x', 'space-y',
  'inset', 'inset-x', 'inset-y', 'top', 'right', 'bottom', 'left', 'start', 'end',
]); // prettier-ignore

/** Utilities whose value is a colour. `border` and `text` are handled on their own. */
const COLOR_UTILITIES = new Set([
  'bg', 'outline', 'ring', 'ring-offset', 'fill', 'stroke', 'decoration',
  'caret', 'accent', 'divide', 'from', 'via', 'to', 'placeholder',
]); // prettier-ignore

const NOT_A_COLOR = new Set(['transparent', 'current', 'inherit', 'initial', 'none']);

/** The class split into variants and `!` before the utility, the utility, and a trailing `!`. */
function parts(cls: string): { head: string; utility: string; tail: string } {
  let depth = 0;
  let start = 0;
  for (let i = 0; i < cls.length; i++) {
    const c = cls[i];
    if (c === '[' || c === '(') depth++;
    else if (c === ']' || c === ')') depth--;
    else if (c === ':' && depth === 0) start = i + 1;
  }
  let head = cls.slice(0, start);
  let utility = cls.slice(start);
  if (utility.startsWith('!')) {
    head += '!';
    utility = utility.slice(1);
  }
  const tail = utility.endsWith('!') ? '!' : '';
  if (tail !== '') utility = utility.slice(0, -1);
  return { head, utility, tail };
}

/** `[13px]` to `13px`, with underscores as spaces, or null when not arbitrary. */
function arbitrary(value: string): string | null {
  if (!value.startsWith('[') || !value.endsWith(']')) return null;
  return value.slice(1, -1).replace(/_/g, ' ');
}

/** Splits `red-500/50` into the value and its opacity modifier. */
function splitModifier(value: string): { value: string; modifier: string | null } {
  let depth = 0;
  for (let i = 0; i < value.length; i++) {
    const c = value[i];
    if (c === '[') depth++;
    else if (c === ']') depth--;
    else if (c === '/' && depth === 0) {
      return { value: value.slice(0, i), modifier: value.slice(i + 1) };
    }
  }
  return { value, modifier: null };
}

const isLength = (value: string): boolean =>
  !/^(var|calc|env|min|max|clamp)\(/i.test(value) && parseDimension(value) !== null;

/** Why a value has no finding: a theme name (on-token), or not a value we check. */
const THEMED = Symbol('themed');
type Value = string | null | typeof THEMED;

/** A default theme value, unless the project cleared that namespace. */
const fallback = (
  theme: ProjectTheme,
  namespace: Namespace,
  value: string | undefined,
): string | null => (value === undefined || theme.reset.includes(namespace) ? null : value);

function spacing(value: string, negative: boolean, theme: ProjectTheme): Value {
  if (theme.names.spacing[value] !== undefined) return THEMED;
  let resolved: string | null = null;
  if (value === 'px') resolved = '1px';
  else if (/^\d+(\.\d+)?$/.test(value)) {
    const steps = Number(value);
    const step = /^(\d*\.?\d+)(px|rem)$/.exec(theme.spacingStep ?? SPACING_STEP);
    if (steps === 0 || step === null) return null;
    resolved = `${round(steps * Number(step[1]))}${step[2]}`;
  } else {
    const inner = arbitrary(value);
    if (inner !== null && isLength(inner)) resolved = inner;
  }
  if (resolved === null) return null;
  return negative ? `-${resolved}` : resolved;
}

function radius(size: string | undefined, theme: ProjectTheme): Value {
  if (size === undefined) return DEFAULT_RADIUS;
  if (theme.names.radius[size] !== undefined) return THEMED;
  if (size === 'none' || size === 'full') return null;
  const inner = arbitrary(size);
  if (inner !== null) return isLength(inner) ? inner : null;
  return fallback(theme, 'radius', RADIUS[size]);
}

function color(raw: string, theme: ProjectTheme): Value {
  const { value, modifier } = splitModifier(raw);
  if (theme.names.color[value] !== undefined) return THEMED;
  if (NOT_A_COLOR.has(value)) return null;
  let base: string | null;
  const inner = arbitrary(value);
  if (inner !== null) {
    const typed = inner.replace(/^color:/, '');
    base = /^var\(/i.test(typed) || parseColor(typed) === null ? null : typed;
  } else {
    base = fallback(theme, 'color', COLOR[value]);
  }
  if (base === null) return null;
  if (modifier === null) return base;
  const amount = arbitrary(modifier);
  const percent =
    amount !== null ? Number(amount) * 100 : /^\d+$/.test(modifier) ? Number(modifier) : NaN;
  if (!Number.isFinite(percent)) return null;
  return `color-mix(in oklab, ${base} ${round(percent)}%, transparent)`;
}

const round = (n: number): number => Number(n.toFixed(4));

function text(raw: string, theme: ProjectTheme): { category: Category; value: Value } {
  // `text-sm/6` sets a line height too; only the size is checked.
  const { value } = splitModifier(raw);
  if (theme.names.text[value] !== undefined) return { category: 'fontSize', value: THEMED };
  const size = fallback(theme, 'text', TEXT_SIZE[value]);
  if (size !== null) return { category: 'fontSize', value: size };
  const inner = arbitrary(value);
  if (inner !== null) {
    if (inner.startsWith('length:')) {
      const length = inner.slice('length:'.length);
      return { category: 'fontSize', value: isLength(length) ? length : null };
    }
    if (isLength(inner)) return { category: 'fontSize', value: inner };
  }
  return { category: 'color', value: color(raw, theme) };
}

function fontFamily(value: string, theme: ProjectTheme): Value {
  if (theme.names.font[value] !== undefined) return THEMED;
  const inner = arbitrary(value);
  // `font-sans`, `font-serif` and `font-mono` start with a system or
  // generic family, which AC2.3 allows. Weights are not checked.
  if (inner === null || /^\d+$/.test(inner) || /^var\(/i.test(inner)) return null;
  const first = inner.split(',')[0]?.trim() ?? '';
  return first === '' ? null : first;
}

/**
 * What a Tailwind class stands for, or null when it is not a value we
 * check. A class built from a name in the project's `@theme` is the
 * project's token in use, so it is null too (AC2.5).
 */
export function resolveClass(cls: string, theme: ProjectTheme = EMPTY_THEME): ResolvedClass | null {
  const { head, utility: whole, tail } = parts(cls);
  const negative = whole.startsWith('-');
  const utility = negative ? whole.slice(1) : whole;
  const sign = negative ? '-' : '';

  const result = (
    category: Category,
    value: Value,
    name: string,
    rest: string,
  ): ResolvedClass | null => {
    if (value === null || value === THEMED) return null;
    // The value part, then what follows it: an opacity or line-height modifier.
    const modifier = splitModifier(rest).modifier;
    return {
      category,
      resolved: value,
      prefix: `${head}${sign}${name}-`,
      suffix: `${modifier === null ? '' : `/${modifier}`}${tail}`,
    };
  };

  const rounded = /^(rounded(?:-(?:tl|tr|br|bl|ss|se|es|ee|t|r|b|l|s|e|x|y))?)(?:-(.+))?$/.exec(
    utility,
  );
  if (rounded !== null) {
    const [, name = 'rounded', size] = rounded;
    return result('radius', radius(size, theme), name, size ?? '');
  }

  // Longest utility name first: `gap-x-3` is `gap-x` with 3, not `gap` with `x-3`.
  for (let i = utility.lastIndexOf('-'); i > 0; i = utility.lastIndexOf('-', i - 1)) {
    const name = utility.slice(0, i);
    const value = utility.slice(i + 1);
    if (SPACING_UTILITIES.has(name))
      return result('spacing', spacing(value, negative, theme), name, value);
    if (negative) continue;
    if (name === 'text') {
      const found = text(value, theme);
      return result(found.category, found.value, name, value);
    }
    if (name === 'font') return result('fontFamily', fontFamily(value, theme), name, value);
    if (COLOR_UTILITIES.has(name) || /^border(-[trblxyse])?$/.test(name)) {
      return result('color', color(value, theme), name, value);
    }
  }
  return null;
}

/**
 * Occurrences for every class in a `class` attribute value. `at` turns
 * an index in `classList` into a position in the file.
 */
export function tailwindOccurrences(
  classList: string,
  file: string,
  at: (index: number) => SourcePosition,
  theme: ProjectTheme = EMPTY_THEME,
): Occurrence[] {
  const occurrences: Occurrence[] = [];
  for (const match of classList.matchAll(/\S+/g)) {
    const found = resolveClass(match[0], theme);
    if (found === null) continue;
    occurrences.push({
      file,
      ...at(match.index),
      property: 'class',
      value: match[0],
      resolved: found.resolved,
      category: found.category,
    });
  }
  return occurrences;
}

/** True when CSS loads Tailwind: a v4 `@import "tailwindcss"` or a v3 `@tailwind` directive. */
export function usesTailwind(css: string): boolean {
  return /@import\s+["']tailwindcss["']|@tailwind\s+[a-z]/i.test(css);
}
