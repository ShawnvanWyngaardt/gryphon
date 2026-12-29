import { randomUUID } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';

import type { Report } from '../core/index.js';
import { run } from '../cli/run.js';
import {
  annotations,
  changedFiles,
  commentBody,
  COMMENT_MARKER,
  escapeData,
  readInputs,
  summary,
} from './github.js';

/** The parts of `fetch` the Action uses, so tests can pass a fake. */
export type Fetch = (
  url: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown>; text(): Promise<string> }>;

export interface ActionDeps {
  stdout: { write(text: string): unknown };
  fetch: Fetch;
}

type Env = Record<string, string | undefined>;

/** GitHub lists at most 3,000 files of a pull request, 100 per page. */
const MAX_PAGES = 30;

/** A GitHub REST API call. These are the Action's only network calls (AC6.7). */
function github(env: Env, token: string, fetch: Fetch) {
  const api = `${env['GITHUB_API_URL'] ?? 'https://api.github.com'}/repos/${env['GITHUB_REPOSITORY'] ?? ''}`;
  return (path: string, method = 'GET', body?: unknown) =>
    fetch(`${api}${path}`, {
      method,
      headers: {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'gryphon-designmd',
        ...(token === '' ? {} : { Authorization: `Bearer ${token}` }),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
}

type Call = ReturnType<typeof github>;

/** Lists the files of the pull request (AC6.2). */
async function pullRequestFiles(call: Call, number: number) {
  const files: { filename: string; status: string }[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const response = await call(`/pulls/${number}/files?per_page=100&page=${page}`);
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

/**
 * Posts the summary as the pull request comment, or updates the one an
 * earlier run posted (AC6.3). With `onlyUpdate`, no new comment is made.
 */
async function comment(call: Call, number: number, body: string, onlyUpdate: boolean) {
  let existing: number | undefined;
  for (let page = 1; page <= MAX_PAGES && existing === undefined; page++) {
    const response = await call(`/issues/${number}/comments?per_page=100&page=${page}`);
    if (!response.ok) return response.status;
    const batch = (await response.json()) as { id: number; body?: string }[];
    existing = batch.find((c) => c.body?.startsWith(COMMENT_MARKER) === true)?.id;
    if (batch.length < 100) break;
  }
  if (existing === undefined && onlyUpdate) return 200;
  const response =
    existing === undefined
      ? await call(`/issues/${number}/comments`, 'POST', { body })
      : await call(`/issues/comments/${existing}`, 'PATCH', { body });
  return response.status;
}

/** The pull request from the event payload, or null for other events. */
function pullRequest(env: Env): { number: number; fork: boolean } | null {
  const event = env['GITHUB_EVENT_NAME'];
  if (event !== 'pull_request' && event !== 'pull_request_target') return null;
  const payload = JSON.parse(readFileSync(env['GITHUB_EVENT_PATH'] ?? '', 'utf8')) as {
    pull_request?: { number?: number; head?: { repo?: { full_name?: string } | null } };
  };
  const pr = payload.pull_request;
  if (pr?.number === undefined) return null;
  // A deleted fork has no head repository: treat it as a fork.
  return { number: pr.number, fork: pr.head?.repo?.full_name !== env['GITHUB_REPOSITORY'] };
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

  const call = github(env, inputs.token, deps.fetch);
  const pr = pullRequest(env);
  let scope = inputs.scope;
  let paths: string[] = [];
  if (scope === 'changed') {
    if (pr === null) {
      log('::notice::Not a pull request, so the whole repository was checked.');
      scope = 'all';
    } else {
      try {
        paths = changedFiles(await pullRequestFiles(call, pr.number));
      } catch (error) {
        return fail((error as Error).message);
      }
    }
  }

  const summaryFile = env['GITHUB_STEP_SUMMARY'];
  const publish = async (markdown: string, onlyUpdate = false): Promise<void> => {
    if (summaryFile !== undefined && summaryFile !== '') appendFileSync(summaryFile, markdown);
    // The summary holds file names and values from the pull request, so
    // workflow commands are off while it prints: a line in it that starts
    // with `::` must not become an annotation (G4-16, finding 2). The
    // token is random, so the summary cannot turn them back on.
    const token = randomUUID().replaceAll('-', '');
    log(
      `::group::Job summary\n::stop-commands::${token}\n${markdown.endsWith('\n') ? markdown : `${markdown}\n`}::${token}::\n::endgroup::`,
    );
    if (!inputs.comment || pr === null) return;
    // On a pull request from a fork the token cannot write (AC6.4).
    if (pr.fork) {
      log(
        '::notice::This pull request comes from a fork, so its token cannot comment. The annotations and the job summary have the results.',
      );
      return;
    }
    const status = await comment(call, pr.number, commentBody(markdown), onlyUpdate);
    if (status >= 300) {
      log(
        `::notice::Could not comment on the pull request: GitHub answered ${status}. The job needs the pull-requests: write permission. The annotations and the job summary have the results.`,
      );
    }
  };

  if (scope === 'changed' && paths.length === 0) {
    // Update an earlier comment, so it does not show stale results.
    await publish(summary(null, { scope, files: 0 }), true);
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
  // With paths, the CLI still reads the files a pull request does not
  // touch for their token variables, so fixes match a whole run (PR 70).
  const code = await run(argv, {
    cwd: env['GITHUB_WORKSPACE'] ?? '.',
    env,
    stdout: { write: (s: string) => void (out += s) },
    stderr: { write: (s: string) => void (err += s) },
  });
  if (code === 2) return fail(err.trim());

  const report = JSON.parse(out) as Report;
  for (const line of annotations(report)) log(line);
  await publish(summary(report, { scope, files: report.summary.files }));
  return report.summary.errors > 0 && inputs.failOn === 'error' ? 1 : 0;
}
