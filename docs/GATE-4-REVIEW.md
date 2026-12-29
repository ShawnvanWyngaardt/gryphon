# Gate 4 review: release candidate

Date: 2026-12-29. Gate 4 asks for four things: a security review, an accessibility review, a design critique, and being ready to deploy (`docs/claude/workflow.md`).

**Short answer:** the CLI, the Action and the npm package are ready for release. The playground is not ready to launch yet. Its design critique (G4-17) and the screen reader pass (part of G4-15) both wait on Shawn.

## Decision

**Approved by Shawn on 2026-12-29, as option A.** The CLI, the Action and npm pass Gate 4, so G5-02 (npm v1.0.0) and G5-03 (Marketplace) may start. G5-01 (the playground on Pages) waits until G4-17 (the design critique) and the screen reader pass are done. Every public step in Gate 5 still needs Shawn's explicit go in a PR comment first.

## The four gate criteria

| Criterion | State | Where |
| --- | --- | --- |
| Security review | Done. 8 findings. The 5 that need code are fixed. | `docs/SECURITY-REVIEW.md`, PRs 102 to 108 |
| Accessibility review | Partly done. axe-core (WCAG 2.2 AA) and a keyboard pass run in CI on every playground state, with no violations. The screen reader pass (NVDA or VoiceOver) is still to do. | `docs/ACCESSIBILITY.md`, PR 85 |
| Design critique | Not started. It waits on Shawn's notes. | G4-17 |
| Deploy ready | npm and the Action: yes, once Shawn changes the settings in `docs/RELEASING.md`. Playground: it builds and passes its checks, but the Pages workflow is G5-01. | PRs 110 to 112 |

## Tickets

| Ticket | State | PRs |
| --- | --- | --- |
| G4-01 Vue scanner | Done | 18 |
| G4-21 D2: skip categories without tokens | Done | 19 |
| G4-20 D1: first font family only | Done | 20 |
| G4-04 Config file | Done | 21 |
| G4-22 D3: custom properties outside token files | Done | 22 |
| G4-23 Scheduler re-run | Done | 34 |
| G4-03 Ignore comments | Done | 27 |
| G4-05 Suggested fixes | Done | 35 |
| G4-24 Missing-file hints | Done | 36 |
| G4-02a, G4-02b Tailwind | Done | 42, 43 |
| G4-08, G4-09 GitHub Action | Done | 45, 46, 48 |
| G4-10, G4-11 Playground | Done | 56, 57, 58 |
| G4-12 Offline test and size check | Done | 65 |
| G4-14 Self-check on playground source | Done | 67 |
| G4-06 JSON schema in the package | Done | 68, then fixed in 110 |
| G4-07 Benchmark | Done | 28 |
| G4-13 README and worked examples | Done | 84 |
| G4-15 Accessibility | Screen reader pass left (Shawn) | 85 |
| G4-16 Security review | Done | 102 to 108 |
| G4-17 Design critique | Waits on Shawn's notes | |
| G4-18 CONTRIBUTING.md | Done | 29 |
| G4-19 Release workflow | Done | 110, 111, 112 |

## Where things stand, in numbers

- **Tests:** 539 pass, on Node 22, 24 and 26 and on Windows. Coverage is above 80% on the parser, scanners, value normalisers, matcher and fixes.
- **Real projects:** shadcn-vue (10,976 files, about 1.3 s), the club shift scheduler (28 files) and VitePress. Every refactor or bundle change was compared before and after on shadcn-vue, and the output was identical.
- **Benchmark:** 1,000 generated files take 1.1 to 1.7 s in CI, against a 15 s limit and a 512 MB heap.
- **Playground:** 111 KB of JavaScript gzipped, against a 150 KB limit. Tested offline after load.
- **Package:** 48.8 KB packed in 51 files. CI installs it in an empty project and checks the command, the import, the types and the schema.
- **Public API:** `check`, `parseDesignMd`, two version constants and the types. A test pins the list.

## Known risks going into Gate 5

1. **`main` has no enforced checks.** The ruleset is disabled. PRs 94, 95, 98 and 99 merged with a red check, and in two cases `main` broke. The release workflow checks that a tag is on `main`, which only helps if `main` is protected. Recommendation: turn the ruleset on before the first release.
2. **`dependabot-bundle.yml` ends in `startup_failure`** on every run (security finding 7). Until it works, a Dependabot update to a bundled package needs a hand-made bundle rebuild. The cause needs the error text from the run page, which only Shawn can see.
3. **Very deep or large inputs.** Files over 1 MB are skipped with a notice. Vue's own parser is still slow on deeply nested templates under 1 MB: about 5 s at 0.8 MB.
4. **The release workflow has never run.** Its first run will be v1.0.0. If verify fails, nothing is published.
5. **Accepted risk in the publish job:** `tsc` runs while the job can mint an npm token (Shawn, PR 112).
6. **Low `minimatch` advisory** in a dev tool (security finding 8). It is below the audit threshold, and the fix waits on Dependabot.
