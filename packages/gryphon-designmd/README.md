# gryphon-designmd

Checks UI code against the design tokens in a `DESIGN.md` file. It finds hard-coded colours, fonts, font sizes, spacing and radius values in CSS, SCSS and Vue files that are not in the design tokens, and suggests the variable to use instead.

```bash
npm install --save-dev gryphon-designmd
```

```bash
npx gryphon-designmd check
```

The command is `gryphon`. With the package installed, `npx gryphon-designmd` runs it. Do not run `npx gryphon`: that downloads an unrelated package.

It reads files as text only. It never runs project code, and nothing leaves your machine.

Usage, configuration, the JSON report, the library API (`check`, `parseDesignMd`) and the GitHub Action are documented in the [main README](https://github.com/ShawnvanWyngaardt/gryphon#readme).

MIT licence.
