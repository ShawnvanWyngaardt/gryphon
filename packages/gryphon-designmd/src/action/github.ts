import type { Report } from '../core/index.js';
import { EXTENSIONS } from '../cli/files.js';

/**
 * The GitHub side of the Action (G4-08b, FR6), kept free of I/O so it
 * can be tested: inputs, workflow commands and the job summary. No
 * `@actions/*` libraries (ADR 0006): these are small, documented formats.
 */

export interface Inputs {
  design: string | undefined;
  config: string | undefined;
  scope: 'changed' | 'all';
  failOn: 'error' | 'never';
  /** Post or update one pull request comment (G4-09, AC6.3). */
  comment: boolean;
  token: string;
}

type Env = Record<string, string | undefined>;

/** GitHub passes each input as `INPUT_<NAME>`, upper case, hyphens kept. */
const input = (env: Env, name: string): string | undefined => {
  const value = env[`INPUT_${name.toUpperCase()}`]?.trim();
  return value === undefined || value === '' ? undefined : value;
};

/** Reads the inputs. None is required (AC6.1). */
export function readInputs(env: Env): { ok: true; inputs: Inputs } | { ok: false; error: string } {
  const scope = input(env, 'scope') ?? 'changed';
  if (scope !== 'changed' && scope !== 'all') {
    return { ok: false, error: `Input "scope" must be "changed" or "all", not "${scope}".` };
  }
  const failOn = input(env, 'fail-on') ?? 'error';
  if (failOn !== 'error' && failOn !== 'never') {
    return { ok: false, error: `Input "fail-on" must be "error" or "never", not "${failOn}".` };
  }
  const comment = input(env, 'comment') ?? 'true';
  if (comment !== 'true' && comment !== 'false') {
    return { ok: false, error: `Input "comment" must be "true" or "false", not "${comment}".` };
  }
  return {
    ok: true,
    inputs: {
      design: input(env, 'design'),
      config: input(env, 'config'),
      scope,
      failOn,
      comment: comment === 'true',
      token: input(env, 'token') ?? '',
    },
  };
}

/** Marks the Action's own comment, so later runs update it instead of adding one (AC6.3). */
export const COMMENT_MARKER = '<!-- gryphon-designmd -->';

/** GitHub refuses comments over 65,536 characters. */
const MAX_COMMENT = 60_000;

/** The pull request comment: the marker, then the same Markdown as the job summary. */
export function commentBody(markdown: string): string {
  const text =
    markdown.length <= MAX_COMMENT
      ? markdown
      : `${markdown.slice(0, MAX_COMMENT)}\n\nThe rest is cut off here. The job summary has it all.\n`;
  return `${COMMENT_MARKER}\n${text}`;
}

// Shared with `gryphon check --format github`.
export { annotations, escapeData, escapeProperty } from '../cli/github.js';

/** The files a pull request adds or changes that gryphon can check (AC6.2). */
export function changedFiles(files: readonly { filename: string; status: string }[]): string[] {
  return files
    .filter((f) => f.status !== 'removed' && EXTENSIONS.some((ext) => f.filename.endsWith(ext)))
    .map((f) => f.filename)
    .sort();
}

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;
const ZWSP = '\u200b';

/**
 * Text from the project (values, notices, parse errors), made plain text
 * in GitHub Markdown: the bot posts it, so it must not ping people, add
 * links, images or HTML, or link an issue (G4-16, finding 3). Markdown
 * characters get a backslash; a zero-width space breaks mentions, bare
 * links and issue numbers. Safe in a table cell.
 */
const text = (value: string): string =>
  value
    .replace(/\r?\n/g, ' ')
    .replace(/[\\`*_{}[\]<>!|~]/g, (c) => `\\${c}`)
    .replace(/@/g, `@${ZWSP}`)
    .replace(/#(?=\d+\b)/g, `#${ZWSP}`)
    .replace(/:\/\//g, `:${ZWSP}//`)
    .replace(/\b(www)\./gi, `$1${ZWSP}.`);

/** A code span that holds any text, backticks included. Safe in a table cell. */
const code = (value: string): string => {
  const flat = value.replace(/\r?\n/g, ' ').replace(/\|/g, '\\|');
  const longest = Math.max(0, ...(flat.match(/`+/g) ?? []).map((run) => run.length));
  const fence = '`'.repeat(longest + 1);
  return longest === 0 ? `${fence}${flat}${fence}` : `${fence} ${flat} ${fence}`;
};
const MAX_ROWS = 100;

export interface SummaryContext {
  scope: 'changed' | 'all';
  /** Files checked. */
  files: number;
}

/**
 * The job summary in Markdown (AC6.4). `report` is null when the pull
 * request changes no file gryphon can check.
 */
export function summary(report: Report | null, context: SummaryContext): string {
  const lines = ['## James the Gryphon: DESIGN.md check', ''];
  if (report === null) {
    lines.push(
      'This pull request adds or changes no CSS, SCSS or Vue files, so there was nothing to check.',
    );
    return `${lines.join('\n')}\n`;
  }
  const { errors, warnings, suppressed } = report.summary;
  if (context.files === 0) {
    // Review of PR 70: "No problems found" would claim a check that did not happen.
    lines.push(
      context.scope === 'changed'
        ? 'This pull request changes no CSS, SCSS or Vue file that gryphon checks, so there was nothing to check. Excluded files and token files are not checked.'
        : 'The repository has no CSS, SCSS or Vue file that gryphon checks, so there was nothing to check.',
    );
    if (report.notices.length > 0) {
      lines.push('', '### Notices', '', ...report.notices.map((n) => `- ${text(n.message)}`));
    }
    return `${lines.join('\n')}\n`;
  }
  const scope =
    context.scope === 'changed'
      ? `the ${context.files} CSS, SCSS and Vue ${context.files === 1 ? 'file' : 'files'} this pull request adds or changes. Findings anywhere in those files are shown, including ones older than this pull request.`
      : `the whole repository (${plural(context.files, 'file')}).`;
  const counts =
    errors + warnings === 0
      ? 'No problems found'
      : `**${plural(errors, 'error')}, ${plural(warnings, 'warning')}** in ${plural(context.files, 'file')}`;
  lines.push(`${counts}. Checked: ${scope}`);
  if (suppressed > 0) lines.push('', `${suppressed} suppressed by ignore comments.`);

  if (report.findings.length > 0) {
    lines.push(
      '',
      '| Where | Severity | Rule | Message | Fix |',
      '| --- | --- | --- | --- | --- |',
    );
    for (const f of report.findings.slice(0, MAX_ROWS)) {
      const fix = f.fix === null ? ' ' : ` ${code(f.fix)} `;
      lines.push(
        `| ${code(`${f.file}:${f.line}:${f.column}`)} | ${f.severity} | ${f.rule} | ${text(f.message)} |${fix}|`,
      );
    }
    const more = report.findings.length - MAX_ROWS;
    if (more > 0)
      lines.push('', `And ${more} more. Run \`gryphon check\` locally to see them all.`);
  }
  if (report.notices.length > 0) {
    lines.push('', '### Notices', '', ...report.notices.map((n) => `- ${text(n.message)}`));
  }
  if (report.skipped.length > 0) {
    lines.push(
      '',
      '### Skipped files',
      '',
      ...report.skipped.map((s) => `- ${code(s.file)}: ${text(s.reason)}`),
    );
  }
  return `${lines.join('\n')}\n`;
}
