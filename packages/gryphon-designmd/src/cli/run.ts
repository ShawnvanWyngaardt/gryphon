import { readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import pkg from '../../package.json' with { type: 'json' };
import {
  buildReport,
  createFixer,
  createMatcher,
  parseDesignMd,
  scanCss,
  scanVue,
  ungovernedCategories,
  isSuppressed,
  usesTailwind,
  EMPTY_THEME,
  mergeThemes,
  readTheme,
  type Category,
  type CssVariable,
  type Finding,
  type Notice,
  type ScanResult,
  type SkippedFile,
} from '../core/index.js';
import { loadConfig, type Config } from './config.js';
import { EXTENSIONS, findFiles } from './files.js';
import { ansiStyle, formatText, plainStyle } from './format.js';
import { escapeData, escapeProperty, formatGithub } from './github.js';
import { matchesAny } from './glob.js';

export interface Io {
  cwd: string;
  env: Record<string, string | undefined>;
  stdout: { write(text: string): unknown; isTTY?: boolean };
  stderr: { write(text: string): unknown };
}

/** Exit codes (AC5.3). */
export const EXIT = { ok: 0, problems: 1, failed: 2 } as const;

const HELP = `Usage: gryphon check [paths...] [options]

Checks CSS, SCSS and Vue files against the design tokens in DESIGN.md.
Without paths, checks the current folder. Checks ${EXTENSIONS.join(', ')} files.

Options:
  --design <path>       DESIGN.md to read (default: ./DESIGN.md, or "design" in the config)
  --config <path>       Config file (default: ./gryphon.config.json, if it exists)
  --format text|json|github
                        Output format (default: text). github writes
                        annotations for GitHub Actions.
  --max-warnings <n>    Fail when there are more than n warnings
  -h, --help            Show this help
  -v, --version         Show the version

Exit codes: 0 no errors, 1 errors (or too many warnings), 2 could not run.
`;

class UsageError extends Error {}

const NOTICE: Record<Category, string> = {
  color: 'colour tokens, so colours were not checked.',
  fontFamily: 'font family tokens, so font families were not checked.',
  fontSize: 'font size tokens, so font sizes were not checked.',
  spacing: 'spacing tokens, so spacing was not checked.',
  radius: 'radius tokens, so radius was not checked.',
};

/**
 * A file next to `path` whose name differs only in letter case, such as
 * `design.md` for `DESIGN.md` (G4-24). Only case-sensitive file systems,
 * such as Linux, get here: elsewhere the read itself succeeds.
 */
function otherCase(cwd: string, path: string): string | undefined {
  const dir = dirname(path);
  const name = basename(path);
  let entries: string[];
  try {
    entries = readdirSync(resolve(cwd, dir));
  } catch {
    return undefined;
  }
  const found = entries.find((e) => e !== name && e.toLowerCase() === name.toLowerCase());
  if (found === undefined) return undefined;
  return dir === '.' ? found : `${dir}/${found}`;
}

/** True when package.json in `cwd` lists Tailwind. It is read as JSON, never run. */
function dependsOnTailwind(cwd: string): boolean {
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(resolve(cwd, 'package.json'), 'utf8'));
  } catch {
    return false;
  }
  if (typeof data !== 'object' || data === null) return false;
  const record = data as Record<string, unknown>;
  return ['dependencies', 'devDependencies', 'peerDependencies'].some((field) => {
    const deps = record[field];
    return (
      typeof deps === 'object' &&
      deps !== null &&
      Object.keys(deps).some((name) => name === 'tailwindcss' || name.startsWith('@tailwindcss/'))
    );
  });
}

/** The whole CLI as a function, so it can be tested without a process. */
export async function run(argv: readonly string[], io: Io): Promise<number> {
  try {
    return await check(argv, io);
  } catch (error) {
    if (error instanceof UsageError || isParseArgsError(error)) {
      io.stderr.write(`Error: ${(error as Error).message}\nRun gryphon --help for usage.\n`);
      return EXIT.failed;
    }
    throw error;
  }
}

function isParseArgsError(error: unknown): boolean {
  return (
    error instanceof TypeError &&
    String((error as { code?: unknown }).code).startsWith('ERR_PARSE_ARGS')
  );
}

async function check(argv: readonly string[], io: Io): Promise<number> {
  const { values, positionals } = parseArgs({
    args: [...argv],
    allowPositionals: true,
    strict: true,
    options: {
      design: { type: 'string' },
      config: { type: 'string' },
      format: { type: 'string', default: 'text' },
      'max-warnings': { type: 'string' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
    },
  });

  if (values.help === true) {
    io.stdout.write(HELP);
    return EXIT.ok;
  }
  if (values.version === true) {
    io.stdout.write(`${pkg.version}\n`);
    return EXIT.ok;
  }
  const [command, ...paths] = positionals;
  if (command !== 'check')
    throw new UsageError(
      command === undefined ? 'Missing command.' : `Unknown command "${command}".`,
    );
  if (values.format !== 'text' && values.format !== 'json' && values.format !== 'github') {
    throw new UsageError(`--format must be text, json or github, not "${values.format}".`);
  }
  const maxWarningsText = values['max-warnings'];
  const maxWarnings = maxWarningsText === undefined ? Infinity : Number(maxWarningsText);
  if (!Number.isInteger(maxWarnings) && maxWarnings !== Infinity) {
    throw new UsageError(`--max-warnings must be a whole number, not "${maxWarningsText ?? ''}".`);
  }

  // DESIGN.md problems stop the run with exit code 2 (AC5.3).
  // The config file is read before DESIGN.md, because it can name it (AC2.7).
  const loaded = loadConfig(io.cwd, values.config);
  if (!loaded.ok) {
    io.stderr.write(`${loaded.error}\n`);
    return EXIT.failed;
  }
  const config: Config = loaded.config;
  const matcherOptions = config.rootPx === undefined ? {} : { rootPx: config.rootPx };

  const designPath = values.design ?? config.design ?? 'DESIGN.md';
  let designText: string;
  try {
    designText = readFileSync(resolve(io.cwd, designPath), 'utf8');
  } catch {
    const other = otherCase(io.cwd, designPath);
    io.stderr.write(
      other === undefined
        ? `Could not read DESIGN.md at ${designPath}. Run gryphon in your project root, or pass --design <path>.\n`
        : `Could not read DESIGN.md at ${designPath}. Found ${other}: pass --design ${other}, or set "design" in gryphon.config.json.\n`,
    );
    return EXIT.failed;
  }
  const parsed = parseDesignMd(designText);
  if (!parsed.ok) {
    const at = parsed.error.position;
    io.stderr.write(
      `${designPath}${at === undefined ? '' : `:${at.line}:${at.column}`}: ${parsed.error.message}\n`,
    );
    return EXIT.failed;
  }
  for (const warning of parsed.warnings) {
    const { line, column } = warning.position;
    if (values.format === 'github') {
      io.stdout.write(
        `::warning file=${escapeProperty(designPath)},line=${line},col=${column},title=gryphon DESIGN.md::${escapeData(warning.message)}\n`,
      );
    } else {
      io.stderr.write(`${designPath}:${line}:${column}: warning: ${warning.message}\n`);
    }
  }

  // Decision D2: a category without tokens is not governed by DESIGN.md.
  // Each notice goes to stderr and into the JSON report (G4-08a).
  const notices: Notice[] = [];
  const notify = (notice: Notice): void => {
    notices.push(notice);
    // With --format github, notices are written as ::notice lines instead.
    if (values.format !== 'github') io.stderr.write(`${notice.message}\n`);
  };
  const skippedCategories = ungovernedCategories(parsed.tokens, matcherOptions);
  for (const category of skippedCategories) {
    notify({
      kind: 'category-not-checked',
      category,
      message: `${designPath} defines no ${NOTICE[category]}`,
    });
  }
  const match = createMatcher(parsed.tokens, matcherOptions);
  const files = findFiles(io.cwd, paths).filter(
    (file) =>
      (config.include === undefined || matchesAny(config.include, file)) &&
      !matchesAny(config.exclude ?? [], file),
  );
  const findings: Finding[] = [];
  const skipped: SkippedFile[] = [];
  let suppressed = 0;
  // Pass 1: scan every file, so all token file variables are known
  // before any fix is suggested (G4-05).
  const scanned: { file: string; result: ScanResult }[] = [];
  const variables: CssVariable[] = [];
  const sources = files.map((file) => ({
    file,
    source: readFileSync(resolve(io.cwd, file), 'utf8'),
  }));
  // Class attributes are read only in Tailwind projects: elsewhere `p-4`
  // may be a Bootstrap or home-made class with another value (G4-02a).
  // The config can say yes or no when detection gets it wrong (review of PR 42).
  const tailwind =
    config.tailwind ??
    (dependsOnTailwind(io.cwd) || sources.some(({ source }) => usesTailwind(source)));
  // The project's @theme, from its CSS and SCSS files (G4-02b). Theme
  // names are its tokens in class form, and give class fixes.
  const theme = tailwind
    ? mergeThemes(
        sources
          .filter(({ file }) => !file.endsWith('.vue'))
          .map(({ file, source }) => readTheme(source, file.endsWith('.scss') ? 'scss' : 'css')),
      )
    : EMPTY_THEME;
  for (const { file, source } of sources) {
    // With tokenSources in the config, exactly those files hold tokens (D3).
    const tokenSource =
      config.tokenSources === undefined
        ? {}
        : { tokenSource: matchesAny(config.tokenSources, file) };
    const result = file.endsWith('.vue')
      ? scanVue(source, file, { ...tokenSource, tailwind, theme })
      : scanCss(source, file, {
          syntax: file.endsWith('.scss') ? 'scss' : 'css',
          ...tokenSource,
          tailwind,
          theme,
        });
    if (result.error !== undefined) {
      skipped.push({ file, reason: result.error });
      continue;
    }
    scanned.push({ file, result });
    variables.push(...result.variables);
  }

  // Pass 2: judge each value and suggest a fix (AC3.3).
  const naming = config.fixNaming ?? 'project';
  const fixer = createFixer(variables, { ...matcherOptions, naming, theme });
  // A token's value used raw, with no variable to use instead: one notice
  // per token, not one warning per line (Shawn, review of PR 34).
  const unfixable = new Map<string, { value: string; count: number; files: Set<string> }>();
  for (const { file, result } of scanned) {
    for (const occurrence of result.occurrences) {
      const finding = match(occurrence);
      if (finding === null) continue;
      // Per-rule severity from the config; "off" drops the finding (AC2.7).
      const setting = config.rules?.[finding.rule];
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
        entry.files.add(file);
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
    notify({
      kind: 'no-variable',
      token: path,
      value,
      count,
      files: where.size,
      message: `${values} in ${inFiles} ${path} (${value}), but no CSS variable in your token files has that value. They are not listed one by one: define a variable for it to get a fix on each line.`,
    });
  }

  const report = buildReport({
    toolVersion: pkg.version,
    designFile: designPath,
    filesScanned: files.length,
    findings,
    suppressed,
    skipped,
    notices,
  });

  if (values.format === 'json') {
    io.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else if (values.format === 'github') {
    io.stdout.write(formatGithub(report));
  } else {
    const useColor = io.stdout.isTTY === true && (io.env['NO_COLOR'] ?? '') === '';
    io.stdout.write(
      formatText(report, useColor ? ansiStyle : plainStyle, {
        partial: skippedCategories.length > 0,
      }),
    );
  }

  const { errors, warnings } = report.summary;
  return errors > 0 || warnings > maxWarnings ? EXIT.problems : EXIT.ok;
}
