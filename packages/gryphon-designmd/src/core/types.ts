/**
 * Core types shared by the parser, scanners, matcher, CLI, Action and
 * playground. The JSON report (`Report`) is a public contract: any
 * change to it needs a new schema version (docs/SPEC.md AC5.5).
 */

/** The kinds of value we check (SPEC FR2). */
export type Category = 'color' | 'fontFamily' | 'fontSize' | 'spacing' | 'radius';

/** A 1-based line and column in a source file. */
export interface SourcePosition {
  line: number;
  column: number;
}

/** One value from the DESIGN.md front matter. */
export interface Token {
  /** Dotted path, for example `colors.primary` or `typography.body-md.fontSize`. */
  path: string;
  category: Category;
  /** The value exactly as written in DESIGN.md. */
  value: string;
  /** Where the value sits in DESIGN.md (AC1.8). */
  position: SourcePosition;
}

/** Everything the checker needs from a DESIGN.md. */
export interface TokenSet {
  /** The `version` field, for example `alpha`, if present. */
  specVersion: string | undefined;
  /** The `name` field, if present. */
  name: string | undefined;
  tokens: Token[];
}

/** A hard-coded value found by a scanner, before it is judged. */
export interface Occurrence extends SourcePosition {
  file: string;
  /** The CSS property, for example `padding-left`, or `class` for Tailwind. */
  property: string;
  value: string;
  category: Category;
  /**
   * For a Tailwind class: the CSS value it stands for, such as `1rem` for
   * `p-4` (G4-02a). The matcher judges this value. It is not part of the
   * report: `value` keeps the class as written.
   */
  resolved?: string;
}

/** A custom property defined in a token file, such as `--space-2: 8px` (G4-05). */
export interface CssVariable {
  name: string;
  /** The value as written, trimmed. */
  value: string;
  /** The selector of the rule that defines it, such as `:root` or `.coord`. `var()` works only inside it. */
  scope: string;
}

export type RuleId = 'off-token' | 'raw-token-value';

export type Severity = 'error' | 'warning';

export interface NearestToken {
  path: string;
  value: string;
  /** OKLab distance for colours, px difference for sizes, 0 for exact matches (ADR 0005). */
  distance: number;
}

/** One reported problem. */
export interface Finding extends Occurrence {
  rule: RuleId;
  severity: Severity;
  /** `null` when no token of this category exists at all. */
  nearest: NearestToken | null;
  /** The suggested replacement, as text. Never applied automatically. */
  fix: string | null;
  message: string;
  /**
   * True when the comparison involved an `em` value. We measure em as if
   * the parent font size were the root size, which a static checker
   * cannot know for sure (review of PR 10).
   */
  approximate: boolean;
}

/** A file that could not be scanned (AC2.8). */
export interface SkippedFile {
  file: string;
  reason: string;
}

export interface ReportSummary {
  files: number;
  errors: number;
  warnings: number;
  /** Findings hidden by ignore comments (AC2.6). */
  suppressed: number;
  skipped: number;
}

/**
 * Something the reader should know that is not a finding (G4-08a):
 * - `category-not-checked`: DESIGN.md has no tokens for a category, so
 *   it was not checked (decision D2).
 * - `no-variable`: values equal to a token were found, but no CSS
 *   variable or theme name has that value, so they are counted here
 *   instead of listed one by one (G4-05, review of PR 34).
 * `message` is the same text the CLI prints on stderr.
 */
export type Notice =
  | { kind: 'category-not-checked'; category: Category; message: string }
  | {
      kind: 'no-variable';
      /** The token path, such as `typography.body.fontSize`. */
      token: string;
      value: string;
      /** How many values. */
      count: number;
      /** In how many files. */
      files: number;
      message: string;
    };

/** The full result of one run. Printed as JSON by `--format json`. */
export interface Report {
  schemaVersion: 1;
  tool: { name: 'gryphon-designmd'; version: string };
  designFile: string;
  summary: ReportSummary;
  findings: Finding[];
  skipped: SkippedFile[];
  notices: Notice[];
}
