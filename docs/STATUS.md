# Status

Last updated: 2026-12-30 (G5-02)

## Waiting on Shawn (oldest first)

1. Open question from PR 9: did an editor pop up when you ran Google's CLI? It decides whether section B of the issue draft stays.
2. Repo settings: private vulnerability reporting (PR 29), Dependabot security alerts and updates, and "Tests on Windows (Node 24)" as a required check.
3. Your real DESIGN.md for the club scheduler (G4-23).
4. The screen reader pass with NVDA or VoiceOver (G4-15, checklist in `docs/ACCESSIBILITY.md`).
5. Turn the `main` ruleset back on (Settings, then Rules, then Rulesets, then main, then Enforcement: Active). It is still disabled, which is how PRs 94 and 95 merged with a red check.
6. The error message at the top of https://github.com/ShawnvanWyngaardt/gryphon/actions/runs/52171428306. Every `dependabot-bundle.yml` run ends in `startup_failure`, and the API shows no reason.
7. Design review notes for G4-17 (desktop, phone width, keyboard, Lighthouse, NVDA).
8. G4-16 open questions: should `design` and `--config` also stay inside the project (PR 103); accept the low `minimatch` advisory in SPEC 8.2, or wait for Dependabot.
9. Before v1.0.0 (G5-02): turn the `main` ruleset back on (item 5); it is risk 1 in `docs/GATE-4-REVIEW.md`.
10. Before v1.0.0 (not needed to merge PR 112): the settings in `docs/RELEASING.md`, "One-time setup": the `npm` environment with you as reviewer, and a tag ruleset for `v*.*.*`.
11. The G5-02 release PR: review it, then give an explicit go in a PR comment. After the merge, you push the tag `v1.0.0` (steps in `docs/RELEASING.md`).

## Done

- Gate 1 approved and merged (PR 1).
- Gate 2 approved and merged (PR 2). ADRs 0001 to 0006 marked Accepted.
- G3-01 scaffold (merged, PR 3): npm workspaces, TypeScript 6.0.3 strict, ESLint with the browser-safety rule for `src/core`, Prettier, Vitest with 80% coverage floors on the parser and scanner folders. Tool versions confirmed with `npm view`; ADR 0002 corrected.
- G3-02 CI workflow (merged, PR 4): lint, format, type check and `npm audit` on Node 24, plus tests with coverage on Node 22, 24 and 26. Actions pinned by commit SHA. Shawn made the four checks required on `main`.
- Dependabot for npm and GitHub Actions, and the accepted `minimatch` risk documented in SPEC section 8.2 (minor PR, see table below).
- G3-03 core types (merged, PR 6): `TokenSet`, `Occurrence`, `Finding` and `Report` types, `buildReport` (sorting and counts), and the JSON report schema v1 with tests.
- G3-04 parser part 1 (merged, PR 7): front matter, token groups, components, unknown content, sections and errors, with line and column for every token. Written tests first.
- G3-05 references (merged, PR 8): `{colors.primary}` and chains of references resolve to their final value; broken, looping, too-deep and group references stop the run with an error naming the token. Written tests first.
- G3-06 parser comparison (merged, PR 9): CI compares our parser with Google's library on four DESIGN.md files. One known, explained difference. Google's empty CLI output is explained (SPEC section 10).
- G3-07 value normalisers (merged, PR 10): every DESIGN.md colour format, including color-mix(), to 8-bit sRGB and OKLab; px, rem and em to px. Written tests first.
- Draft GitHub issue for Google's design.md repo in `docs/drafts/google-issue.md` (minor PR 11, see table below). Shawn posts it himself.
- G3-08 matcher (merged, PR 12): exact matches are `raw-token-value` warnings, others `off-token` errors with the nearest token (OKLab for colours, px within the same category for sizes). Findings that involve `em` are marked `approximate` (review of PR 10). Written tests first.
- G3-09 CSS and SCSS scanner (merged, PR 13): finds hard-coded colours, font families, font sizes, spacing and radius values with exact line and column, using postcss, postcss-scss and postcss-value-parser. Written tests first.
- G3-10 CLI v0 (merged, PR 14): `gryphon check` for CSS and SCSS, text and JSON output, exit codes 0, 1 and 2, `--design`, `--max-warnings`, file discovery that follows `.gitignore`. Written tests first.
- G3-11 dogfooding (merged, PR 15; Gate 3 approved): CLI run on this repo, the club shift scheduler and VitePress. 164 findings logged in `docs/DOGFOOD.md`; two false-positive causes fixed (`@font-face`, `-apple-system`). Gate 4 re-estimated in `docs/BACKLOG.md`.
- G4-01 Vue scanner (merged, PR 18): `<style>` and `<style lang="scss">` blocks and static `style` attributes in `.vue` files, with positions in the `.vue` file; the CLI now checks `.vue`. Written tests first.
- G4-21 D2 (merged, PR 19): categories DESIGN.md has no tokens for are not checked; one notice each on stderr. VitePress dogfood run: 119 findings to 0, with 4 notices. ADR 0004 notes the 29 KB compiler-dom measurement (review of PR 18).
- G4-20 D1 (merged, PR 20): only the first family of a font stack is checked. Scheduler `main.css`: the `'Segoe UI'` and `Roboto` fallbacks are gone, `'Inter'` stays.
- G4-04 config file (merged, PR 21): `gryphon.config.json` or `--config`, plain JSON, validated: `design`, `include`, `exclude`, `tokenSources`, `rootPx`, `rules`. Summary says "in the checked categories" when categories were skipped (review of PR 19). Written tests first.
- G4-22 D3 (merged, PR 22): colours in custom property definitions outside token files are checked. The scheduler's 20 local colour variables are now reported (8 repeat a token, 12 are not tokens); VitePress stays at 0.
- Audit gate (merged, PR 25): runtime dependencies on every PR, full audit weekly (option C).
- CLAUDE.md split (merged, PR 26, by Shawn): `CLAUDE.md` keeps the rules for every session and a "Read when" index. Workflow, architecture, and testing and CI details moved to `docs/claude/`, read only when a task needs them.
- G4-03 ignore comments (merged, PR 27, approved by Shawn): `gryphon-ignore-next-line` and `gryphon-ignore-file` in CSS, SCSS and HTML comments; every suppressed finding is counted in `summary.suppressed`. Per-block `gryphon-ignore-file` in Vue agreed; the misspelled-directive warning went to Later in BACKLOG. Written tests first.
- G4-07 benchmark (merged, minor PR 28): 1,000 generated files checked in CI in 1.3 to 1.7 s, against a 15 s limit and a 512 MB heap.
- G4-18 CONTRIBUTING.md (merged, minor PR 29), including the `schemaVersion` bump rule.
- G4-23 scheduler re-run (merged, PR 34, approved by Shawn): 28 files, 452 findings, all positions exact, about 390 ms. Found that AC3.3's naming would give wrong fixes on this project. Details in `docs/DOGFOOD.md`. Shawn: AC3.3 changed as proposed, two palettes after v1, missing-file hints as a small ticket.
- G4-05 suggested fixes (merged, PR 35, approved by Shawn): the project's own variable with the token's value, global variables first; Google naming with `fixNaming: "google"`; values with no variable become one notice per token. SPEC AC3.3 updated. Scheduler: 302 warnings to 170, every one with a fix; 132 values to 12 notices. Written tests first. Shawn agreed that quiet values do not count toward `--max-warnings`.
- G4-24 missing-file hints (merged, PR 36, approved by Shawn): a `design.md` with other letter case is named when `DESIGN.md` is missing; the no-tokens error says tokens go in YAML front matter, or names the token groups. Written tests first.
- Label rename (merged, minor PR 39): the merge-on-green label is now `minor-pr`, because Dependabot also applies `minor`.
- Benchmark token file (merged, minor PR 40) and suggested-fix cache (minor PR 41): the benchmark times fixes with real variables, about 1.1 to 1.3 s with the cache.
- G4-02a Tailwind part 1 (merged, PR 42, approved by Shawn): static `class` attributes in Vue templates, in Tailwind projects only, resolved with Tailwind v4.3.5's default theme (copied with attribution, ADR 0004). Written tests first.
- G4-02b Tailwind part 2 (merged, PR 43, approved by Shawn; FIX_COLOR 0.005 agreed): the project's `@theme` (theme names are on-token, class fixes from them), `@apply`, plain `:class` literals, config `tailwind` override, and a CI check that the copied Tailwind theme matches its source. Dogfooded on shadcn-vue (5,321 files, 387 findings, three bugs found and fixed). Written tests first.

## Next

- **Gate 3 approved (PR 15).** D1, D2 and D3 approved.
- Gate 4 order (Shawn, PR 15): G4-01 Vue scanner, then D2 (G4-21), D1 (G4-20), config file (G4-04) with D3 (G4-22), then the re-run on the club shift scheduler (G4-23). Tailwind, the Action and the playground after that.
- G4-08a JSON report notices (merged, PR 45; Shawn chose option A, v1 in place): the report has a `notices` list (categories not checked, values with no variable), added to schema v1 in place before the first release. Schema decision for Shawn in the PR. Written tests first.
- G4-08b Action part 1 (merged, PR 46): checks the files a pull request touches, annotations, job summary, `fail-on`. Bundled with esbuild (new dev dependency, ADR 0006). Runs on this repo's own pull requests. Dogfooded on test PR 47. Written tests first.
- G4-09 Action part 2 (merged, PR 48; `comment` input kept): one pull request comment, updated on each run; fork fallback; `comment` input; README section. Dogfooded on test PR 47. Written tests first.
- **The GitHub Action is complete** (G4-08a, G4-08b, G4-09).
- Follow-ups from the reviews of PRs 46 and 48:
  - README Action example pinned by SHA (merged, minor PR 49).
  - Action bundle without Babel, 892 KB to 328 KB (merged, PR 50).
  - Nearest spacing and radius from `spacing.*` and `rounded.*` first (merged, PR 51).
  - CLI `--format github` (merged, PR 52).
- G4-10 playground shell (merged, PR 56): Vue 3 and Vite in `playground/`, CSP at build, self-hosted fonts with their licences, layout and light and dark theme from DESIGN.md. Passes `gryphon check`; checked in Chromium (no CSP violations, same-origin requests only).
- G4-11a core `check()` (merged, PR 57): the whole check on in-memory files, shared by the CLI and the playground. Output unchanged.
- G4-11b playground UI (merged, PR 58; approved by Shawn): text areas, file type picker, example, check in the browser with core `check()`, findings, notices, live region. Dogfooded in Chromium.
- Follow-ups from the review of PR 58:
  - Only the light desktop screenshot stays in the repo; the rest are in comments on PRs 56 and 58 (merged, minor PR 62).
  - Dark tint tokens for severity badges in DESIGN.md (merged, PR 63).
  - eslint-plugin-vue for the playground's `.vue` files (merged, PR 64).
- G4-12 offline end-to-end test and bundle size check (merged, PR 65): the built playground in Chrome, network blocked after load, same findings as core `check()`; JavaScript 110.8 KB of 150 KB gzipped. New dev dependency `playwright-core`.
- Next: G4-14 (self-check in CI on playground source). PRs stay under about 500 lines (Shawn, review of PR 43).
- Action fixes from token files the pull request does not touch (merged, PR 70): the Action checks only changed files but reads the rest of the project for token variables and the Tailwind theme. Test proves the same annotations as the CLI.
- CLI with paths reads the rest of the project the same way (merged, PR 72; Shawn's yes on PR 70). Paths outside the current folder get no context.
- Fix suggestions for sizes: a variable whose name says another kind of size is never offered. `margin-top: 16px` in the playground got `var(--text-body-md)`; now `var(--space-md)` (minor PR, bug found in PR 67, Shawn's yes on PR 70).
- Action comment with 0 checked files says "nothing to check", not "No problems found" (minor PR 73; Shawn's review of PR 70). Covers changed files that are all excluded, and `scope: all` with no file to check. Written tests first.
- `@theme` blocks count as token files, like `:root` (merged, PR 74). Follow-up in review (PR 83): no fixes from `@theme reference`, which Tailwind does not write to the page.
- CLI exit codes (merged, PR 75; Shawn's decision on PR 70): a path given on the command line that does not exist exits 2. No CSS, SCSS or Vue files to check exits 0 and says "Nothing to check", also for existing paths with no style files (Shawn, review of PR 75).
- G4-13 worked examples (merged, PR 84): plain CSS, Vue with Tailwind, and the Action, generated by `npm run examples` and checked in CI. First merged as PR 69 into the PR 67 branch, not `main`, so it is brought over again here. The self-check now refuses any `exclude` other than `examples/**` (review of PR 69: excluding `playground/src/App.vue` made it pass). Written tests first. The Action example now shows fixes, since the Action reads token files (PR 70).
- Self-check refuses any `rules` setting in this repo's `gryphon.config.json` (Shawn, review of PR 84): `"off-token": "off"` would hide every error and still pass. Written tests first.
- G4-15 accessibility (in review): axe-core checks every playground state in CI (light and dark, 1280px and 320px, WCAG 2.2 AA), plus a scripted keyboard pass. No violations found. Write-up in `docs/ACCESSIBILITY.md`. New dev dependency `axe-core`. Waiting on Shawn: the screen reader pass (NVDA or VoiceOver), checklist in the write-up.
- Run the playground locally: `npm ci`, then `npm run dev -w playground`, then open http://localhost:5173. One command per line, for Windows PowerShell 5 (minor PR 66).
- `cross-spawn` updated to 7.1.2 and its `audit.yml` acceptance removed (merged, PR 61). The accepted list is now empty. A low `minimatch` advisory (GHSA-3924-r96c-gp9w) remains, below the high threshold; Dependabot will propose the fix.
- Waiting on Shawn: in the repo settings, private vulnerability reporting (PR 29), Dependabot security alerts and updates, and "Tests on Windows (Node 24)" as a required check; optional: run the benchmark on Windows too.
- Session of 2026-12-29:
  - PRs 87, 89, 90 and 91 merged (Dependabot fixes). PR 96 rebuilt the bundle after PR 94 left it stale.
  - PR 97 (in review): PR 95 left two copies of vite, and `vue-tsc` crashed, so `main` is red. The root now pins vite, and CI checks for one vite and one postcss.
  - PR 98 (in review): five subagents in `.claude/agents/`. A catch-up summary is in a comment on PR 98.
  - Already merged, but STATUS did not say so: G4-14 (PR 67), G4-06 (PR 68), G4-15 (axe-core and keyboard checks; only the screen reader pass is left).
  - `@theme` follow-up done (minor PR 100): checked against Tailwind v4.3.5's source. Only `reference` writes no variables, so only it gives no `var()` fixes (since PR 83). Its class fixes stay, because Tailwind still makes those classes. `inline` writes variables like plain `@theme`. PR 68's `exports` points at TypeScript source; it goes into G4-19.
  - G4-16 security review done: `docs/SECURITY-REVIEW.md` (PR 102), 8 findings. Fixed: 1 symlinks only inside the project (PR 103), 2 job summary command injection (PR 105), 3 Markdown injection in the PR comment (PR 106), 4 deep Vue templates (PR 107), 5 glob backtracking and files over 1 MB skipped (PR 108). Left: 6 release gaps (G4-19), 7 `dependabot-bundle.yml` startup failure (waits on Shawn), 8 `minimatch` advisory. Shawn: G4-16 fixes may be `minor-pr`.
  - G4-19 release, in three PRs. PR 110 (merged): the package ships the compiled CLI and library with types, the schema, a README and the licence, and `exports` point to `dist` (the PR 68 fix). CI installs the packed tarball in an empty project (`pack:check`). PR 111 (merged): the public API is only `check`, `parseDesignMd`, two version constants and the types, and a test pins the list. PR 112 (merged): `release.yml`, publishing from a version tag with npm Trusted Publishing and provenance and moving the `v1` tag, plus the `docs/RELEASING.md` checklist. Nothing can publish while the package is `private`; G5-02 removes that.
  - PR 112 merged (release workflow; Shawn kept `npm ci --ignore-scripts` plus `tsc` in the publish job, a documented risk).
  - **Gate 4 approved (PR 114, option A).** CLI, Action and npm pass. G5-01 (playground on Pages) waits for G4-17 and the screen reader pass.
  - G5-02 release PR for npm v1.0.0 (in review, session of 2026-12-30): version 1.0.0, `private` removed, `CHANGELOG.md`, README install from npm. Nothing is published until Shawn gives an explicit go and pushes the tag.
  - Next, in Shawn's order: the `@theme` follow-up, then G4-16 (security review), G4-19 (release workflow), G4-17 (waits for design notes), the Gate 4 review.
- Dependabot fixes (2026-12-21, merged):
  - PR 89: the Action bundle and the playground now take `@vue/compiler-dom` from our package, not the copy npm hoists. `main` shipped 3.5.46 while 3.5.47 was pinned. The build now fails if any bundled package differs from the version our package pins. This is why Dependabot PR 87 (dev tools) failed: only the bundle check, after `vue-tsc` moved the hoisted copy. PR 87 needs no change; re-run its CI once PR 89 is merged.
  - PR 90 (stacked on PR 89, replaces Dependabot PR 88, now closed): postcss 8.5.35, and the root `postcss` override removed, since that override drifted in PR 32 and PR 88. CI now checks that the tree has exactly one postcss.
  - PR 91: `dependabot-bundle.yml` rebuilds `action/dist` on Dependabot npm PRs and starts CI on the new commit. It runs no code the PR changed. It can only be tested after merge.
  - Merge order: 89, then 90, then 91.
- Waiting on Shawn: `main` has no branch protection right now, and the `main` ruleset is disabled (checked 2026-12-21). Required checks are off. Please switch them back on.
- Open question from PR 9: did an editor pop up when Shawn ran Google's CLI? The answer decides whether section B of the issue draft stays.

## Blocked

- The picomatch advisory (dev-only, no fix yet) is accepted; the PR gate now audits runtime dependencies only, and `audit.yml` runs the full audit weekly (PR 25). Shawn: switch on Dependabot security alerts in the repo settings.

## Gate 3: estimated versus actual size

Changed lines per PR, not counting `package-lock.json`, measured with `git diff --numstat` on each merge. Size bands from `docs/BACKLOG.md`: S under 100 lines, M 100 to 300, L about 300.

| Ticket | PR | Estimate | Actual lines | Of which tests | Actual band |
| --- | --- | --- | --- | --- | --- |
| G3-01 scaffold | 3 | S | 199 | 9 | M |
| G3-02 CI workflow | 4 | S | 59 | 0 | S |
| G3-03 core types | 6 | S | 359 | 126 | L |
| G3-04 parser part 1 | 7 | M | 735 | 323 | L, over 2x |
| G3-05 references | 8 | S | 361 | 138 | L |
| G3-06 parser comparison | 9 | S | 179 | 158 | M |
| G3-07 value normalisers | 10 | M | 340 | 165 | L |
| G3-08 matcher | 12 | M | 485 | 228 | L |
| G3-09 CSS and SCSS scanner | 13 | L | 496 | 238 | L, over |
| G3-10 CLI v0 | 14 | M | 571 | 254 | L, over |
| G3-11 dogfooding | 15 | S | 492 | 18 | S in code (14 lines); the rest is the findings log and derived DESIGN.md files |

What this says:

- **8 of 10 code tickets came out at least one band larger than estimated** (G3-11 is mostly docs and is left out of this count). Only G3-02 and G3-09 landed in their band. The estimates were too low, not the work too big.
- **Tests are the main reason.** On average tests are 43% of the lines. The size bands were set before "tests first" and the 80% floor, so they counted code only.
- **Proposal for Gate 4:** keep the bands, but count code only, and expect tests to add about the same again. Under that rule, most Gate 3 tickets would have been in band.

## Minor PRs merged without review

Allowed since PR 4 (CI) merged and its four checks became required on `main`. Since the label rename (PR 39) it is `minor-pr`; earlier rows were labelled `minor`. Each merged only with all four checks green.

| Date | PR | Summary |
| --- | --- | --- |
| 2026-11-15 | #5 | Dependabot for npm and GitHub Actions; accepted minimatch risk documented in SPEC 8.2. |
| 2026-11-16 | #11 | Draft issue for Google's design.md repo (typography references); corrected SPEC 10 and a test comment. Docs only. |
| 2026-11-17 | #16 | `npm run gryphon` for local use, README "Run it locally", CI smoke test of the built CLI, and a path fix for folders outside the current one. |
| 2026-11-17 | #17 | Gate 4 re-ordered by user value, as Shawn decided in PR 15; D1 to D3 marked approved; new ticket G4-23 (scheduler re-run). Docs only. |
| 2026-11-17 | #23 | Windows: `\` accepted in config globs and paths; new "Tests on Windows (Node 24)" CI job (review of PR 21). |
| 2026-11-17 | #24 | README section "Token files and local redefinitions" (review of PR 22); documents the per-block rule in .vue files. Docs only. |
| 2026-11-22 | #28 | G4-07 benchmark: 1,000 generated files timed in CI (limit 15 s, heap 512 MB, no skipped files); measured 1.3 to 1.7 s. SPEC NFR-P1 records the measurement. |
| 2026-11-22 | #29 | G4-18 CONTRIBUTING.md, including the schemaVersion bump rule (review of PR 12); architecture.md runtime dependency list fixed. Docs only. |
| 2026-11-22 | #30 | STATUS update for the 22 November session. Docs only. |
| 2026-11-29 | #39 | Merge-on-green label renamed from `minor` to `minor-pr`, because Dependabot also applies `minor`. Docs only. |
| 2026-11-29 | #40 | Benchmark gets a token file generated from DESIGN.md, so suggested fixes are timed (review of PR 35); fails if no finding has a fix. 2.2 to 3.0 s. |
| 2026-11-29 | #41 | Suggested-fix lookup cached per token: benchmark 2.2 to 3.0 s down to 1.1 to 1.3 s; test helper fixed so tests reuse one fixer. |
| 2026-12-02 | #44 | `audit.yml` lists accepted advisories by id with a reason and review date; unaccepted ones and expired acceptances fail the run. `cross-spawn` accepted until 6 December (Shawn). Workflow and docs only. |
| 2026-12-04 | #49 | README Action example pins `actions/checkout` and gryphon by commit SHA, with the version as a comment (review of PR 48). Docs only. |
| 2026-12-04 | #53 | STATUS update for the 4 December session. Docs only. |
| 2026-12-04 | #54 | Our DESIGN.md: the three `borderColor` component properties removed (not in the spec); borders described in the prose. No more parser warnings. |
| 2026-12-04 | #55 | Fix: since PR 50 the CLI printed a Vue warning ("decodeEntities option is passed but will be ignored") for Vue files. The option is now passed only to Vue's browser build. Test added. |
| 2026-12-08 | #62 | Six playground screenshots removed from the repo and posted in comments on PRs 56 and 58, pinned to a commit on `main`; only the light desktop one stays (review of PR 58). Workflow doc: screenshots go in PRs. |
| 2026-12-08 | #66 | README: commands with options run the built file with `node`, because Windows PowerShell 5 drops a bare `--` and npm then eats the options (a silent false pass with `--design`). Playground build and preview commands added; no `&&` anywhere. Docs only. |
| 2026-12-11 | #76 | Fix suggestions: a size variable named for another kind of size (`--text-body-md` for spacing) is never offered. `margin-top: 16px` now gets `var(--space-md)`. Tests first (bug from PR 67). |
| 2026-12-15 | #73 | Action comment says "nothing to check" when 0 files were checked (every changed file excluded, or `scope: all` found none), not "No problems found". Tests first (review of PR 70). |
| 2026-12-29 | #99 | STATUS update for the 29 December session, with a Waiting on Shawn list at the top. Docs only. |
| 2026-12-29 | #100 | Test that `@theme reference` names still give class fixes (Tailwind makes the classes), and a code comment. Follow-up of PR 83, checked against Tailwind's source. |
| 2026-12-29 | #101 | STATUS: `@theme` follow-up done, next is G4-16. Docs only. |
| 2026-12-29 | #104 | STATUS: G4-16 review and fix 1 in review. Docs only. |
| 2026-12-29 | #105 | G4-16 fix 2: the job summary prints between `::stop-commands::` and a random token, so file names cannot add annotations. Tests first; checked in the real Action log. |
| 2026-12-29 | #106 | G4-16 fix 3: project text in the PR comment and summary is escaped (no mentions, links, images, HTML); file names and fixes in code spans. Tests first. |
| 2026-12-29 | #107 | G4-16 fix 4: Vue templates walked without recursion; 10,000 deep no longer crashes the run. Tests first; shadcn-vue output identical. |
| 2026-12-29 | #108 | G4-16 fix 5: glob matcher without backtracking (same answers as the old regex), and files over 1 MB skipped with a reason. Tests first; shadcn-vue output identical. |
