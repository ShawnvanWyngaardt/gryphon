import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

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

async function action(dir: string, env: Record<string, string>, fetch: Fetch = api([]).fetch) {
  let out = '';
  writeFileSync(join(dir, 'event.json'), JSON.stringify({ pull_request: { number: 7 } }));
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
    expect(out).toContain('::group::Job summary\n## James the Gryphon: DESIGN.md check');
    expect(out).toContain('::endgroup::');
  });
});
