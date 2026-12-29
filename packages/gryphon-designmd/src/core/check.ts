import { createFixer, type FixNaming } from './fixes.js';
import { createMatcher, ungovernedCategories } from './matcher/match.js';
import { buildReport } from './report.js';
import { scanCss, type ScanResult } from './scanner/css.js';
import { isSuppressed } from './scanner/ignore.js';
import { EMPTY_THEME, mergeThemes, readTheme } from './scanner/tailwind-project.js';
import { usesTailwind } from './scanner/tailwind.js';
import { scanVue } from './scanner/vue.js';
import type {
  Category,
  CssVariable,
  Finding,
  Notice,
  Report,
  RuleId,
  SkippedFile,
  TokenSet,
} from './types.js';

/**
 * The whole check on files held in memory (G4-11a): scan, judge, fix,
 * count. The CLI reads files from disk and the playground takes them
 * from text areas; both call this, so they give the same findings
 * (AC7.1, ADR 0002). No file system, so it runs in the browser too.
 */

export type RuleSetting = 'error' | 'warning' | 'off';

export interface CheckOptions {
  /** px per rem and em. Default 16. */
  rootPx?: number;
  /** Severity per rule, or "off" (AC2.7). */
  rules?: Partial<Record<RuleId, RuleSetting>>;
  /** How fixes name variables (AC3.3). Default "project". */
  fixNaming?: FixNaming;
  /** Check Tailwind classes. Without it, detected from the files (G4-02a). */
  tailwind?: boolean;
  /** Whether a file holds the project's tokens (D3). Without it, judged by its content. */
  isTokenSource?: (path: string) => boolean;
}

export interface CheckInput {
  /** The DESIGN.md path, as shown in notices. */
  designPath: string;
  tokens: TokenSet;
  files: readonly { path: string; text: string }[];
  /**
   * Other project files, read only for what they tell about the project:
   * token variables, the Tailwind @theme, and whether Tailwind is used.
   * Never judged or counted. The Action passes the files a pull request
   * does not touch, so its fixes match the CLI's (PR 69).
   */
  contextFiles?: readonly { path: string; text: string }[];
  toolVersion: string;
  options?: CheckOptions;
}

const NOTICE: Record<Category, string> = {
  color: 'colour tokens, so colours were not checked.',
  fontFamily: 'font family tokens, so font families were not checked.',
  fontSize: 'font size tokens, so font sizes were not checked.',
  spacing: 'spacing tokens, so spacing was not checked.',
  radius: 'radius tokens, so radius was not checked.',
};

const syntaxOf = (path: string): 'css' | 'scss' => (path.endsWith('.scss') ? 'scss' : 'css');

/** The largest file checked, in characters: about 1 MB. */
const MAX_FILE_CHARS = 1024 * 1024;

export function check(input: CheckInput): Report {
  const { designPath, tokens, files } = input;
  const contextFiles = input.contextFiles ?? [];
  // With context files, scan in path order, as the CLI does for a whole
  // project, so the variables, and so the fixes, come out the same.
  const all =
    contextFiles.length === 0
      ? files
      : [...files, ...contextFiles].sort((a, b) =>
          a.path < b.path ? -1 : a.path > b.path ? 1 : 0,
        );
  // Files over 1 MB are not read at all, so a pull request cannot slow its
  // own check for minutes: Vue's parser took 4.8 s on a 0.8 MB template
  // nested 77,000 deep, and grows faster than the size (G4-16, finding 5).
  const tooBig = all.filter((f) => f.text.length > MAX_FILE_CHARS);
  const project = tooBig.length === 0 ? all : all.filter((f) => f.text.length <= MAX_FILE_CHARS);
  const options = input.options ?? {};
  const matcherOptions = options.rootPx === undefined ? {} : { rootPx: options.rootPx };
  const notices: Notice[] = [];

  // Decision D2: a category without tokens is not governed by DESIGN.md.
  for (const category of ungovernedCategories(tokens, matcherOptions)) {
    notices.push({
      kind: 'category-not-checked',
      category,
      message: `${designPath} defines no ${NOTICE[category]}`,
    });
  }
  const match = createMatcher(tokens, matcherOptions);

  // Class attributes are read only in Tailwind projects: elsewhere `p-4`
  // may be a Bootstrap or home-made class with another value (G4-02a).
  const tailwind = options.tailwind ?? project.some((f) => usesTailwind(f.text));
  // The project's @theme, from its CSS and SCSS files (G4-02b).
  const theme = tailwind
    ? mergeThemes(
        project
          .filter((f) => !f.path.endsWith('.vue'))
          .map((f) => readTheme(f.text, syntaxOf(f.path))),
      )
    : EMPTY_THEME;

  // Pass 1: scan every file, so all token file variables are known
  // before any fix is suggested (G4-05).
  const scanned: { path: string; result: ScanResult }[] = [];
  const variables: CssVariable[] = [];
  const checked = new Set(files);
  const skipped: SkippedFile[] = tooBig
    .filter((f) => checked.has(f))
    .map((f) => ({
      file: f.path,
      reason: `larger than 1 MB (${(f.text.length / MAX_FILE_CHARS).toFixed(1)} MB), so not checked`,
    }));
  for (const file of project) {
    const { path, text } = file;
    const tokenSource =
      options.isTokenSource === undefined ? {} : { tokenSource: options.isTokenSource(path) };
    const result = path.endsWith('.vue')
      ? scanVue(text, path, { ...tokenSource, tailwind, theme })
      : scanCss(text, path, { syntax: syntaxOf(path), ...tokenSource, tailwind, theme });
    // A context file only lends its variables: its findings and parse
    // errors belong to the run that checks it.
    if (result.error !== undefined) {
      if (checked.has(file)) skipped.push({ file: path, reason: result.error });
      continue;
    }
    variables.push(...result.variables);
    if (checked.has(file)) scanned.push({ path, result });
  }

  // Too big and unparsable files, in one order.
  skipped.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));

  // Pass 2: judge each value and suggest a fix (AC3.3).
  const naming = options.fixNaming ?? 'project';
  const fixer = createFixer(variables, { ...matcherOptions, naming, theme });
  const findings: Finding[] = [];
  let suppressed = 0;
  // A token's value used raw, with no variable to use instead: one notice
  // per token, not one warning per line (Shawn, review of PR 34).
  const unfixable = new Map<string, { value: string; count: number; files: Set<string> }>();
  for (const { path, result } of scanned) {
    for (const occurrence of result.occurrences) {
      const finding = match(occurrence);
      if (finding === null) continue;
      // Per-rule severity; "off" drops the finding (AC2.7).
      const setting = options.rules?.[finding.rule];
      if (setting === 'off') continue;
      // Ignore comments (G4-03): counted, never hidden silently (AC2.6).
      if (isSuppressed(result.ignore, finding.line)) {
        suppressed += 1;
        continue;
      }
      const suggestion = fixer(finding);
      if (naming === 'project' && suggestion === null && finding.rule === 'raw-token-value') {
        const token = finding.nearest ?? { path: '', value: '' };
        const entry = unfixable.get(token.path) ?? {
          value: token.value,
          count: 0,
          files: new Set(),
        };
        entry.count += 1;
        entry.files.add(path);
        unfixable.set(token.path, entry);
        continue;
      }
      const judged: Finding = { ...finding, fix: suggestion?.text ?? null };
      if (suggestion?.scope != null) {
        judged.message += ` The variable is defined only inside ${suggestion.scope}.`;
      }
      findings.push(setting === undefined ? judged : { ...judged, severity: setting });
    }
  }
  for (const [path, { value, count, files: where }] of unfixable) {
    // The verb agrees with the values, not the files: "2 values in 1 file equal".
    const values = count === 1 ? '1 value' : `${count} values`;
    const inFiles = `${where.size} ${where.size === 1 ? 'file' : 'files'} ${count === 1 ? 'equals' : 'equal'}`;
    notices.push({
      kind: 'no-variable',
      token: path,
      value,
      count,
      files: where.size,
      message: `${values} in ${inFiles} ${path} (${value}), but no CSS variable in your token files has that value. They are not listed one by one: define a variable for it to get a fix on each line.`,
    });
  }

  return buildReport({
    toolVersion: input.toolVersion,
    designFile: designPath,
    filesScanned: files.length,
    findings,
    suppressed,
    skipped,
    notices,
  });
}
