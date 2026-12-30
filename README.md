![James the Gryphon, an armoured gryphon on a castle wall, watches a horde of goblins carrying error signs and off-brand colour swatches climb the wall towards a neon city.](docs/assets/banner.jpg)

# James the Gryphon

James the Gryphon checks whether your UI code still follows your DESIGN.md. It reads the design tokens in your project's [DESIGN.md](https://github.com/google-labs-code/design.md) and scans your CSS, SCSS, Vue and Tailwind code for colours, fonts, font sizes, spacing and corner radii that are not in those tokens. For each one it tells you the file, the line, the nearest token and how to fix it. It will run as a CLI, as a GitHub Action that checks the files a pull request touches, and as a browser playground where nothing you paste ever leaves your machine. The project is in development: see [docs/SPEC.md](docs/SPEC.md) and [docs/STATUS.md](docs/STATUS.md).

Built by Claude Code. Directed and reviewed by Shawn.

## Install

You need Node 22.13 or newer. Install it in your project as a dev dependency:

```bash
npm install --save-dev gryphon-designmd
```

Then check the project, from its root folder:

```bash
npx gryphon-designmd check
```

The command is called `gryphon`, and `npx gryphon-designmd` runs it. Do not run `npx gryphon`: that downloads an unrelated package. Every release is published from GitHub Actions with npm provenance, so npm shows which commit and workflow built it.

## Run it from source

To work on gryphon itself, run it from a clone of this repo, in the repo's root folder.

```bash
npm ci
```

```bash
npm run build
```

```bash
npm run gryphon -- check
```

The `--` passes the rest to the CLI. The commands here are written for Windows PowerShell 5 as well: one per line, no `&&`.

Windows PowerShell 5 removes a bare `--` before npm sees it, so npm takes any option after it for itself. `--help` then shows npm's help, and `--design` is silently dropped. To pass options, run the built file with `node`, which works in every shell. This lists the options:

```bash
node packages/gryphon-designmd/dist/src/cli/main.js --help
```

To run the CLI in a GitHub Actions job of your own, use `--format github`. Findings then show as annotations on the files and lines, and notices as notices. The plain text format can be misread by other tools in the job: `actions/setup-node` registers a matcher for ESLint's output that turns our text lines into errors without a file. The GitHub Action (below) does this for you.

Run from the repo root, the CLI checks the repo, so paths are relative to it. When you pass paths inside the current folder, only those are checked, but the other files are still read for their token variables, so the suggested fixes are the same as for a whole run. To check another project, pass its folder and its DESIGN.md:

```bash
node packages/gryphon-designmd/dist/src/cli/main.js check ../my-app/src --design ../my-app/DESIGN.md
```

Or run the built file from inside the other project, so paths in the report are relative to it. This is also the way to get fixes from token files outside the paths you pass:

```bash
node /path/to/gryphon/packages/gryphon-designmd/dist/src/cli/main.js check
```

It checks `.css`, `.scss` and `.vue` files: Vue `<style>` blocks (CSS and SCSS), static `style` attributes and, in Tailwind projects, static `class` attributes. See "Tailwind classes" below.

To try the browser playground locally, run this and open http://localhost:5173:

```bash
npm run dev -w playground
```

To see the built playground as users will get it, with its Content Security Policy, build it, then preview it at http://localhost:4173:

```bash
npm run build -w playground
```

```bash
npm run preview -w playground
```

Everything runs in your browser: nothing you paste is sent anywhere.

**Do not use `npx gryphon`.** Before our package is published, `npx` cannot find a local command with that name, so it downloads an unrelated npm package called `gryphon` instead. After release, the command will be `npx gryphon-designmd`.

## Worked examples

Each shows the input files, the command and the real output. CI runs the CLI on them, so they always match what gryphon prints today.

- [Plain CSS](examples/plain-css/README.md): errors, warnings with fixes, a notice and an ignore comment.
- [A Vue component with Tailwind classes](examples/vue-tailwind/README.md): `class` attributes, `@theme` names and a `<style>` block.
- [The GitHub Action on a pull request](examples/github-action/README.md): annotations and the job summary.

## Suggested fixes

When a value can be replaced by a variable, gryphon says which one, for example:

```text
  3:12  warning  raw-token-value  8px is the value of spacing.space-2: use the token instead. Fix: var(--space-2)
```

The fix is text only. gryphon never edits your files. In the JSON report it is the `fix` field.

By default the fix names **your project's own variable** with the token's value, from your token files (see "Token files and local redefinitions" above):

- A variable defined in `:root` or `html` is preferred, because it works everywhere. If the only one is defined under another selector, such as `.coord`, the message says the fix works only inside it.
- For sizes, the variable must also be named after the token, such as `--space-2` for `spacing.space-2`. A size alone does not say whether it is spacing or a radius.
- An error gets a fix only when it is a colour that looks the same as a token, with the same opacity. For any other error, the nearest token is a different value, so using it would change the page.

When a value equals a token but **no variable has that value**, gryphon does not list each one. It prints one notice per token instead:

```text
38 values in 19 files equal typography.secondary.fontSize (14px), but no CSS variable in your token files has that value. They are not listed one by one: define a variable for it to get a fix on each line.
```

These values do not count as warnings. Add the variable to a token file and they are listed again, each with its fix.

With `--format json`, these notices are in the report's `notices` list, together with the notices for categories DESIGN.md has no tokens for. Each has a `kind` (`no-variable` or `category-not-checked`), its details and the same `message` as printed. See "JSON report" below.

If your CSS comes from `npx @google/design.md export --format css-tailwind`, set `"fixNaming": "google"`. Fixes then use that export's names, such as `var(--color-primary)` or `var(--text-body-md)`, and every value is listed.

## Tailwind classes

In a Tailwind project, gryphon reads the classes in your Vue templates and in `@apply`, and checks each class by the CSS value it stands for:

```text
  2:20  error  off-token  p-[13px] (13px) is not a DESIGN.md spacing value. Nearest token: spacing.md (16px), 3px away.
```

- **Which projects:** gryphon reads classes only when a checked CSS file loads Tailwind (`@import "tailwindcss"` or `@tailwind`), or `package.json` lists `tailwindcss`. In other projects a class such as `p-4` may mean something else, for example in Bootstrap. To decide yourself, set `"tailwind": true` or `false` in the config.
- **Where classes are read:** static `class` attributes, the plain string literals in a bound `:class` (such as `['p-4', on ? 'bg-black' : '']`), and `@apply` in CSS, SCSS and Vue style blocks. Classes built at run time, such as `` `p-${size}` `` or a variable, are not read.
- **What is checked:** spacing (`p-4`, `-mt-2`, `gap-x-3`), radius (`rounded-lg`), font sizes (`text-sm`), colours (`bg-indigo-500`, `text-white/50`) and arbitrary values (`p-[13px]`, `bg-[#6366f1]`, `font-['Inter']`). Variants such as `md:` and `hover:`, `!` and opacity such as `/50` are understood.
- **Your `@theme` names are your tokens.** A class built from a name in your `@theme`, such as `bg-primary` or `rounded-lg`, is never reported, whatever its value. Other classes are checked with Tailwind's default theme (v4.3.5). If your `@theme` clears a namespace (`--color-*: initial`), its default classes are not judged, because they do not exist in your project.
- **Not checked:** `rounded-none` and `rounded-full` (square and pill, not sizes), `font-sans`, `font-serif` and `font-mono` (each starts with a system font), and anything with `var()` or `calc()`.
- **Fixes use your theme names.** When a class equals a token and a `@theme` name has that value, the fix swaps the value and keeps the variants: `md:hover:bg-[#ffffff]` becomes `md:hover:bg-background`. Theme values are read from `:root` and `html`, so a class with a `dark:` variant gets no fix. Without a matching name, the class is counted in the per-token notice described under "Suggested fixes".
- **Spacing and font sizes need tokens.** Many Tailwind projects use Tailwind's own spacing and type scale without naming the steps. If DESIGN.md lists no spacing or font size tokens, those classes are not checked (you get a notice saying so).

## GitHub Action

Add this workflow to check every pull request:

```yaml
name: gryphon
on: pull_request
permissions:
  contents: read
  pull-requests: write
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - uses: ShawnvanWyngaardt/gryphon@6b18747838d8872186407d432205f6e1f719c60c # main, until v1 is released
```

Both actions are pinned to a commit SHA, with the version as a comment. A tag can be moved to other code later; a SHA cannot, so copy it as it is. Until the first release there is no `v1` tag, so the example pins a commit on `main`. Dependabot can keep pinned SHAs up to date.

What it does on a pull request:

- **Checks only the CSS, SCSS and Vue files the pull request adds or changes.** Findings anywhere in those files are shown, including older ones, and the results say so.
- **Annotations** on the lines, a **job summary** with every finding, and **one comment** on the pull request, which later pushes update instead of adding new ones.
- **Fails the check when there are errors.** Warnings do not fail it.
- **On a pull request from a fork**, the token cannot comment. The Action says so in the log and still gives annotations and the job summary. It does not fail for that.
- Your code never leaves the runner. The only network calls go to the GitHub API: listing the pull request's files and posting the comment.

**Permissions:** `contents: read` to check out the code, and `pull-requests: write` to list the files and comment. With `pull-requests: read` it still works, without the comment.

| Input | Default | Meaning |
| --- | --- | --- |
| `design` | `DESIGN.md` | Path to DESIGN.md. |
| `config` | `gryphon.config.json` | Path to the config file. |
| `scope` | `changed` | `changed`: the files the pull request touches. Other files are still read for their token variables, so fixes match the CLI. `all`: the whole repository. |
| `fail-on` | `error` | `error`: fail when there are errors. `never`: only report. |
| `comment` | `true` | `false`: no pull request comment. |
| `token` | `github.token` | The token for the GitHub API. |

## Ignore comments

To accept a value on purpose, put an ignore comment above it. A reason after a colon is optional but helps reviewers:

```css
.partner-logo {
  /* gryphon-ignore-next-line: partner brand colour, not ours */
  color: #e4002b;
}
```

| Comment | Effect |
| --- | --- |
| `gryphon-ignore-next-line` | Ignores findings on the next line. |
| `gryphon-ignore-file` | Placed before any rule, ignores the whole file. In a `.vue` file, an HTML comment before the first block ignores the file; inside a `<style>` block it ignores that block only. |

They work in CSS comments (`/* */`), SCSS comments (`//`) and, in Vue templates, HTML comments (`<!-- -->`). The spelling must be exact, so a typo is not silently accepted. Every ignored finding is counted: the report says, for example, "1 suppressed by ignore comments.", and the JSON report has `summary.suppressed`.

## JSON report

`--format json` prints one JSON object on stdout, for other tools to read. Notices also go to stderr as text, so stdout stays valid JSON. The exit code is the same as with text output: 0 no errors, 1 errors (or more warnings than `--max-warnings`), 2 could not run (for example, a path that does not exist). When there are no CSS, SCSS or Vue files to check, the CLI says "Nothing to check" and exits 0.

```bash
npm run gryphon -- check --format json
```

A report for one CSS file with one off-token colour and one raw spacing value:

```json
{
  "schemaVersion": 1,
  "tool": { "name": "gryphon-designmd", "version": "1.0.0" },
  "designFile": "DESIGN.md",
  "summary": { "files": 1, "errors": 1, "warnings": 0, "suppressed": 0, "skipped": 0 },
  "findings": [
    {
      "file": "card.css",
      "line": 2,
      "column": 10,
      "property": "color",
      "value": "#4f46e5",
      "category": "color",
      "rule": "off-token",
      "severity": "error",
      "nearest": { "path": "colors.primary", "value": "#1B1A17", "distance": 0.3761 },
      "fix": null,
      "message": "#4f46e5 is not a DESIGN.md colour, and no token is close. Nearest is colors.primary (#1B1A17). If this colour is intended, add it to DESIGN.md.",
      "approximate": false
    }
  ],
  "skipped": [],
  "notices": [
    {
      "kind": "no-variable",
      "token": "spacing.md",
      "value": "16px",
      "count": 1,
      "files": 1,
      "message": "1 value in 1 file equals spacing.md (16px), but no CSS variable in your token files has that value. They are not listed one by one: define a variable for it to get a fix on each line."
    }
  ]
}
```

| Field | What it holds |
| --- | --- |
| `schemaVersion` | `1`. Read it first: a new version means the shape changed. |
| `summary` | Counts: files checked, errors, warnings, findings suppressed by ignore comments, files skipped. |
| `findings` | One per value, sorted by file, line and column. `line` and `column` start at 1. `rule` is `off-token` (not a token value, an error) or `raw-token-value` (a token's value written out, a warning). `severity` follows your `rules` setting. |
| `nearest` | The closest token, or `null`. `distance` is in OKLab units for colours and in px for sizes, 0 for an exact match. |
| `fix` | The suggested replacement, such as `var(--space-md)`, or `null`. |
| `approximate` | `true` when an `em` value was involved: em is measured against the root font size. |
| `skipped` | Files that could not be read or parsed, or are larger than 1 MB, with the reason. |
| `notices` | Not findings. `category-not-checked`: DESIGN.md has no tokens for a category. `no-variable`: values equal to a token, with no CSS variable to use instead. |

The schema is a JSON Schema (draft 2020-12) in the package, at `gryphon-designmd/schema/report-v1.schema.json`. To validate a report in a Node tool:

```js
import { createRequire } from 'node:module';
const schema = createRequire(import.meta.url)('gryphon-designmd/schema/report-v1.schema.json');
```

Version 1 is fixed since the first npm release (1.0.0). Any change to the report gets a new `schemaVersion` and a new schema file, and the old one stays published. The rule is in [CONTRIBUTING.md](CONTRIBUTING.md).

## Use it as a library

The package also exports the checker itself, for other tools. It runs in Node and in the browser, with no file system: you pass the text of each file.

```js
import { check, parseDesignMd } from 'gryphon-designmd';

const parsed = parseDesignMd(designMdText);
if (parsed.ok) {
  const report = check({
    designPath: 'DESIGN.md',
    tokens: parsed.tokens,
    files: [{ path: 'src/a.css', text: cssText }],
    toolVersion: '1.0.0',
  });
  console.log(report.summary);
}
```

The report has the same shape as `--format json`. TypeScript types ship with the package.

## Configuration

Without paths, gryphon checks every `.css`, `.scss` and `.vue` file in the folder, following `.gitignore` in a git repository and skipping `node_modules`, `dist`, `build` and `coverage`. A symlink is followed only if it points inside the project; a link that leads outside is not read, and gryphon names it in a notice.

Everything works without a config file. To change the defaults, add `gryphon.config.json` to your project root, or pass `--config <path>`. It is plain JSON: it is read, never run. Every field is optional:

```json
{
  "design": "docs/DESIGN.md",
  "include": ["src/**"],
  "exclude": ["**/legacy/**"],
  "tokenSources": ["src/styles/tokens.css"],
  "rootPx": 16,
  "rules": { "raw-token-value": "off", "off-token": "error" },
  "fixNaming": "project",
  "tailwind": true
}
```

| Field | Meaning |
| --- | --- |
| `design` | Path to DESIGN.md. `--design` wins over it. |
| `include` | Only check files matching one of these globs. |
| `exclude` | Do not check files matching one of these globs. |
| `tokenSources` | Files where your tokens are defined. See "Token files and local redefinitions" below. |
| `rootPx` | Pixels per `rem` and `em`. Default 16. |
| `rules` | `"error"`, `"warning"` or `"off"` for `off-token` and `raw-token-value`. |
| `fixNaming` | How suggested fixes name variables: `"project"` (default) or `"google"`. See "Suggested fixes" below. |
| `tailwind` | `true` or `false`: check Tailwind classes or not. Without it, gryphon detects Tailwind. See "Tailwind classes" below. |

Globs support `**` (any folders), `*` (anything in one folder) and `?` (one character), with `/` between folders.

### Token files and local redefinitions

A colour defined in a custom property outside your token files is a local redefinition, for example `--hero-orange: #f34213` in a component. gryphon checks it like any hard-coded colour: a copy of a token's value is a warning, and any other colour is an error.

Which files count as token files:

- **Without `tokenSources`:** any CSS or SCSS file with a `:root` rule or a Tailwind `@theme` block that defines custom properties. `@theme` counts with any option, such as `@theme inline`. Variables in `@theme reference` give no suggested fixes, because Tailwind does not write them to the page. In a `.vue` file, each `<style>` block is judged on its own: a `<style>` block with a `:root` rule or an `@theme` block counts as a token source, but the component's other style blocks are still checked.
- **With `tokenSources`:** exactly the files that match its globs, and nothing else. A `:root` block anywhere else is then checked too.

Only colours in custom properties are checked. A size such as `--card-gap: 13px` could be spacing, a radius or a font size, so it is left alone. SCSS `$variables` are not checked.
