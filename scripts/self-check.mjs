// The repo's own check (FR9, G4-14). Runs the built CLI on this repo with
// no errors, warnings or unfixed token values allowed (AC7.3), and fails
// unless it checked every CSS, SCSS and Vue file git knows about. Without that, a moved or
// newly ignored playground file would drop out of the check and CI would
// still say "No problems found".
//
//   npm run self-check     (build first: npm run build)

import { spawnSync } from 'node:child_process';
import console from 'node:console';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

import { disallowedExcludes, ruleOverrides } from './self-check-config.mjs';

const root = resolve(import.meta.dirname, '..');
const cli = resolve(root, 'packages/gryphon-designmd/dist/src/cli/main.js');

// The same files the CLI finds: tracked or new, minus .gitignore.
const git = spawnSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
  cwd: root,
  encoding: 'utf8',
});
if (git.status !== 0) {
  console.error(`git ls-files failed: ${git.stderr}`);
  process.exit(2);
}
// Minus what gryphon.config.json excludes: only the worked examples,
// which drift on purpose (see self-check-config.mjs). The CLI's own matcher, so the two cannot differ.
const { matchesAny } = await import(
  pathToFileURL(resolve(root, 'packages/gryphon-designmd/dist/src/cli/glob.js')).href
);
const config = JSON.parse(readFileSync(resolve(root, 'gryphon.config.json'), 'utf8'));
const refused = disallowedExcludes(config.exclude);
if (refused.length > 0) {
  console.error(
    `gryphon.config.json may exclude only examples/** from the self-check. Remove: ${refused.join(', ')}`,
  );
  process.exit(1);
}
const overridden = ruleOverrides(config);
if (overridden.length > 0) {
  console.error(
    `gryphon.config.json may not change rules for the self-check. Remove the rules setting for: ${overridden.join(', ')}`,
  );
  process.exit(1);
}
const expected = git.stdout
  .split('\n')
  .filter((path) => /\.(css|scss|vue)$/.test(path) && !matchesAny(config.exclude ?? [], path));

const run = spawnSync(process.execPath, [cli, 'check', '--format', 'json', '--max-warnings', '0'], {
  cwd: root,
  encoding: 'utf8',
});
if (run.status === 2 || run.stdout === '') {
  console.error(`The CLI did not run. Build first (npm run build).\n${run.stderr}`);
  process.exit(2);
}
const report = JSON.parse(run.stdout);
const { files, errors, warnings, skipped } = report.summary;

for (const f of report.findings) {
  console.error(`${f.file}:${f.line}:${f.column} ${f.severity} ${f.rule} ${f.message}`);
}
for (const s of report.skipped) console.error(`${s.file}: skipped: ${s.reason}`);
for (const n of report.notices) console.log(`Notice: ${n.message}`);

// A token's value with no CSS variable for it is a notice, not a warning,
// so --max-warnings does not catch it. Our token file has a variable for
// every token, so here it means drift.
const unfixed = report.notices.filter((n) => n.kind === 'no-variable').length;

let failed = run.status !== 0 || skipped > 0 || unfixed > 0;
if (files !== expected.length) {
  console.error(
    `Checked ${files} files, but git has ${expected.length} CSS, SCSS and Vue files:\n  ${expected.join('\n  ')}`,
  );
  failed = true;
}
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
console.log(
  `${files} of ${expected.length} files checked: ${count(errors, 'error')}, ${count(warnings, 'warning')}, ${skipped} skipped.`,
);
process.exit(failed ? 1 : 0);
