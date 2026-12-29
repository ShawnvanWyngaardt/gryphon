import { parse as parseCss, type Root } from 'postcss';
import { parse as parseScss } from 'postcss-scss';

/**
 * A project's own Tailwind v4 theme, read from its `@theme` blocks
 * (G4-02b, AC2.5). A class built from one of these names, such as
 * `bg-primary`, is the project's token in use, so it is never reported.
 * Nothing is compiled or run: the CSS is only parsed.
 */

/** The theme namespaces gryphon checks, as in `--color-*` or `--radius-*`. */
export type Namespace = 'color' | 'spacing' | 'radius' | 'text' | 'font';
const NAMESPACES: readonly Namespace[] = ['color', 'spacing', 'radius', 'text', 'font'];

type Names = Record<Namespace, Record<string, string>>;
const emptyNames = (): Names => ({ color: {}, spacing: {}, radius: {}, text: {}, font: {} });

/** What one file says about the theme. */
export interface ThemePart {
  theme: {
    /** Theme names per namespace, with their value as written. */
    names: Names;
    /** Namespaces cleared with `--color-*: initial`: their default classes do not exist. */
    reset: Namespace[];
    /** `--spacing`, when the file changes the step of the spacing scale. */
    spacingStep: string | null;
  };
  /** Custom properties the file defines page-wide (`:root`, `html`), for resolving `var()` in theme values. */
  variables: Record<string, string>;
}

export interface ProjectTheme extends Readonly<ThemePart['theme']> {
  /** Theme values as plain CSS, where they could be resolved. Used for suggested fixes. */
  resolved: Names;
}

export const EMPTY_THEME: ProjectTheme = {
  names: emptyNames(),
  reset: [],
  spacingStep: null,
  resolved: emptyNames(),
};

/** `--text-body` to its namespace and name, or null for other theme variables. */
function themeName(prop: string): { namespace: Namespace; name: string } | null {
  const match = /^--(color|spacing|radius|text|font)-(.+)$/.exec(prop);
  if (match === null) return null;
  const [, namespace, name] = match as unknown as [string, Namespace, string];
  // `--text-xs--line-height` and `--font-weight-bold` belong to other utilities.
  if (name.includes('--') || (namespace === 'font' && name.startsWith('weight-'))) return null;
  return { namespace, name };
}

export function readTheme(source: string, syntax: 'css' | 'scss'): ThemePart {
  const part: ThemePart = {
    theme: { names: emptyNames(), reset: [], spacingStep: null },
    variables: {},
  };
  let root: Root;
  try {
    root = syntax === 'scss' ? parseScss(source) : parseCss(source);
  } catch {
    // The scanner reports the parse error for this file.
    return part;
  }
  root.walkDecls((decl) => {
    if (!decl.prop.startsWith('--')) return;
    const value = decl.value.trim();
    const parent = decl.parent;
    // Every @theme option counts here, `reference` too: Tailwind writes no
    // variables for it, but still makes its classes, so class fixes hold.
    const inTheme =
      parent?.type === 'atrule' && (parent as { name?: string }).name?.toLowerCase() === 'theme';
    if (!inTheme) {
      // Only page-wide values: a value under `.dark` or in a media query
      // holds for part of the page (found dogfooding shadcn-vue).
      const pageWide =
        parent?.type === 'rule' &&
        parent.parent?.type === 'root' &&
        (parent as { selectors?: string[] }).selectors?.some((s) =>
          /^(:root|html)$/i.test(s.trim()),
        ) === true;
      if (pageWide) part.variables[decl.prop] = value;
      return;
    }
    if (value === 'initial') {
      const cleared = decl.prop === '--*' ? NAMESPACES : [/^--(\w+)-\*$/.exec(decl.prop)?.[1]];
      for (const namespace of cleared) {
        if (
          NAMESPACES.includes(namespace as Namespace) &&
          !part.theme.reset.includes(namespace as Namespace)
        )
          part.theme.reset.push(namespace as Namespace);
      }
      return;
    }
    if (decl.prop === '--spacing') {
      part.theme.spacingStep = value;
      return;
    }
    const named = themeName(decl.prop);
    if (named !== null) part.theme.names[named.namespace][named.name] = value;
  });
  return part;
}

/**
 * Combines the theme from every file. Later files win, as later CSS does.
 * A value of exactly `var(--x)` is resolved once, from custom properties
 * in any file; anything else that is not plain CSS is left unresolved.
 */
export function mergeThemes(parts: readonly ThemePart[]): ProjectTheme {
  const names = emptyNames();
  const reset: Namespace[] = [];
  let spacingStep: string | null = null;
  const variables: Record<string, string> = {};
  for (const { theme, variables: vars } of parts) {
    for (const namespace of NAMESPACES) Object.assign(names[namespace], theme.names[namespace]);
    for (const namespace of theme.reset) if (!reset.includes(namespace)) reset.push(namespace);
    spacingStep = theme.spacingStep ?? spacingStep;
    Object.assign(variables, vars);
  }
  const plain = (value: string): string | null => {
    const reference = /^var\((--[\w-]+)\)$/.exec(value);
    const resolved = reference === null ? value : (variables[reference[1] ?? ''] ?? null);
    return resolved === null || /\b(var|calc|env)\(/i.test(resolved) ? null : resolved;
  };
  const resolved = emptyNames();
  for (const namespace of NAMESPACES) {
    for (const [name, value] of Object.entries(names[namespace])) {
      const css = plain(value);
      if (css !== null) resolved[namespace][name] = css;
    }
  }
  return { names, reset, spacingStep, resolved };
}
