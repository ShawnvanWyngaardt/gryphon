import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import vue from '@vitejs/plugin-vue';
import { defineConfig, type Plugin } from 'vite';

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

export default defineConfig({
  // Relative paths, so the site works under any GitHub Pages path (ADR 0006).
  base: './',
  plugins: [vue(), csp(), fontLicenses()],
  resolve: {
    alias: {
      // Vue's browser build of the template parser has no Babel (ADR 0004).
      '@vue/compiler-dom': fileURLToPath(
        new URL(
          '../node_modules/@vue/compiler-dom/dist/compiler-dom.esm-browser.prod.js',
          import.meta.url,
        ),
      ),
    },
  },
  build: {
    // No inline scripts or styles, so the strict CSP holds.
    assetsInlineLimit: 0,
    modulePreload: { polyfill: false },
  },
});
