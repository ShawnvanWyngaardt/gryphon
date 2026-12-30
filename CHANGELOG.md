# Changelog

Changes to the npm package `gryphon-designmd` and the GitHub Action. Versions follow semver. The public API is the `gryphon` command and its options, exit codes and output, the `gryphon.config.json` fields, the ignore comments, the JSON report (`schemaVersion` 1), and the exports of the package (`check`, `parseDesignMd`, `SPEC_VERSION`, `REPORT_SCHEMA_VERSION` and the types). CONTRIBUTING.md says what counts as a breaking change.

## 1.0.0

The first release.

- **Checks** CSS, SCSS and Vue files against the tokens in `DESIGN.md`: colours, font families, font sizes, spacing and radius. A value equal to a token is a warning, any other hard-coded value is an error, and each finding names the nearest token.
- **Vue:** `<style>` blocks (CSS and SCSS), `style` attributes, and, in Tailwind projects, static and `:class` classes.
- **Tailwind v4:** classes are resolved with the default theme and the project's own `@theme`, including `@apply`.
- **Suggested fixes** use the project's own CSS variable for a token, or a Tailwind class.
- **Config file** `gryphon.config.json`: `design`, `include`, `exclude`, `tokenSources`, `rootPx`, `rules`, `fixNaming` and `tailwind`.
- **Ignore comments:** `gryphon-ignore-next-line` and `gryphon-ignore-file`. Suppressed findings are counted.
- **Output:** text, JSON (with a published JSON Schema) and GitHub annotations (`--format github`).
- **GitHub Action:** checks the files a pull request changes, with annotations, a job summary and one updating pull request comment.
- **Library:** `check()` and `parseDesignMd()` run in Node and in the browser, with TypeScript types.
- **Safe on untrusted code:** files are read as text and never run. Symlinks are followed only inside the project. Files over 1 MB are skipped with a reason. Nothing leaves your machine.
