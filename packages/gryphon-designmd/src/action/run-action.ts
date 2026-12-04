import { appendFileSync, readFileSync } from 'node:fs';

import type { Report } from '../core/index.js';
import { run } from '../cli/run.js';
import { annotations, changedFiles, escapeData, readInputs, summary } from './github.js';

/** The parts of `fetch` the Action uses, so tests can pass a fake. */
export type Fetch = (
  url: string,
  init?: { headers?: Record<string, string> },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown>; text(): Promise<string> }>;

export interface ActionDeps {
  stdout: { write(text: string): unknown };
  fetch: Fetch;
}

type Env = Record<string, string | undefined>;

/** GitHub lists at most 3,000 files of a pull request, 100 per page. */
const MAX_PAGES = 30;

/**
 * Lists the files of the pull request with the GitHub REST API (AC6.2).
 * This and the comment (G4-09) are the Action's only network calls (AC6.7).
 */
async function pullRequestFiles(env: Env, token: string, number: number, fetch: Fetch) {
  const api = env['GITHUB_API_URL'] ?? 'https://api.github.com';
  const files: { filename: string; status: string }[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const url = `${api}/repos/${env['GITHUB_REPOSITORY'] ?? ''}/pulls/${number}/files?per_page=100&page=${page}`;
    const response = await fetch(url, {
      headers: {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'gryphon-designmd',
        ...(token === '' ? {} : { Authorization: `Bearer ${token}` }),
      },
    });
    if (!response.ok) {
      throw new Error(
        `Could not list the files of pull request ${number}: GitHub answered ${response.status}. The job needs the pull-requests: read permission.`,
      );
    }
    const batch = (await response.json()) as { filename: string; status: string }[];
    files.push(...batch);
    if (batch.length < 100) break;
  }
  return files;
}

/** The pull request number from the event payload, or null for other events. */
function pullRequestNumber(env: Env): number | null {
  const event = env['GITHUB_EVENT_NAME'];
  if (event !== 'pull_request' && event !== 'pull_request_target') return null;
  const payload = JSON.parse(readFileSync(env['GITHUB_EVENT_PATH'] ?? '', 'utf8')) as {
    pull_request?: { number?: number };
  };
  return payload.pull_request?.number ?? null;
}

/**
 * The whole Action as a function (G4-08b). Returns the exit code: 1 when
 * there are errors (unless `fail-on: never`, AC6.5) or the check could
 * not run, else 0.
 */
export async function runAction(env: Env, deps: ActionDeps): Promise<number> {
  const log = (line: string): void => void deps.stdout.write(`${line}\n`);
  const fail = (message: string): number => {
    log(`::error::${escapeData(message)}`);
    return 1;
  };

  const read = readInputs(env);
  if (!read.ok) return fail(read.error);
  const { inputs } = read;

  let scope = inputs.scope;
  let paths: string[] = [];
  if (scope === 'changed') {
    const number = pullRequestNumber(env);
    if (number === null) {
      log('::notice::Not a pull request, so the whole repository was checked.');
      scope = 'all';
    } else {
      try {
        paths = changedFiles(await pullRequestFiles(env, inputs.token, number, deps.fetch));
      } catch (error) {
        return fail((error as Error).message);
      }
    }
  }

  const summaryFile = env['GITHUB_STEP_SUMMARY'];
  const publish = (markdown: string): void => {
    if (summaryFile !== undefined && summaryFile !== '') appendFileSync(summaryFile, markdown);
    log(`::group::Job summary\n${markdown}::endgroup::`);
  };

  if (scope === 'changed' && paths.length === 0) {
    publish(summary(null, { scope, files: 0 }));
    return 0;
  }

  // The same check as the CLI (ADR 0002), with the JSON report captured.
  let out = '';
  let err = '';
  const argv = [
    'check',
    ...paths,
    '--format',
    'json',
    ...(inputs.design === undefined ? [] : ['--design', inputs.design]),
    ...(inputs.config === undefined ? [] : ['--config', inputs.config]),
  ];
  const code = await run(argv, {
    cwd: env['GITHUB_WORKSPACE'] ?? '.',
    env,
    stdout: { write: (s: string) => void (out += s) },
    stderr: { write: (s: string) => void (err += s) },
  });
  if (code === 2) return fail(err.trim());

  const report = JSON.parse(out) as Report;
  for (const line of annotations(report)) log(line);
  publish(summary(report, { scope, files: report.summary.files }));
  return report.summary.errors > 0 && inputs.failOn === 'error' ? 1 : 0;
}
