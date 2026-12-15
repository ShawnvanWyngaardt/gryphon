import {
  parse as parseCss,
  type AtRule,
  type Container,
  type CssSyntaxError,
  type Declaration,
  type Root,
} from 'postcss';
import { parse as parseScss } from 'postcss-scss';
import valueParser, { type Node as ValueNode } from 'postcss-value-parser';

import { parseColor } from '../values/color.js';
import { parseDimension } from '../values/dimension.js';
import type { Category, CssVariable, Occurrence } from '../types.js';
import type { ProjectTheme } from './tailwind-project.js';
import { tailwindOccurrences } from './tailwind.js';
import { NO_IGNORES, parseDirective, sortedLines, type IgnoreInfo } from './ignore.js';

export interface ScanCssOptions {
  syntax: 'css' | 'scss';
  /** Lines before this CSS in its file, for a Vue `<style>` block (G4-01). */
  lineOffset?: number;
  /** Columns before the CSS on its first line. */
  columnOffset?: number;
  /**
   * Whether this CSS defines the project's tokens (decision D3). In a
   * token file, custom property definitions are skipped; elsewhere their
   * colours are checked as local redefinitions. When not given, a file
   * counts as a token file if a `:root` rule or an `@theme` block defines
   * custom properties.
   */
  tokenSource?: boolean;
  /** Read Tailwind `@apply` rules (G4-02b). Default false. */
  tailwind?: boolean;
  /** The project's Tailwind theme, for `@apply` classes. */
  theme?: ProjectTheme;
}

export interface ScanResult {
  occurrences: Occurrence[];
  /** Custom properties defined in a token file, used for suggested fixes (G4-05). */
  variables: CssVariable[];
  /** Set when the file could not be parsed (AC2.8). */
  error?: string;
  /** Lines or the whole file suppressed by ignore comments (G4-03). */
  ignore: IgnoreInfo;
}

/** Properties whose colours we check (SPEC FR2). Shorthands give only their colour part. */
const COLOR_PROPERTY =
  /^(color|background(-color)?|border(-(top|right|bottom|left|block|inline)(-(start|end))?)?(-color)?|outline(-color)?|fill|stroke|text-decoration(-color)?|caret-color|accent-color|column-rule(-color)?)$/;
const SPACING_PROPERTY =
  /^((margin|padding)(-.+)?|gap|row-gap|column-gap|inset(-.+)?|top|right|bottom|left)$/;
const RADIUS_PROPERTY = /^border(-.+)?-radius$/;

/** Functions whose content we never read: indirection, or not a design value. */
const SKIP_FUNCTIONS = new Set(['var', 'env', 'url', 'attr', 'image-set']);
const COLOR_FUNCTIONS = new Set([
  'rgb',
  'rgba',
  'hsl',
  'hsla',
  'hwb',
  'lab',
  'lch',
  'oklab',
  'oklch',
  'color-mix',
]);
const FONT_SYSTEM_KEYWORDS = new Set([
  'caption',
  'icon',
  'menu',
  'message-box',
  'small-caption',
  'status-bar',
  'inherit',
  'initial',
  'unset',
  'revert',
  'revert-layer',
]);
const FONT_SIZE_KEYWORDS = new Set([
  'xx-small',
  'x-small',
  'small',
  'medium',
  'large',
  'x-large',
  'xx-large',
  'xxx-large',
  'smaller',
  'larger',
  'math',
]);

/** A length we can compare with tokens: px, rem or em, not zero (AC2.2 allows 0). */
const isCheckableLength = (word: string): boolean => {
  const px = parseDimension(word);
  return px !== null && px !== 0;
};
const isAnyLength = (word: string): boolean => /^-?(\d*\.?\d+)([a-z]+|%)$/i.test(word);
/** SCSS variables, interpolation and custom properties are references, not values. */
const isReference = (word: string): boolean => /^[$@]|^--|#\{/.test(word);

/**
 * Finds hard-coded colours, font families, font sizes, spacing and
 * radius values in CSS or SCSS (SPEC FR2). It does not judge them: the
 * matcher does that (ADR 0004). Custom property and SCSS variable
 * definitions are skipped, because they are definitions, not usages
 * (AC2.4).
 */
export function scanCss(source: string, file: string, options: ScanCssOptions): ScanResult {
  let root: Root;
  try {
    root = options.syntax === 'scss' ? parseScss(source) : parseCss(source);
  } catch (error) {
    // Checked by name, not instanceof: postcss-scss may load its own copy
    // of postcss, whose error class is a different object.
    if (error instanceof Error && error.name === 'CssSyntaxError') {
      const syntax = error as CssSyntaxError;
      return {
        occurrences: [],
        variables: [],
        ignore: NO_IGNORES,
        error: `could not parse: ${syntax.reason} (line ${syntax.line === undefined ? '?' : syntax.line + (options.lineOffset ?? 0)})`,
      };
    }
    throw error;
  }

  const lineStarts = [0];
  for (const match of source.matchAll(/\n/g)) lineStarts.push(match.index + 1);
  const lineOffset = options.lineOffset ?? 0;
  const columnOffset = options.columnOffset ?? 0;

  /** Turns an absolute offset in `source` into a 1-based line and column in the file. */
  const position = (offset: number): { line: number; column: number } => {
    let low = 0;
    let high = lineStarts.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if ((lineStarts[mid] ?? 0) <= offset) low = mid;
      else high = mid - 1;
    }
    const column = offset - (lineStarts[low] ?? 0) + 1;
    return { line: low + 1 + lineOffset, column: low === 0 ? column + columnOffset : column };
  };

  const occurrences: Occurrence[] = [];
  const variables: CssVariable[] = [];

  const tokenSource = options.tokenSource ?? definesRootTokens(root);

  root.walkDecls((decl: Declaration) => {
    const property = decl.prop.toLowerCase();
    // Custom property definitions: tokens in a token file, local
    // redefinitions anywhere else (D3). Only colours are checked, because
    // a size in a custom property could be spacing, radius or a font size.
    const isCustomProperty = decl.prop.startsWith('--');
    const parent = decl.parent;
    if (isCustomProperty && tokenSource) {
      // Outside a rule, such as in `@theme`, a variable is page-wide:
      // Tailwind defines theme variables on `:root`. Not with `@theme
      // reference`, which Tailwind never writes to the page, so its
      // variables cannot be a fix (Shawn, review of PR 74).
      if (!isThemeReference(parent)) {
        const scope = parent?.type === 'rule' ? (parent as { selector: string }).selector : ':root';
        variables.push({ name: decl.prop, value: decl.value.trim(), scope });
      }
      return;
    }
    if (!isCustomProperty && isReference(property)) return;
    // @font-face defines a font; it does not use one (found in G3-11).
    if (
      parent?.type === 'atrule' &&
      (parent as { name?: string }).name?.toLowerCase() === 'font-face'
    ) {
      return;
    }
    const start = decl.source?.start?.offset;
    if (start === undefined) return;

    const rawValue = decl.raws.value?.raw ?? decl.value;
    const rawProp = (decl.raws as { prop?: { raw?: string } }).prop?.raw ?? decl.prop;
    const valueStart = start + rawProp.length + (decl.raws.between ?? ':').length;
    const nodes = valueParser(rawValue).nodes;

    const add = (category: Category, value: string, sourceIndex: number): void => {
      occurrences.push({
        file,
        ...position(valueStart + sourceIndex),
        property: isCustomProperty ? decl.prop : property,
        value,
        category,
      });
    };

    if (isCustomProperty) {
      colors(nodes, add);
    } else if (property === 'font-family') {
      families(nodes, rawValue, add);
    } else if (property === 'font') {
      fontShorthand(nodes, rawValue, add);
    } else if (property === 'font-size') {
      sizes(nodes, 'fontSize', add);
    } else if (RADIUS_PROPERTY.test(property)) {
      sizes(nodes, 'radius', add);
    } else if (SPACING_PROPERTY.test(property)) {
      sizes(nodes, 'spacing', add);
    } else if (COLOR_PROPERTY.test(property)) {
      colors(nodes, add);
    }
  });

  // Ignore comments (G4-03). gryphon-ignore-file only counts before any rule.
  const ignoredLines: number[] = [];
  let ignoreFile = false;
  root.walkComments((comment) => {
    const directive = parseDirective(comment.text);
    const endLine = comment.source?.end?.line;
    if (directive === 'next-line' && endLine !== undefined) {
      ignoredLines.push(endLine + lineOffset + 1);
    } else if (directive === 'file' && comment.parent === root) {
      const index = root.index(comment);
      ignoreFile ||= root.nodes.slice(0, index).every((node) => node.type === 'comment');
    }
  });

  // Tailwind @apply: its classes are checked like class attributes (G4-02b).
  if (options.tailwind === true) {
    root.walkAtRules('apply', (rule) => {
      const start = rule.source?.start?.offset;
      if (start === undefined) return;
      const params = (rule.raws as { params?: { raw?: string } }).params?.raw ?? rule.params;
      const paramsStart = start + 1 + rule.name.length + (rule.raws.afterName ?? '').length;
      occurrences.push(
        ...tailwindOccurrences(params, file, (i) => position(paramsStart + i), options.theme),
      );
    });
  }

  return {
    occurrences,
    variables,
    ignore: { file: ignoreFile, lines: sortedLines(ignoredLines) },
  };
}

type Add = (category: Category, value: string, sourceIndex: number) => void;

/**
 * True when a `:root` rule or a Tailwind `@theme` block, at any depth,
 * defines custom properties. `@theme` counts with any option, such as
 * `inline` or `static` (Shawn, review of PR 70).
 */
function definesRootTokens(root: Root): boolean {
  const definesVariables = (container: Container): boolean =>
    container.some((node) => node.type === 'decl' && node.prop.startsWith('--'));
  let found = false;
  root.walkRules((rule) => {
    if (found || !rule.selectors.some((selector) => selector.trim() === ':root')) return;
    found = definesVariables(rule);
  });
  root.walkAtRules(/^theme$/i, (rule) => {
    found ||= definesVariables(rule);
  });
  return found;
}

/** True for an `@theme reference` block, checked as Tailwind v4.3.5 reads its options. */
function isThemeReference(node: Declaration['parent']): boolean {
  if (node?.type !== 'atrule') return false;
  const rule = node as AtRule;
  return rule.name.toLowerCase() === 'theme' && rule.params.split(/\s+/).includes('reference');
}

/** Visits words, and functions other than the skipped ones, depth first. */
function walk(nodes: ValueNode[], visit: (node: ValueNode) => boolean): void {
  for (const node of nodes) {
    if (node.type === 'function') {
      if (SKIP_FUNCTIONS.has(node.value.toLowerCase())) continue;
      if (visit(node)) continue;
      walk(node.nodes, visit);
    } else if (node.type === 'word') {
      visit(node);
    }
  }
}

function colors(nodes: ValueNode[], add: Add): void {
  walk(nodes, (node) => {
    if (node.type === 'function') {
      if (!COLOR_FUNCTIONS.has(node.value.toLowerCase())) return false;
      const text = valueParser.stringify(node);
      if (parseColor(text) !== null) add('color', text, node.sourceIndex);
      return true;
    }
    const word = node.value;
    if (isReference(word) || /^(transparent|currentcolor)$/i.test(word)) return true;
    if (parseColor(word) !== null) add('color', word, node.sourceIndex);
    return true;
  });
}

function sizes(nodes: ValueNode[], category: Category, add: Add): void {
  walk(nodes, (node) => {
    if (node.type === 'word' && !isReference(node.value) && isCheckableLength(node.value)) {
      add(category, node.value, node.sourceIndex);
    }
    return false;
  });
}

/**
 * Reports the first family of a font stack (decision D1, approved in
 * PR 15). Fallbacks only render when the first font fails, so they are
 * not a design choice. If the first entry is a variable or a function,
 * nothing is reported: the real family comes from elsewhere.
 */
function families(nodes: ValueNode[], raw: string, add: Add): void {
  const comma = nodes.findIndex((n) => n.type === 'div' && n.value === ',');
  const group = (comma === -1 ? nodes : nodes.slice(0, comma)).filter(
    (n) => n.type !== 'space' && n.type !== 'comment',
  );
  const first = group[0];
  const last = group.at(-1);
  if (first === undefined || last === undefined) return;
  if (group.some((n) => n.type === 'function' || (n.type === 'word' && isReference(n.value)))) {
    return;
  }
  add('fontFamily', raw.slice(first.sourceIndex, last.sourceEndIndex), first.sourceIndex);
}

/** `font: [style] [weight] <size>[/<line-height>] <family>, ...` */
function fontShorthand(nodes: ValueNode[], raw: string, add: Add): void {
  const parts = nodes.filter((n) => n.type !== 'space' && n.type !== 'comment');
  const only = parts[0];
  if (
    parts.length === 1 &&
    only?.type === 'word' &&
    FONT_SYSTEM_KEYWORDS.has(only.value.toLowerCase())
  ) {
    return;
  }
  const sizeIndex = parts.findIndex(
    (n) =>
      n.type === 'word' && (isAnyLength(n.value) || FONT_SIZE_KEYWORDS.has(n.value.toLowerCase())),
  );
  const size = parts[sizeIndex];
  if (size === undefined) return;
  if (isCheckableLength(size.value)) add('fontSize', size.value, size.sourceIndex);

  // Skip "/ line-height" after the size; the rest is the font stack.
  let rest = sizeIndex + 1;
  if (parts[rest]?.type === 'div' && parts[rest]?.value === '/') rest += 2;
  const familyStart = parts[rest];
  if (familyStart === undefined) return;
  const stackNodes = nodes.filter((n) => n.sourceIndex >= familyStart.sourceIndex);
  families(stackNodes, raw, add);
}
