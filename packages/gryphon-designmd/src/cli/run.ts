import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import pkg from '../../package.json' with { type: 'json' };
import { check as checkFiles, parseDesignMd } from '../core/index.js';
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
Without paths, checks the current folder. With paths inside it, checks
only those, but reads the other files for their token variables, so
fixes are the same. Checks ${EXTENSIONS.join(', ')} files.

Options:
  --design <path>       DESIGN.md to read (default: ./DESIGN.md, or "design" in the config)
  --config <path>       Config file (default: ./gryphon.config.json, if it exists)
  --format text|json|github
                        Output format (default: text). github writes
                        annotations for GitHub Actions.
  --max-warnings <n>    Fail when there are more than n warnings
  -h, --help            Show this help
  -v, --version         Show the version

Exit codes: 0 no errors (or no files to check), 1 errors (or too many
warnings), 2 could not run (such as a path that does not exist).
`;

class UsageError extends Error {}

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

/** True when `path` is `cwd` or a path below it. */
function inside(cwd: string, path: string): boolean {
  const rel = relative(cwd, resolve(cwd, path));
  return !isAbsolute(rel) && rel.split(/[\\/]/)[0] !== '..';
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

  // A path that does not exist is a typo, not an empty result: exit 2,
  // so a CI job with a wrong path fails instead of passing (review of PR 70).
  const missing = paths.filter((path) => !existsSync(resolve(io.cwd, path)));
  if (missing.length > 0) {
    for (const path of missing) {
      io.stderr.write(
        `Could not find ${path}. Check the path, or run gryphon in your project root.\n`,
      );
    }
    return EXIT.failed;
  }

  // DESIGN.md problems stop the run with exit code 2 (AC5.3).
  // The config file is read before DESIGN.md, because it can name it (AC2.7).
  const loaded = loadConfig(io.cwd, values.config);
  if (!loaded.ok) {
    io.stderr.write(`${loaded.error}\n`);
    return EXIT.failed;
  }
  const config: Config = loaded.config;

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

  const inScope = (file: string): boolean =>
    (config.include === undefined || matchesAny(config.include, file)) &&
    !matchesAny(config.exclude ?? [], file);
  const found = findFiles(io.cwd, paths);
  const files = found.files.filter(inScope);
  // Links that leave the project are not read (G4-16): say so, by name only.
  for (const link of found.outside.filter(inScope)) {
    const message = `Not checked: ${link} links outside the project.`;
    if (values.format === 'github')
      io.stdout.write(`::notice title=gryphon::${escapeData(message)}\n`);
    else io.stderr.write(`${message}\n`);
  }
  // With paths, only those are checked, but the rest of the project, as a
  // run without paths finds it, is read for its token variables and
  // Tailwind theme. So the fixes are the same as for the whole project.
  // The Action relies on this on pull requests (PRs 70 and 71). A path
  // outside the current folder belongs to another project: no context.
  const checked = new Set(files);
  const contextFiles =
    paths.length > 0 && paths.every((path) => inside(io.cwd, path))
      ? findFiles(io.cwd, [])
          .files.filter(inScope)
          .filter((file) => !checked.has(file))
      : [];
  const readText = (file: string) => ({
    path: file,
    text: readFileSync(resolve(io.cwd, file), 'utf8'),
  });
  // The check itself is in core, shared with the playground (G4-11a).
  // Here: reading files, and what only the CLI knows about the project.
  const { tokenSources } = config;
  // The config can say yes or no to Tailwind (review of PR 42); else a
  // package.json that lists it counts, and core looks at the files too.
  const tailwind = config.tailwind ?? (dependsOnTailwind(io.cwd) ? true : undefined);
  const report = checkFiles({
    designPath,
    tokens: parsed.tokens,
    files: files.map(readText),
    contextFiles: contextFiles.map(readText),
    toolVersion: pkg.version,
    options: {
      ...(config.rootPx === undefined ? {} : { rootPx: config.rootPx }),
      ...(config.rules === undefined ? {} : { rules: config.rules }),
      ...(config.fixNaming === undefined ? {} : { fixNaming: config.fixNaming }),
      ...(tailwind === undefined ? {} : { tailwind }),
      // With tokenSources in the config, exactly those files hold tokens (D3).
      ...(tokenSources === undefined
        ? {}
        : { isTokenSource: (file: string) => matchesAny(tokenSources, file) }),
    },
  });
  // No files is not an error, but "No problems found in 0 files" would
  // read like a pass. Say plainly that nothing was checked (review of PR 70).
  if (files.length === 0) {
    const message = `Nothing to check: found no CSS, SCSS or Vue files in ${paths.length > 0 ? 'the paths given' : 'this folder'}.`;
    if (values.format === 'json') {
      io.stderr.write(`${message}\n`);
      io.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    } else if (values.format === 'github') {
      io.stdout.write(`::notice title=gryphon::${escapeData(message)}\n`);
    } else {
      io.stdout.write(`${message}\n`);
    }
    return EXIT.ok;
  }

  // Notices go to stderr; with --format github they are ::notice lines instead.
  if (values.format !== 'github') {
    for (const notice of report.notices) io.stderr.write(`${notice.message}\n`);
  }

  if (values.format === 'json') {
    io.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else if (values.format === 'github') {
    io.stdout.write(formatGithub(report));
  } else {
    const useColor = io.stdout.isTTY === true && (io.env['NO_COLOR'] ?? '') === '';
    io.stdout.write(
      formatText(report, useColor ? ansiStyle : plainStyle, {
        partial: report.notices.some((n) => n.kind === 'category-not-checked'),
      }),
    );
  }

  const { errors, warnings } = report.summary;
  return errors > 0 || warnings > maxWarnings ? EXIT.problems : EXIT.ok;
}
