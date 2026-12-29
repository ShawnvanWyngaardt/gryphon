import {
  NodeTypes,
  parse,
  parserOptions,
  type AttributeNode,
  type CommentNode,
  type ElementNode,
  type RootNode,
  type SimpleExpressionNode,
  type TemplateChildNode,
} from '@vue/compiler-dom';

import type { CssVariable, Occurrence, SourcePosition } from '../types.js';
import { scanCss, type ScanResult } from './css.js';
import { NO_IGNORES, parseDirective, sortedLines } from './ignore.js';
import type { ProjectTheme } from './tailwind-project.js';
import { tailwindOccurrences } from './tailwind.js';

/** Style block languages we can read. Others (less, stylus, indented sass) are skipped. */
const STYLE_LANGS: Record<string, 'css' | 'scss'> = { '': 'css', css: 'css', scss: 'scss' };

/**
 * Finds hard-coded values in a Vue single-file component (G4-01):
 * `<style>` and `<style lang="scss">` blocks, and static `style`
 * attributes in `<template>`. Positions are in the `.vue` file.
 *
 * Not read, on purpose: bound `:style` (a JavaScript expression),
 * `<script>`, and `<style src>` (the CSS file is scanned on its own).
 * In a Tailwind project, classes are read too: static `class`
 * attributes, string literals in a bound `:class` and `@apply`.
 *
 * Uses Vue's own template parser for parsing only; nothing is
 * compiled or run (ADR 0004).
 */
export interface ScanVueOptions {
  /** Passed to each style block; see ScanCssOptions.tokenSource (D3). */
  tokenSource?: boolean;
  /**
   * Read Tailwind classes (G4-02a, G4-02b): static `class` attributes,
   * string literals in a bound `:class`, and `@apply` in style blocks.
   * Default false.
   */
  tailwind?: boolean;
  /** The project's Tailwind theme (G4-02b). */
  theme?: ProjectTheme;
}

export function scanVue(source: string, file: string, options: ScanVueOptions = {}): ScanResult {
  let root: RootNode;
  let parseError: string | undefined;
  try {
    root = parse(source, {
      parseMode: 'sfc',
      // Keep HTML comments, for gryphon-ignore comments (G4-03).
      comments: true,
      // We read raw source (loc.source), never decoded text. Vue's browser
      // build decodes entities with `document`, which Node lacks; the
      // Action bundles that build to leave out Babel (ADR 0004). Only that
      // build has the option: the Node build warns if it is passed.
      ...(parserOptions.decodeEntities === undefined
        ? {}
        : { decodeEntities: (text: string) => text }),
      onError: (error) => {
        parseError ??= `could not parse: ${error.message}${error.loc ? ` (line ${error.loc.start.line})` : ''}`;
      },
    });
  } catch (error) {
    return {
      occurrences: [],
      variables: [],
      ignore: NO_IGNORES,
      error: `could not parse: ${(error as Error).message}`,
    };
  }
  if (parseError !== undefined)
    return { occurrences: [], variables: [], ignore: NO_IGNORES, error: parseError };

  const occurrences: Occurrence[] = [];
  const variables: CssVariable[] = [];
  const blocks = root.children.filter((n): n is ElementNode => n.type === NodeTypes.ELEMENT);

  // Ignore comments (G4-03): HTML comments anywhere, and
  // gryphon-ignore-file as a comment before the first block.
  const ignoredLines: number[] = [];
  const firstNode = root.children.find((n) => n.type !== NodeTypes.TEXT);
  const ignoreFile =
    firstNode?.type === NodeTypes.COMMENT && parseDirective(firstNode.content) === 'file';
  for (const comment of comments(root.children)) {
    if (parseDirective(comment.content) === 'next-line')
      ignoredLines.push(comment.loc.end.line + 1);
  }

  for (const block of blocks) {
    if (block.tag === 'style') {
      const result = scanStyleBlock(source, file, block, options);
      if (result.error !== undefined) {
        return { occurrences: [], variables: [], ignore: NO_IGNORES, error: result.error };
      }
      occurrences.push(...result.occurrences);
      variables.push(...result.variables);
      ignoredLines.push(...result.ignore.lines);
      // gryphon-ignore-file inside a style block ignores that block only.
      if (result.ignore.file) {
        for (let line = block.loc.start.line; line <= block.loc.end.line; line++)
          ignoredLines.push(line);
      }
    } else if (block.tag === 'template') {
      if (options.tailwind === true) {
        for (const attr of attributesNamed(block.children, 'class')) {
          occurrences.push(...classOccurrences(file, attr, options.theme));
        }
        for (const exp of boundClasses(block.children)) {
          occurrences.push(...boundClassOccurrences(file, exp, options.theme));
        }
      }
      for (const attr of attributesNamed(block.children, 'style')) {
        const result = scanStyleAttribute(file, attr);
        if (result.error !== undefined) {
          return { occurrences: [], variables: [], ignore: NO_IGNORES, error: result.error };
        }
        occurrences.push(...result.occurrences);
      }
    }
  }
  return {
    occurrences,
    variables,
    ignore: { file: ignoreFile, lines: sortedLines(ignoredLines) },
  };
}

function attribute(element: ElementNode, name: string): AttributeNode | undefined {
  return element.props.find(
    (p): p is AttributeNode => p.type === NodeTypes.ATTRIBUTE && p.name === name,
  );
}

function scanStyleBlock(
  source: string,
  file: string,
  block: ElementNode,
  options: ScanVueOptions,
): ScanResult {
  const { tokenSource, tailwind, theme } = options;
  if (attribute(block, 'src') !== undefined)
    return { occurrences: [], variables: [], ignore: NO_IGNORES };
  const lang = (attribute(block, 'lang')?.value?.content ?? '').toLowerCase();
  const syntax = STYLE_LANGS[lang];
  if (syntax === undefined) return { occurrences: [], variables: [], ignore: NO_IGNORES };

  const content = block.children[0];
  if (content === undefined) return { occurrences: [], variables: [], ignore: NO_IGNORES };
  const start = content.loc.start;
  const end = block.children.at(-1)?.loc.end ?? content.loc.end;
  return scanCss(source.slice(start.offset, end.offset), file, {
    syntax,
    lineOffset: start.line - 1,
    columnOffset: start.column - 1,
    ...(tokenSource === undefined ? {} : { tokenSource }),
    ...(tailwind === undefined ? {} : { tailwind }),
    ...(theme === undefined ? {} : { theme }),
  });
}

type TemplateNode = TemplateChildNode | RootNode['children'][number];

/**
 * Every node under `children`, depth first, in document order. A loop with
 * its own stack, not recursion: a template nested 10,000 deep overflowed
 * the call stack and stopped the whole run (G4-16, finding 4).
 */
function* nodes(children: readonly TemplateNode[]): Generator<TemplateNode> {
  const stack: TemplateNode[] = [];
  for (let i = children.length - 1; i >= 0; i -= 1) {
    const child = children[i];
    if (child !== undefined) stack.push(child);
  }
  for (let node = stack.pop(); node !== undefined; node = stack.pop()) {
    yield node;
    if (node.type === NodeTypes.ELEMENT) {
      // A loop, not push(...children): spreading 200,000 siblings overflows too.
      for (let i = node.children.length - 1; i >= 0; i -= 1) {
        const child = node.children[i];
        if (child !== undefined) stack.push(child);
      }
    }
  }
}

/** All comment nodes, depth first. */
function comments(children: readonly TemplateNode[]): CommentNode[] {
  return [...nodes(children)].filter((n): n is CommentNode => n.type === NodeTypes.COMMENT);
}

/** All static attributes with this name in the template, depth first. */
function attributesNamed(children: TemplateChildNode[], name: string): AttributeNode[] {
  const found: AttributeNode[] = [];
  for (const node of nodes(children)) {
    if (node.type !== NodeTypes.ELEMENT) continue;
    const attr = attribute(node, name);
    if (attr?.value !== undefined) found.push(attr);
  }
  return found;
}

/**
 * Turns an index in `text` into a position in the file, given where
 * `text` starts. Counted from that start, so a long file is not re-read.
 */
function positionsIn(text: string, first: SourcePosition): (index: number) => SourcePosition {
  return (index) => {
    const lines = text.slice(0, index).split('\n');
    const last = lines.length - 1;
    return last === 0
      ? { line: first.line, column: first.column + index }
      : { line: first.line + last, column: (lines[last]?.length ?? 0) + 1 };
  };
}

/** Tailwind classes in a static `class` attribute, with positions in the file. */
function classOccurrences(file: string, attr: AttributeNode, theme?: ProjectTheme): Occurrence[] {
  const value = attr.value;
  if (value === undefined) return [];
  const raw = value.loc.source;
  const quoted = raw.startsWith('"') || raw.startsWith("'");
  const text = quoted ? raw.slice(1, -1) : raw;
  const first = { line: value.loc.start.line, column: value.loc.start.column + (quoted ? 1 : 0) };
  return tailwindOccurrences(text, file, positionsIn(text, first), theme);
}

/** The expressions of bound `:class` and `v-bind:class` attributes, depth first. */
function boundClasses(children: TemplateChildNode[]): SimpleExpressionNode[] {
  const found: SimpleExpressionNode[] = [];
  for (const node of nodes(children)) {
    if (node.type !== NodeTypes.ELEMENT) continue;
    for (const prop of node.props) {
      if (
        prop.type === NodeTypes.DIRECTIVE &&
        prop.name === 'bind' &&
        prop.arg?.type === NodeTypes.SIMPLE_EXPRESSION &&
        prop.arg.content === 'class' &&
        prop.exp?.type === NodeTypes.SIMPLE_EXPRESSION
      ) {
        found.push(prop.exp);
      }
    }
  }
  return found;
}

/**
 * Tailwind classes in the string literals of a bound `:class`, such as
 * `['p-4', on ? 'bg-black' : '']` or `{ 'rounded-lg': x }`. The
 * expression is not run or parsed as JavaScript: only its plain string
 * literals are read. A template literal with `${}` is skipped, because
 * its classes are built at run time.
 */
function boundClassOccurrences(
  file: string,
  exp: SimpleExpressionNode,
  theme?: ProjectTheme,
): Occurrence[] {
  const text = exp.loc.source;
  const at = positionsIn(text, exp.loc.start);
  const occurrences: Occurrence[] = [];
  for (const match of text.matchAll(/'([^'\\\n]*)'|"([^"\\\n]*)"|`([^`\\]*)`/g)) {
    const literal = match[1] ?? match[2] ?? match[3] ?? '';
    if (literal.includes('${')) continue;
    const start = match.index + 1;
    occurrences.push(...tailwindOccurrences(literal, file, (i) => at(start + i), theme));
  }
  return occurrences;
}

/** A style attribute holds declarations only, so wrap them in a rule for PostCSS. */
function scanStyleAttribute(file: string, attr: AttributeNode): ScanResult {
  const value = attr.value;
  if (value === undefined) return { occurrences: [], variables: [], ignore: NO_IGNORES };
  const raw = value.loc.source;
  const quoted = raw.startsWith('"') || raw.startsWith("'");
  const text = quoted ? raw.slice(1, -1) : raw;
  const { line, column } = value.loc.start;
  const wrapper = '*{';
  return scanCss(`${wrapper}${text}}`, file, {
    syntax: 'css',
    lineOffset: line - 1,
    // Column of the first character inside the quotes, minus the wrapper.
    columnOffset: column - 1 + (quoted ? 1 : 0) - wrapper.length,
  });
}
