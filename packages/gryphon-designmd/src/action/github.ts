import type { Finding, Report } from '../core/index.js';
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

/** Escaping for the message part of a workflow command. */
export const escapeData = (text: string): string =>
  text.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');

/** Escaping for a property, such as `file=`, of a workflow command. */
export const escapeProperty = (text: string): string =>
  escapeData(text).replace(/:/g, '%3A').replace(/,/g, '%2C');

const withFix = (finding: Finding): string =>
  finding.fix === null ? finding.message : `${finding.message} Fix: ${finding.fix}`;

/** One annotation per finding, shown on the line in the pull request (AC6.4). */
export function annotations(report: Report): string[] {
  return report.findings.map((f) => {
    const props = [
      `file=${escapeProperty(f.file)}`,
      `line=${f.line}`,
      `col=${f.column}`,
      `title=${escapeProperty(`gryphon ${f.rule}`)}`,
    ].join(',');
    return `::${f.severity} ${props}::${escapeData(withFix(f))}`;
  });
}

/** The files a pull request adds or changes that gryphon can check (AC6.2). */
export function changedFiles(files: readonly { filename: string; status: string }[]): string[] {
  return files
    .filter((f) => f.status !== 'removed' && EXTENSIONS.some((ext) => f.filename.endsWith(ext)))
    .map((f) => f.filename)
    .sort();
}

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;
const cell = (text: string): string => text.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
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
      const fix = f.fix === null ? ' ' : ` \`${cell(f.fix)}\` `;
      lines.push(
        `| \`${cell(`${f.file}:${f.line}:${f.column}`)}\` | ${f.severity} | ${f.rule} | ${cell(f.message)} |${fix}|`,
      );
    }
    const more = report.findings.length - MAX_ROWS;
    if (more > 0)
      lines.push('', `And ${more} more. Run \`gryphon check\` locally to see them all.`);
  }
  if (report.notices.length > 0) {
    lines.push('', '### Notices', '', ...report.notices.map((n) => `- ${n.message}`));
  }
  if (report.skipped.length > 0) {
    lines.push(
      '',
      '### Skipped files',
      '',
      ...report.skipped.map((s) => `- \`${s.file}\`: ${s.reason}`),
    );
  }
  return `${lines.join('\n')}\n`;
}
