# Security review (G4-16, NFR-S6)

Review of `main` at 391fc61, 29 December 2026, before the first release. Done by Claude Code with a read-only review agent (`security-auditor`). Every finding below was shown by running the built CLI or Action on test files in a temporary folder outside the repo, unless marked otherwise. The two highest findings were also checked in the code by hand.

Fixes come as separate PRs, one per finding, each with a test that fails first.

## Findings

| # | Severity | Finding | Where | Fix |
| --- | --- | --- | --- | --- |
| 1 | High | A symlinked file is read and part of its content is printed. `leak.css -> secret.txt` printed `skipped, could not parse: Unknown word SECRET_TOKEN=...`. In the Action, a pull request can add such a link, and the text goes into public annotations and the job summary. A link to a file such as `/proc/self/environ` could expose the runner's environment. A `loop -> .` link also made the file walk go 40 levels deep. | `cli/run.ts:219`, `cli/files.ts:58` | Skip symlinks (`lstat`), or follow them only if the real path stays inside the project. Stop quoting the parser's "Unknown word" text in reports. |
| 2 | Medium | Workflow command injection through the Action's job summary. The summary Markdown is also printed to the log unescaped, so a file named `bad\n::error file=x.css::INJECTED\n.css` adds a fake annotation. `::add-mask::` and `::stop-commands::` work the same way. `--format github` escapes correctly. | `action/run-action.ts:137`, `action/github.ts:112,144,151` | Do not print the summary to the log, or escape it as workflow command data. |
| 3 | Medium | Markdown injection in the pull request comment and job summary. `cell()` escapes only `\|` and newlines. A CSS value can add @mentions, links and images to a comment posted by the bot. A backtick in a file name breaks out of code spans. | `action/github.ts:82,134,136,151` | Escape Markdown in table cells, and stop @mentions. |
| 4 | Medium | A Vue template nested 10,000 levels deep overflows the stack. The run exits 1 with a stack trace. Context files are read on every run, so one such file stops every check. | `core/scanner/vue.ts:166-175` | Walk with an explicit stack, and report a crash in one file as a skipped file. |
| 5 | Low | Glob patterns with many `**/` backtrack badly. Eight of them against a deep path ran over 60 seconds. The config comes from the pull request, so a PR can hang its own CI job, until the job timeout. | `cli/glob.ts:13,20` | Collapse repeated `**` and limit the pattern. |
| 6 | Low | Release gaps (NFR-S5). There is no publish workflow and no provenance yet. `exports["."]` points at TypeScript source (`./src/core/index.ts`). The package is `private` and has no `files` list. | `packages/gryphon-designmd/package.json:12` | Part of G4-19. |
| 7 | Info | `dependabot-bundle.yml` ends in `startup_failure` on every pull request, not only Dependabot's. [Guessing] The account caps workflow token permissions below the `contents: write` and `actions: write` the job asks for, and GitHub checks permissions before it reads the job's `if:`. This could not be confirmed: the settings API is blocked in this session. Line 60 prints file names from the PR in a `::notice::`, so finding 2 applies here too. | `.github/workflows/dependabot-bundle.yml:41-44,60` | Shawn: the error text on the run page settles it. Escape the file names. |
| 8 | Info | New low dev-only advisory: `minimatch` 11.0.8 (GHSA-3924-r96c-gp9w), through ESLint. `npm audit --omit=dev` is clean. | `package-lock.json` | Dependabot update, or accept in SPEC 8.2. |

## Checked and fine

- NFR-S1 and NFR-S2: the only network call is `fetch` to `GITHUB_API_URL`, in the Action. The token goes only there. No telemetry. The bundle contains no other URL.
- NFR-S4: no `eval`, `new Function`, dynamic `import` or `require` of project files. The only process started is `git ls-files`, with `core.fsmonitor=false`.
- Config: `__proto__` keys give "unknown option". DESIGN.md YAML ignores them with a warning. Nothing is polluted.
- 50,000 nested SCSS blocks and an unclosed `(` do not crash. A 2-million-line CSS file is slow (over 2 minutes) but finishes.
- Workflows: top-level `contents: read`, every action pinned by commit SHA, no `${{ }}` inside `run:`, `persist-credentials: false`.
- Action token: it lists the PR's files and posts or updates one comment. Forks are detected, and the comment is skipped.
- NFR-S3: every dependency is pinned exactly, and the lock file is committed. No install scripts in our package. One exact override (`zod`).
- NFR-S7: the playground's CSP is `default-src 'none'`, with `connect-src 'none'`, no `unsafe-inline` or `unsafe-eval`, no inline scripts and no `v-html`. A `<meta>` CSP cannot set `frame-ancestors`, and GitHub Pages cannot set headers. Clickjacking risk is low, because the page has no account or actions.

## Not covered

- No fuzzing. The hostile inputs above were written by hand.
- The npm release (G4-19) does not exist yet, so provenance and the published files are reviewed again with it.
