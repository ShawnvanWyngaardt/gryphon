import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import vue from '@vitejs/plugin-vue';
import { defaultClientConditions, defineConfig, type Plugin } from 'vite';

/**
 * The Content Security Policy from ADR 0006, added to the built page only:
 * the dev server needs inline scripts for hot reload. `connect-src 'none'`
 * means the page cannot send anything anywhere (AC7.2).
 */
const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "font-src 'self'",
  "img-src 'self' data:",
  "connect-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

const csp = (): Plugin => ({
  name: 'gryphon-csp',
  apply: 'build',
  transformIndexHtml: (html) =>
    html.replace(
      '<meta charset="utf-8" />',
      `<meta charset="utf-8" />\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`,
    ),
});

/** The fonts' SIL Open Font License travels with the font files (OFL 1.1, condition 2). */
const fontLicenses = (): Plugin => ({
  name: 'gryphon-font-licenses',
  apply: 'build',
  generateBundle() {
    for (const font of ['atkinson-hyperlegible-next', 'atkinson-hyperlegible-mono']) {
      const file = fileURLToPath(
        new URL(`../node_modules/@fontsource/${font}/LICENSE`, import.meta.url),
      );
      this.emitFile({
        type: 'asset',
        fileName: `licenses/${font}.txt`,
        source: readFileSync(file, 'utf8'),
      });
    }
  },
});

/**
 * Resolved from the gryphon-designmd package, not the repo root: npm may
 * hoist another tool's copy to the root (vue-tsc brings its own), and the
 * playground must use the version the package pins, like the CLI.
 */
const compilerDom = join(
  dirname(
    createRequire(
      fileURLToPath(new URL('../packages/gryphon-designmd/package.json', import.meta.url)),
    ).resolve('@vue/compiler-dom/package.json'),
  ),
  'dist/compiler-dom.esm-browser.prod.js',
);

export default defineConfig({
  // Relative paths, so the site works under any GitHub Pages path (ADR 0006).
  base: './',
  plugins: [vue(), csp(), fontLicenses()],
  resolve: {
    // Bundle gryphon-designmd from its source, so no build is needed first
    // (G4-19). npm users get `dist`, through the default condition.
    conditions: ['gryphon-source', ...defaultClientConditions],
    alias: {
      // Vue's browser build of the template parser has no Babel (ADR 0004).
      '@vue/compiler-dom': compilerDom,
    },
  },
  build: {
    // No inline scripts or styles, so the strict CSP holds.
    assetsInlineLimit: 0,
    modulePreload: { polyfill: false },
  },
});
