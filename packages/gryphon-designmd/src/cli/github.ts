import type { Finding, Report } from '../core/index.js';

/**
 * GitHub workflow commands: annotations on files and lines. Used by
 * `gryphon check --format github` and by the GitHub Action, so both
 * write the same annotations (review of PR 46).
 */

/** Escaping for the message part of a workflow command. */
export const escapeData = (text: string): string =>
  text.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');

/** Escaping for a property, such as `file=`, of a workflow command. */
export const escapeProperty = (text: string): string =>
  escapeData(text).replace(/:/g, '%3A').replace(/,/g, '%2C');

const withFix = (finding: Finding): string =>
  finding.fix === null ? finding.message : `${finding.message} Fix: ${finding.fix}`;

/** One annotation per finding, shown on the line in a pull request. */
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

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * The whole report as workflow commands, for `--format github`: findings,
 * skipped files and notices, then one plain summary line. No line looks
 * like ESLint output, so setup-node's problem matchers leave it alone.
 */
export function formatGithub(report: Report): string {
  const lines = annotations(report);
  for (const s of report.skipped) {
    lines.push(
      `::warning file=${escapeProperty(s.file)},title=gryphon skipped::${escapeData(`Not checked: ${s.reason}`)}`,
    );
  }
  for (const n of report.notices) lines.push(`::notice title=gryphon::${escapeData(n.message)}`);
  const { errors, warnings, files } = report.summary;
  const withFindings = new Set(report.findings.map((f) => f.file)).size;
  lines.push(
    errors + warnings === 0
      ? `No problems found in ${plural(files, 'file')}.`
      : `${plural(errors, 'error')}, ${plural(warnings, 'warning')} in ${plural(withFindings, 'file')} (${plural(files, 'file')} checked)`,
  );
  return `${lines.join('\n')}\n`;
}
