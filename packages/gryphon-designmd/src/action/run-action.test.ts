import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { run } from '../cli/run.js';
import { runAction, type Fetch } from './run-action.js';

const DESIGN = '---\ncolors:\n  primary: "#1B1A17"\nspacing:\n  sm: 8px\n---\n';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function project(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'gryphon-action-'));
  dirs.push(dir);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  return dir;
}

/** A fake GitHub API: the pull request's files, 100 per page. */
function api(files: { filename: string; status: string }[]) {
  const calls: { url: string; auth: string | null }[] = [];
  const fetch = async (url: string, init?: { headers?: Record<string, string> }) => {
    calls.push({ url, auth: init?.headers?.['Authorization'] ?? null });
    const page = Number(new URL(url).searchParams.get('page'));
    const body = files.slice((page - 1) * 100, page * 100);
    return { ok: true, status: 200, json: async () => body, text: async () => '' };
  };
  return { fetch, calls };
}

const SAME_REPO = { pull_request: { number: 7, head: { repo: { full_name: 'owner/repo' } } } };

async function action(
  dir: string,
  env: Record<string, string>,
  fetch: Fetch = api([]).fetch,
  event: unknown = SAME_REPO,
) {
  let out = '';
  writeFileSync(join(dir, 'event.json'), JSON.stringify(event));
  writeFileSync(join(dir, 'summary.md'), '');
  const code = await runAction(
    {
      GITHUB_EVENT_NAME: 'pull_request',
      GITHUB_EVENT_PATH: join(dir, 'event.json'),
      GITHUB_STEP_SUMMARY: join(dir, 'summary.md'),
      GITHUB_REPOSITORY: 'owner/repo',
      GITHUB_API_URL: 'https://api.github.test',
      GITHUB_WORKSPACE: dir,
      INPUT_TOKEN: 'secret',
      // Part 1 tests are about checking, not the comment (G4-09 below).
      INPUT_COMMENT: 'false',
      ...env,
    },
    { stdout: { write: (s: string) => void (out += s) }, fetch },
  );
  return { code, out, summary: readFileSync(join(dir, 'summary.md'), 'utf8') };
}

describe('runAction (G4-08b, FR6)', () => {
  const files = {
    'DESIGN.md': DESIGN,
    'src/touched.css': '.a {\n  color: #6366f1;\n}\n',
    'src/untouched.css': '.b { color: #ff0000; }\n',
  };

  it('checks only the files the pull request touches, and fails on errors (AC6.2, AC6.5)', async () => {
    const dir = project(files);
    const github = api([
      { filename: 'src/touched.css', status: 'modified' },
      { filename: 'README.md', status: 'modified' },
    ]);
    const { code, out, summary } = await action(dir, {}, github.fetch);
    expect(code).toBe(1);
    expect(github.calls).toEqual([
      {
        url: 'https://api.github.test/repos/owner/repo/pulls/7/files?per_page=100&page=1',
        auth: 'Bearer secret',
      },
    ]);
    expect(out).toContain(
      '::error file=src/touched.css,line=2,col=10,title=gryphon off-token::#6366f1',
    );
    expect(out).not.toContain('untouched');
    expect(summary).toContain('**1 error, 0 warnings** in 1 file');
    expect(summary).toContain('the 1 CSS, SCSS and Vue file this pull request adds or changes');
  });

  it('reads every page of a large pull request', async () => {
    const dir = project(files);
    const many = Array.from({ length: 150 }, (_, i) => ({
      filename: `docs/${i}.md`,
      status: 'added',
    }));
    const github = api([...many, { filename: 'src/touched.css', status: 'added' }]);
    const { out } = await action(dir, {}, github.fetch);
    expect(github.calls.map((c) => new URL(c.url).searchParams.get('page'))).toEqual(['1', '2']);
    expect(out).toContain('file=src/touched.css');
  });

  it('passes with errors when fail-on is never (AC6.5)', async () => {
    const dir = project(files);
    const github = api([{ filename: 'src/touched.css', status: 'modified' }]);
    expect((await action(dir, { 'INPUT_FAIL-ON': 'never' }, github.fetch)).code).toBe(0);
  });

  it('says there was nothing to check when no CSS, SCSS or Vue file changed', async () => {
    const dir = project(files);
    const { code, out, summary } = await action(
      dir,
      {},
      api([{ filename: 'a.ts', status: 'modified' }]).fetch,
    );
    expect(code).toBe(0);
    expect(out).not.toContain('::error');
    expect(summary).toContain('nothing to check');
  });

  it('checks the whole repository with scope all, or when the run is not for a pull request', async () => {
    const dir = project(files);
    const github = api([]);
    const all = await action(dir, { INPUT_SCOPE: 'all' }, github.fetch);
    expect(all.out).toContain('file=src/untouched.css');
    expect(github.calls).toEqual([]);
    const push = await action(dir, { GITHUB_EVENT_NAME: 'push' }, github.fetch);
    expect(push.out).toContain(
      '::notice::Not a pull request, so the whole repository was checked.',
    );
    expect(push.summary).toContain('the whole repository (2 files)');
  });

  it('passes the design and config inputs to the check', async () => {
    const dir = project({
      'docs/DESIGN.md': DESIGN,
      'ci/g.json': '{ "rules": { "off-token": "warning" } }',
      'src/touched.css': files['src/touched.css'],
    });
    const { code, out } = await action(dir, {
      INPUT_SCOPE: 'all',
      INPUT_DESIGN: 'docs/DESIGN.md',
      INPUT_CONFIG: 'ci/g.json',
    });
    expect(code).toBe(0);
    expect(out).toContain('::warning file=src/touched.css');
  });

  it('fails with a clear error when the check cannot run or the API refuses', async () => {
    const dir = project({ 'src/touched.css': files['src/touched.css'] });
    const missing = await action(dir, { INPUT_SCOPE: 'all' });
    expect(missing.code).toBe(1);
    expect(missing.out).toContain('::error::Could not read DESIGN.md at DESIGN.md.');
    const refused = async () => ({
      ok: false,
      status: 403,
      json: async () => ({}),
      text: async () => 'Forbidden',
    });
    const denied = await action(project(files), {}, refused);
    expect(denied.code).toBe(1);
    expect(denied.out).toContain(
      '::error::Could not list the files of pull request 7: GitHub answered 403. The job needs the pull-requests: read permission.',
    );
  });

  it('rejects a bad input', async () => {
    const { code, out } = await action(project(files), { INPUT_SCOPE: 'everything' });
    expect(code).toBe(1);
    expect(out).toContain('::error::Input "scope" must be "changed" or "all", not "everything".');
  });

  it('prints the job summary in the log too, so it can be read without the web page', async () => {
    const { out } = await action(project(files), { INPUT_SCOPE: 'all' });
    expect(out).toMatch(
      /::group::Job summary\n::stop-commands::[\w-]+\n## James the Gryphon: DESIGN\.md check/,
    );
    expect(out).toContain('::endgroup::');
  });

  it('turns workflow commands off while it prints the summary (G4-16, finding 2)', async (ctx) => {
    // A file name from the pull request must not add an annotation of its own.
    const dir = project({ 'DESIGN.md': DESIGN });
    try {
      writeFileSync(join(dir, 'bad\n::error file=x.css::INJECTED\n.css'), 'a { color: ');
    } catch {
      ctx.skip(); // Windows does not allow a newline in a file name.
    }
    const { out } = await action(dir, { INPUT_SCOPE: 'all' });
    const token = /::stop-commands::([\w-]+)/.exec(out)?.[1] ?? '';
    expect(token).toMatch(/^[\w-]{32,}$/);
    const [before = '', rest = ''] = out.split(`::stop-commands::${token}\n`);
    const [inside = '', after = ''] = rest.split(`::${token}::\n`);
    expect(inside).toContain('INJECTED');
    expect(before + after).not.toMatch(/^::error file=x\.css::INJECTED$/m);
    // Commands work again after the summary.
    expect(after).toMatch(/^::endgroup::$/m);
  });
});

describe('runAction: same findings and fixes as the CLI (PR 69)', () => {
  // The pull request changes only card.css. The fix for 16px comes from
  // tokens.css, which the pull request does not touch.
  const files = {
    'DESIGN.md': '---\ncolors:\n  primary: "#1B1A17"\nspacing:\n  md: 16px\n---\n',
    'src/tokens.css': ':root {\n  --space-md: 16px;\n  --ink: #1b1a17;\n}\n',
    'src/card.css': '.card {\n  padding: 16px;\n  margin: 13px;\n  color: #1b1a17;\n}\n',
    'src/other.css': '.other { color: #ff0000; }\n',
  };
  const lines = (out: string, file: string) =>
    out.split('\n').filter((line) => line.includes(`file=${file},`));

  it('suggests the fixes the CLI suggests, from token files the pull request does not touch', async () => {
    const dir = project(files);
    let cli = '';
    const code = await run(['check', '--format', 'github'], {
      cwd: dir,
      env: {},
      stdout: { write: (s: string) => void (cli += s) },
      stderr: { write: () => undefined },
    });
    expect(code).toBe(1);
    const expected = lines(cli, 'src/card.css');
    expect(expected.join('\n')).toContain('Fix: var(--space-md)');
    expect(expected.join('\n')).toContain('Fix: var(--ink)');

    const github = api([{ filename: 'src/card.css', status: 'modified' }]);
    const { out, summary } = await action(dir, {}, github.fetch);
    expect(lines(out, 'src/card.css')).toEqual(expected);
    // Token files are read for their variables, but not checked or counted.
    expect(out).not.toContain('file=src/tokens.css');
    expect(out).not.toContain('file=src/other.css');
    expect(summary).toContain('in 1 file');
  });

  it('says there was nothing to check when the pull request changes only excluded files', async () => {
    const dir = project({ ...files, 'gryphon.config.json': '{ "exclude": ["src/card.css"] }\n' });
    const github = api([{ filename: 'src/card.css', status: 'modified' }]);
    const { code, summary } = await action(dir, {}, github.fetch);
    expect(code).toBe(0);
    expect(summary).not.toContain('No problems found');
    expect(summary).toContain('so there was nothing to check');
  });
});

/** A fake GitHub API with state: the pull request's files and its comments. */
function github(files: { filename: string; status: string }[], options: { refuse?: number } = {}) {
  const comments: { id: number; body: string; user: { login: string } }[] = [
    { id: 1, body: 'Looks good to me', user: { login: 'shawn' } },
  ];
  const writes: string[] = [];
  const fetch: Fetch = async (url, init) => {
    const { pathname, searchParams } = new URL(url);
    const method = init?.method ?? 'GET';
    const reply = (status: number, body: unknown) => ({
      ok: status < 300,
      status,
      json: async () => body,
      text: async () => JSON.stringify(body),
    });
    if (pathname.endsWith('/pulls/7/files')) {
      const page = Number(searchParams.get('page'));
      return reply(200, page === 1 ? files : []);
    }
    if (pathname.endsWith('/issues/7/comments') && method === 'GET') {
      return reply(200, Number(searchParams.get('page')) === 1 ? comments : []);
    }
    if (options.refuse !== undefined)
      return reply(options.refuse, { message: 'Resource not accessible by integration' });
    const body = (JSON.parse(String(init?.body)) as { body: string }).body;
    if (pathname.endsWith('/issues/7/comments') && method === 'POST') {
      writes.push(`POST ${pathname}`);
      comments.push({ id: 99, body, user: { login: 'github-actions[bot]' } });
      return reply(201, { id: 99 });
    }
    const id = /\/issues\/comments\/(\d+)$/.exec(pathname)?.[1];
    if (id !== undefined && method === 'PATCH') {
      writes.push(`PATCH ${pathname}`);
      const comment = comments.find((c) => c.id === Number(id));
      if (comment !== undefined) comment.body = body;
      return reply(200, { id: Number(id) });
    }
    return reply(404, { message: 'Not Found' });
  };
  return { fetch, comments, writes };
}

describe('runAction: one updating pull request comment (G4-09, AC6.3)', () => {
  const files = {
    'DESIGN.md': DESIGN,
    'src/touched.css': '.a {\n  color: #6366f1;\n}\n',
  };
  const touched = [{ filename: 'src/touched.css', status: 'modified' }];
  const on = { INPUT_COMMENT: 'true' };

  it('posts one comment with the summary, then updates that same comment on later runs', async () => {
    const dir = project(files);
    const api = github(touched);
    await action(dir, on, api.fetch);
    await action(dir, on, api.fetch);
    expect(api.writes).toEqual([
      'POST /repos/owner/repo/issues/7/comments',
      'PATCH /repos/owner/repo/issues/comments/99',
    ]);
    const ours = api.comments.filter((c) => c.body.startsWith('<!-- gryphon-designmd -->'));
    expect(ours).toHaveLength(1);
    expect(ours[0]?.body).toContain('**1 error, 0 warnings** in 1 file');
    expect(api.comments[0]?.body).toBe('Looks good to me');
  });

  it('updates the comment when a later push leaves nothing to check, but does not start one for that', async () => {
    const dir = project(files);
    const api = github([{ filename: 'a.ts', status: 'modified' }]);
    await action(dir, on, api.fetch);
    expect(api.writes).toEqual([]);
    api.comments.push({
      id: 5,
      body: '<!-- gryphon-designmd -->\nold result',
      user: { login: 'github-actions[bot]' },
    });
    await action(dir, on, api.fetch);
    expect(api.writes).toEqual(['PATCH /repos/owner/repo/issues/comments/5']);
    expect(api.comments.find((c) => c.id === 5)?.body).toContain('nothing to check');
  });

  it('does not comment on a pull request from a fork, and still reports (AC6.4)', async () => {
    const dir = project(files);
    const api = github(touched);
    const fork = { pull_request: { number: 7, head: { repo: { full_name: 'someone/fork' } } } };
    const { code, out } = await action(dir, on, api.fetch, fork);
    expect(api.writes).toEqual([]);
    expect(out).toContain('::notice::This pull request comes from a fork');
    expect(out).toContain('::error file=src/touched.css');
    expect(code).toBe(1);
  });

  it('carries on without failing when GitHub refuses the comment', async () => {
    const dir = project(files);
    const api = github(touched, { refuse: 403 });
    const { code, out } = await action(dir, { ...on, 'INPUT_FAIL-ON': 'never' }, api.fetch);
    expect(code).toBe(0);
    expect(out).toContain(
      '::notice::Could not comment on the pull request: GitHub answered 403. The job needs the pull-requests: write permission. The annotations and the job summary have the results.',
    );
  });

  it('does not comment when the comment input is false, or outside a pull request', async () => {
    const dir = project(files);
    const api = github(touched);
    await action(dir, {}, api.fetch);
    await action(dir, { ...on, GITHUB_EVENT_NAME: 'push' }, api.fetch);
    expect(api.writes).toEqual([]);
  });

  it('rejects a comment input that is not true or false', async () => {
    const { code, out } = await action(project(files), { INPUT_COMMENT: 'yes' });
    expect(code).toBe(1);
    expect(out).toContain('::error::Input "comment" must be "true" or "false", not "yes".');
  });
});
