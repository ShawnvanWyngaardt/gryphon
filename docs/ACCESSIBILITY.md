# Accessibility

Ticket G4-15. Covers NFR-A1 to NFR-A5 in `docs/SPEC.md`. Last updated: 2026-12-15.

The target is WCAG 2.2 AA for the playground. It has one page.

## Summary

| Requirement | How it is checked | Result |
| --- | --- | --- |
| NFR-A1 WCAG 2.2 AA | axe-core in CI, plus the passes below | No automated violations. Manual parts below. |
| NFR-A2 axe-core in CI, fail on any violation | `playground/e2e/a11y.e2e.ts`, run by `npm run e2e -w playground` | 20 page checks pass |
| NFR-A3 keyboard pass | Scripted in the same file, and written up below | Pass |
| NFR-A3 screen reader pass | By hand, with NVDA or VoiceOver | **Not done yet.** Needs a person. See the checklist. |
| NFR-A4 live region and focus | Scripted: focus lands on "Report", status holds the count | Pass |
| NFR-A5 CLI not colour alone | Existing CLI test (AC5.4): labels "error" and "warning" always printed, `NO_COLOR` respected | Pass |

## What CI checks

The test runs on the built playground in Chrome, after `npm run build -w playground`.

axe-core runs with the WCAG 2.0, 2.1 and 2.2 A and AA rules. It checks each of these page states:

- before a check
- findings and notices (the built-in example)
- no problems found
- code not checked (a CSS syntax error)
- DESIGN.md could not be read

Each state is checked in light and dark mode, at 1280px and at 320px wide. That is 20 runs. Any violation fails CI.

A separate test makes sure the page does not scroll sideways at 320px (WCAG 1.4.10 Reflow).

To prove the test can fail, a faint paragraph and an unlabelled input were added to the page by hand. axe reported both (`color-contrast` and `label`). That change was not committed.

## Keyboard pass

Scripted in `a11y.e2e.ts`, so it runs on every PR.

Tab order from the top of the page:

1. DESIGN.md text area
2. Code text area
3. File type (one stop for the group, arrow keys move between CSS, SCSS and Vue)
4. Check button
5. Load example button
6. "DESIGN.md format" link
7. "ShawnvanWyngaardt/gryphon" link

Every stop shows a 2px solid focus outline (DESIGN.md: focus is a 2px ink outline). Tab leaves the text areas, so there is no keyboard trap. Pressing Enter on Check moves focus to the "Report" heading, and the status line shows the count, for example "3 errors, 1 warning."

There is no skip link. With two text areas before the buttons, a keyboard user needs four Tab presses to reach Check. WCAG 2.4.1 is still met, because the page has landmarks (banner, main, contentinfo) and labelled regions.

## What a screen reader gets

From Chrome's accessibility tree after a check of the example:

- banner with heading level 1 "James the Gryphon"
- main with three labelled regions: "DESIGN.md", "Code", "Report"
- each text area is named by its heading label; the DESIGN.md one also has a hint
- group "File type" with three radio buttons
- in "Report": heading level 2, then status "3 errors, 1 warning.", then a list with one item per finding: severity word, line and column, message, and the fix when there is one
- heading level 3 "Notices" and its list
- contentinfo with two links

The tree is what screen readers read from, but it does not show how a real screen reader speaks it. That needs the manual pass.

## Findings

None of these break WCAG 2.2 AA.

1. **Same count, no new announcement.** The status line is a live region. If a second check gives the same count, its text does not change, so screen readers may not read it again. Focus still moves to "Report", which is announced. The screen reader pass should say whether this is a real problem. If it is, the fix is small: clear the status, then set it on the next tick.
2. **Focus move and live region at the same time.** After Check, focus moves to the heading and the status changes in the same moment. Some screen readers read only one of the two. Only a real screen reader can tell.
3. **AAA contrast (not a target).** axe's AAA rule (7:1 contrast) flags the grey lede and the secondary text in light mode, and the warning badge in dark mode. AA (4.5:1) passes everywhere. No change planned.
4. **Best-practice rules.** axe's best-practice rules (not part of WCAG) found no problems, and axe had no "needs review" items. They are not run in CI, so a new best-practice rule in a later axe version cannot block a PR.

## Screen reader checklist (to do by hand)

Use NVDA with Firefox or Chrome on Windows, or VoiceOver with Safari on macOS. Build and run the playground: `npm ci`, then `npm run dev -w playground`, then open http://localhost:5173. About 15 minutes.

| # | Step | Expected | Result |
| --- | --- | --- | --- |
| 1 | Load the page, read from the top | Title, intro, then the DESIGN.md region | |
| 2 | Move to the DESIGN.md text area | "DESIGN.md, edit text" and the hint about YAML front matter | |
| 3 | Move to File type | "File type, grouping", then "CSS, radio button, checked, 1 of 3" | |
| 4 | Press Load example, then Check | "Report, heading level 2", and "3 errors, 1 warning" | |
| 5 | Press Check again without changes | Something is announced (see finding 1) | |
| 6 | List the headings (NVDA: Insert+F7; VoiceOver: rotor) | James the Gryphon, DESIGN.md, Code, Report, Notices | |
| 7 | Read the first finding in the list | "warning", line and column, message, fix | |
| 8 | Clear the DESIGN.md text area, press Check | "DESIGN.md could not be read" | |
| 9 | Use landmarks to jump to main and the footer | Both reachable | |

Screen reader and browser used: (fill in)

Date and person: (fill in)
