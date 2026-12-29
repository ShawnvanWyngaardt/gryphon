import { describe, expect, it } from 'vitest';

import type { Finding, Report } from '../core/index.js';
import {
  annotations,
  changedFiles,
  commentBody,
  escapeData,
  escapeProperty,
  readInputs,
  summary,
} from './github.js';

function finding(overrides: Partial<Finding> = {}): Finding {
  return {
    file: 'src/a.css',
    line: 2,
    column: 10,
    property: 'color',
    value: '#6366f1',
    category: 'color',
    rule: 'off-token',
    severity: 'error',
    nearest: { path: 'colors.primary', value: '#1B1A17', distance: 0.2 },
    fix: null,
    message: '#6366f1 is not a DESIGN.md colour. Nearest token: colors.primary (#1B1A17).',
    approximate: false,
    ...overrides,
  };
}

function report(findings: Finding[], overrides: Partial<Report> = {}): Report {
  const errors = findings.filter((f) => f.severity === 'error').length;
  return {
    schemaVersion: 1,
    tool: { name: 'gryphon-designmd', version: '0.0.0' },
    designFile: 'DESIGN.md',
    summary: { files: 2, errors, warnings: findings.length - errors, suppressed: 0, skipped: 0 },
    findings,
    skipped: [],
    notices: [],
    ...overrides,
  };
}

describe('readInputs (AC6.1: no required inputs)', () => {
  it('uses defaults when nothing is set', () => {
    expect(readInputs({ GITHUB_TOKEN: 't' })).toEqual({
      ok: true,
      inputs: {
        design: undefined,
        config: undefined,
        scope: 'changed',
        failOn: 'error',
        comment: true,
        token: '',
      },
    });
  });

  it('reads the inputs GitHub passes as INPUT_ variables', () => {
    expect(
      readInputs({
        INPUT_DESIGN: 'docs/DESIGN.md',
        INPUT_CONFIG: ' ci/gryphon.json ',
        INPUT_SCOPE: 'all',
        'INPUT_FAIL-ON': 'never',
        INPUT_TOKEN: 'abc',
        INPUT_COMMENT: 'false',
      }),
    ).toEqual({
      ok: true,
      inputs: {
        design: 'docs/DESIGN.md',
        config: 'ci/gryphon.json',
        scope: 'all',
        failOn: 'never',
        comment: false,
        token: 'abc',
      },
    });
  });

  it('rejects unknown values with a clear message', () => {
    expect(readInputs({ INPUT_SCOPE: 'some' })).toEqual({
      ok: false,
      error: 'Input "scope" must be "changed" or "all", not "some".',
    });
    expect(readInputs({ 'INPUT_FAIL-ON': 'warning' })).toEqual({
      ok: false,
      error: 'Input "fail-on" must be "error" or "never", not "warning".',
    });
  });
});

describe('workflow command escaping', () => {
  it('escapes data and properties as GitHub documents it', () => {
    expect(escapeData('50% done\r\nnext')).toBe('50%25 done%0D%0Anext');
    expect(escapeProperty('a,b:c%')).toBe('a%2Cb%3Ac%25');
  });
});

describe('annotations (AC6.4)', () => {
  it('writes one workflow command per finding, with file, line, column, rule and fix', () => {
    const lines = annotations(
      report([
        finding(),
        finding({
          file: 'src/b, c.vue',
          line: 7,
          column: 3,
          rule: 'raw-token-value',
          severity: 'warning',
          message: '8px is the value of spacing.sm: use the token instead.',
          fix: 'var(--space-sm)',
        }),
      ]),
    );
    expect(lines).toEqual([
      '::error file=src/a.css,line=2,col=10,title=gryphon off-token::#6366f1 is not a DESIGN.md colour. Nearest token: colors.primary (#1B1A17).',
      '::warning file=src/b%2C c.vue,line=7,col=3,title=gryphon raw-token-value::8px is the value of spacing.sm: use the token instead. Fix: var(--space-sm)',
    ]);
  });
});

describe('changedFiles (AC6.2)', () => {
  it('keeps added, modified and renamed CSS, SCSS and Vue files, not removed ones or others', () => {
    expect(
      changedFiles([
        { filename: 'src/a.css', status: 'modified' },
        { filename: 'src/b.vue', status: 'added' },
        { filename: 'src/new.scss', status: 'renamed' },
        { filename: 'src/old.css', status: 'removed' },
        { filename: 'src/c.ts', status: 'modified' },
        { filename: 'src/d.css', status: 'changed' },
      ]),
    ).toEqual(['src/a.css', 'src/b.vue', 'src/d.css', 'src/new.scss']);
  });
});

describe('summary (AC6.4)', () => {
  it('says what was checked, counts the problems and lists each finding', () => {
    const md = summary(
      report([
        finding(),
        finding({
          rule: 'raw-token-value',
          severity: 'warning',
          message: 'a | b',
          fix: 'var(--x)',
        }),
      ]),
      { scope: 'changed', files: 2 },
    );
    expect(md).toContain('## James the Gryphon: DESIGN.md check');
    expect(md).toContain('**1 error, 1 warning** in 2 files');
    expect(md).toContain(
      'the 2 CSS, SCSS and Vue files this pull request adds or changes. Findings anywhere in those files are shown, including ones older than this pull request.',
    );
    expect(md).toContain(
      '| `src/a.css:2:10` | error | off-token | #6366f1 is not a DESIGN.md colour. Nearest token: colors.primary (#1B1A17). | |',
    );
    expect(md).toContain('| warning | raw-token-value | a \\| b | `var(--x)` |');
  });

  it('lists notices and skipped files', () => {
    const md = summary(
      report([], {
        notices: [
          {
            kind: 'category-not-checked',
            category: 'spacing',
            message: 'DESIGN.md defines no spacing tokens.',
          },
        ],
        skipped: [{ file: 'x.scss', reason: 'could not parse: Unclosed block' }],
      }),
      { scope: 'all', files: 2 },
    );
    expect(md).toContain('No problems found');
    expect(md).toContain('Checked: the whole repository (2 files).');
    expect(md).toContain('### Notices\n\n- DESIGN.md defines no spacing tokens.');
    expect(md).toContain('### Skipped files\n\n- `x.scss`: could not parse: Unclosed block');
  });

  it('says so when the pull request changes no file it can check', () => {
    expect(summary(null, { scope: 'changed', files: 0 })).toContain(
      'This pull request adds or changes no CSS, SCSS or Vue files, so there was nothing to check.',
    );
  });

  // Shawn's review of PR 70: 0 checked files is not "No problems found".
  it('says nothing was checked when the changed files hold no file to check', () => {
    const md = summary(report([], { summary: { ...report([]).summary, files: 0 } }), {
      scope: 'changed',
      files: 0,
    });
    expect(md).not.toContain('No problems found');
    expect(md).toContain(
      'This pull request changes no CSS, SCSS or Vue file that gryphon checks, so there was nothing to check. Excluded files and token files are not checked.',
    );
  });

  it('says nothing was checked when the repository has no file to check', () => {
    const md = summary(report([], { summary: { ...report([]).summary, files: 0 } }), {
      scope: 'all',
      files: 0,
    });
    expect(md).not.toContain('No problems found');
    expect(md).toContain(
      'The repository has no CSS, SCSS or Vue file that gryphon checks, so there was nothing to check.',
    );
  });

  it('still lists notices when nothing was checked', () => {
    const md = summary(
      report([], {
        summary: { ...report([]).summary, files: 0 },
        notices: [
          {
            kind: 'category-not-checked',
            category: 'spacing',
            message: 'DESIGN.md defines no spacing tokens.',
          },
        ],
      }),
      { scope: 'all', files: 0 },
    );
    expect(md).toContain('### Notices\n\n- DESIGN.md defines no spacing tokens.');
  });

  it('shows at most 100 findings and says how many more there are', () => {
    const many = Array.from({ length: 103 }, (_, i) => finding({ line: i + 1 }));
    const md = summary(report(many), { scope: 'all', files: 1 });
    expect(md.match(/^\| `src\/a\.css/gm)).toHaveLength(100);
    expect(md).toContain('And 3 more. Run `gryphon check` locally to see them all.');
  });
});

describe('summary: text from the project stays plain text (G4-16, finding 3)', () => {
  // File names and values come from the pull request, and the comment is
  // posted by the bot: they must not ping people or add links or images.
  const hostile =
    '"@octocat ![x](https://evil.example/p.png) [click](https://evil.example) <img src=x> www.evil.example #12"';
  const md = summary(
    report(
      [
        finding({
          file: 'src/a`b.css',
          value: hostile,
          message: `${hostile} is not a DESIGN.md font.`,
          fix: 'var(--a`b)',
        }),
      ],
      {
        notices: [{ kind: 'category-not-checked', category: 'spacing', message: 'Hi @octocat' }],
        skipped: [{ file: 'b`@x.css', reason: 'could not parse: Unknown word @octocat' }],
      },
    ),
    { scope: 'changed', files: 1 },
  );

  it('leaves no mention, link, image, HTML or issue link', () => {
    const outsideCode = md.replace(/(`+) .*? \1|`[^`]*`/g, '');
    expect(outsideCode).not.toMatch(/(^|[^\\])@octocat/);
    expect(outsideCode).not.toMatch(/(^|[^\\])!\[|(^|[^\\])\[click\]/);
    expect(outsideCode).not.toMatch(/(^|[^\\])<img/);
    expect(outsideCode).not.toMatch(/https:\/\/|www\.evil/);
    expect(outsideCode).not.toMatch(/#12\b/);
  });

  it('keeps file names and fixes with a backtick in one code span', () => {
    expect(md).toContain('| `` src/a`b.css:2:10 `` |');
    expect(md).toContain('`` var(--a`b) ``');
    expect(md).toContain('- `` b`@x.css ``: ');
  });

  it('still reads as the same words', () => {
    // Zero-width spaces break mentions and links; backslashes are not shown.
    const shown = md.replace(/\u200b/g, '').replace(/\\(.)/g, '$1');
    expect(shown).toContain(`${hostile} is not a DESIGN.md font.`);
    expect(shown).toContain('- Hi @octocat');
  });
});

describe('commentBody (G4-09)', () => {
  it('starts with the marker, then the summary', () => {
    expect(commentBody('## Hello\n')).toBe('<!-- gryphon-designmd -->\n## Hello\n');
  });

  it('stays under the GitHub comment limit and says where the rest is', () => {
    const body = commentBody('x'.repeat(70_000));
    expect(body.length).toBeLessThan(65_536);
    expect(body).toContain('The rest is cut off here. The job summary has it all.');
  });
});
