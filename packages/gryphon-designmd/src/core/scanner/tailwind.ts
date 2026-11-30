import { parseColor } from '../values/color.js';
import { parseDimension } from '../values/dimension.js';
import type { Category, Occurrence, SourcePosition } from '../types.js';
import { COLOR, DEFAULT_RADIUS, RADIUS, SPACING_STEP, TEXT_SIZE } from './tailwind-theme.js';

/**
 * Reads Tailwind v4 utility classes (G4-02a, AC2.5). Each class is
 * turned into the CSS value it stands for, using Tailwind's default
 * theme (copied in tailwind-theme.ts, ADR 0004), so the matcher can
 * judge it like any other value. Nothing is compiled or run.
 *
 * Part 2 (G4-02b) adds the project's own `@theme` names and `@apply`.
 */

export interface ResolvedClass {
  category: Category;
  /** The CSS value the class stands for, such as `1rem` for `p-4`. */
  resolved: string;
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

/** The class without its variants (`md:`, `hover:`, `[&:hover]:`) and `!`. */
function utilityOf(cls: string): string {
  let depth = 0;
  let start = 0;
  for (let i = 0; i < cls.length; i++) {
    const c = cls[i];
    if (c === '[' || c === '(') depth++;
    else if (c === ']' || c === ')') depth--;
    else if (c === ':' && depth === 0) start = i + 1;
  }
  let utility = cls.slice(start);
  if (utility.startsWith('!')) utility = utility.slice(1);
  if (utility.endsWith('!')) utility = utility.slice(0, -1);
  return utility;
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

function spacing(value: string, negative: boolean): string | null {
  let resolved: string | null = null;
  if (value === 'px') resolved = '1px';
  else if (/^\d+(\.\d+)?$/.test(value)) {
    const steps = Number(value);
    if (steps === 0) return null;
    resolved = `${steps * parseFloat(SPACING_STEP)}rem`;
  } else {
    const inner = arbitrary(value);
    if (inner !== null && isLength(inner)) resolved = inner;
  }
  if (resolved === null) return null;
  return negative ? `-${resolved}` : resolved;
}

function radius(size: string | undefined): string | null {
  if (size === undefined) return DEFAULT_RADIUS;
  if (size === 'none' || size === 'full') return null;
  const named = RADIUS[size];
  if (named !== undefined) return named;
  const inner = arbitrary(size);
  return inner !== null && isLength(inner) ? inner : null;
}

function color(raw: string): string | null {
  const { value, modifier } = splitModifier(raw);
  let base: string | null;
  if (NOT_A_COLOR.has(value)) return null;
  const inner = arbitrary(value);
  if (inner !== null) {
    const typed = inner.replace(/^color:/, '');
    base = /^var\(/i.test(typed) || parseColor(typed) === null ? null : typed;
  } else {
    base = COLOR[value] ?? null;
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

function text(raw: string): ResolvedClass | null {
  // `text-sm/6` sets a line height too; only the size is checked.
  const { value } = splitModifier(raw);
  const size = TEXT_SIZE[value];
  if (size !== undefined) return { category: 'fontSize', resolved: size };
  const inner = arbitrary(value);
  if (inner !== null) {
    if (inner.startsWith('length:')) {
      const length = inner.slice('length:'.length);
      return isLength(length) ? { category: 'fontSize', resolved: length } : null;
    }
    if (isLength(inner)) return { category: 'fontSize', resolved: inner };
  }
  const resolved = color(raw);
  return resolved === null ? null : { category: 'color', resolved };
}

function fontFamily(value: string): ResolvedClass | null {
  const inner = arbitrary(value);
  // `font-sans`, `font-serif` and `font-mono` start with a system or
  // generic family, which AC2.3 allows. Weights are not checked.
  if (inner === null || /^\d+$/.test(inner) || /^var\(/i.test(inner)) return null;
  const first = inner.split(',')[0]?.trim() ?? '';
  return first === '' ? null : { category: 'fontFamily', resolved: first };
}

/** What a Tailwind class stands for, or null when it is not a value we check. */
export function resolveClass(cls: string): ResolvedClass | null {
  let utility = utilityOf(cls);
  const negative = utility.startsWith('-');
  if (negative) utility = utility.slice(1);

  const rounded = /^rounded(?:-(tl|tr|br|bl|ss|se|es|ee|t|r|b|l|s|e|x|y))?(?:-(.+))?$/.exec(
    utility,
  );
  if (rounded !== null) {
    const resolved = radius(rounded[2]);
    return resolved === null ? null : { category: 'radius', resolved };
  }

  // Longest utility name first: `gap-x-3` is `gap-x` with 3, not `gap` with `x-3`.
  for (let i = utility.lastIndexOf('-'); i > 0; i = utility.lastIndexOf('-', i - 1)) {
    const name = utility.slice(0, i);
    const value = utility.slice(i + 1);
    if (SPACING_UTILITIES.has(name)) {
      const resolved = spacing(value, negative);
      return resolved === null ? null : { category: 'spacing', resolved };
    }
    if (negative) continue;
    if (name === 'text') return text(value);
    if (name === 'font') return fontFamily(value);
    if (COLOR_UTILITIES.has(name) || /^border(-[trblxyse])?$/.test(name)) {
      const resolved = color(value);
      return resolved === null ? null : { category: 'color', resolved };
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
): Occurrence[] {
  const occurrences: Occurrence[] = [];
  for (const match of classList.matchAll(/\S+/g)) {
    const found = resolveClass(match[0]);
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
