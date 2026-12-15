import axe from 'axe-core';
import type { Browser, Page } from 'playwright-core';
import type { PreviewServer } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { EXAMPLE } from '../src/example.js';
import { launch, serve } from './harness.js';

/**
 * G4-15: axe-core on the built playground (NFR-A2), and a scripted
 * keyboard pass (NFR-A3, NFR-A4). Every state the page can show is
 * checked in light and dark mode, at desktop width and at 320px
 * (WCAG 1.4.10 Reflow). Run after `npm run build -w playground`.
 */

/** WCAG 2.0, 2.1 and 2.2, levels A and AA (NFR-A1). */
const WCAG_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

const CLEAN_CSS = '.card {\n  color: var(--color-ink);\n}\n';

/** How to bring the page into each state it can show. */
async function showFindings(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Load example' }).click();
  await page.getByRole('button', { name: 'Check' }).click();
}

const STATES: Record<string, (page: Page) => Promise<void>> = {
  'before a check': async () => {},
  'findings and notices': showFindings,
  'no problems found': async (page) => {
    await page.getByRole('button', { name: 'Load example' }).click();
    await page.getByRole('textbox', { name: 'Code' }).fill(CLEAN_CSS);
    await page.getByRole('button', { name: 'Check' }).click();
  },
  'code not checked': async (page) => {
    await page.getByRole('button', { name: 'Load example' }).click();
    await page.getByRole('textbox', { name: 'Code' }).fill('.card { color: ');
    await page.getByRole('button', { name: 'Check' }).click();
  },
  'DESIGN.md could not be read': async (page) => {
    await page.getByRole('textbox', { name: 'DESIGN.md' }).fill('---\ncolors: [\n---\n');
    await page.getByRole('button', { name: 'Check' }).click();
  },
};

const SCHEMES = ['light', 'dark'] as const;
const VIEWPORTS = { desktop: { width: 1280, height: 800 }, '320px': { width: 320, height: 640 } };

let server: PreviewServer;
let browser: Browser;
let url: string;

beforeAll(async () => {
  ({ server, url } = await serve());
  browser = await launch();
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await server?.close();
});

async function open(
  scheme: (typeof SCHEMES)[number],
  viewport: { width: number; height: number },
): Promise<Page> {
  const page = await browser.newPage({ colorScheme: scheme, viewport });
  await page.goto(url, { waitUntil: 'networkidle' });
  return page;
}

/** Runs axe in the page and gives one line per violation, so a failure reads well. */
async function violations(page: Page): Promise<string[]> {
  // evaluate() is not bound by the page's CSP, so axe needs no exception in it.
  await page.evaluate(axe.source);
  const results = await page.evaluate(
    (tags) => (window as unknown as { axe: typeof axe }).axe.run(document, { runOnly: tags }),
    WCAG_AA,
  );
  return results.violations.flatMap((v) =>
    v.nodes.map((n) => `${v.id}: ${n.target.join(' ')}: ${n.failureSummary ?? v.help}`),
  );
}

describe('axe-core, WCAG 2.2 AA (G4-15, NFR-A2)', () => {
  for (const scheme of SCHEMES) {
    for (const [size, viewport] of Object.entries(VIEWPORTS)) {
      for (const [state, reach] of Object.entries(STATES)) {
        it(`${state}, ${scheme} mode, ${size}`, async () => {
          const page = await open(scheme, viewport);
          await reach(page);
          expect(await violations(page)).toEqual([]);
          await page.close();
        });
      }
    }
  }

  it('fits 320px without sideways scrolling (WCAG 1.4.10)', async () => {
    const page = await open('light', VIEWPORTS['320px']);
    await showFindings(page);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);
    await page.close();
  });
});

/** A short name for the focused element: its role and accessible name. */
async function focused(page: Page): Promise<string> {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (el === null || el === document.body) return 'body';
    const label =
      (el as HTMLInputElement).labels?.[0]?.textContent?.trim() ?? el.textContent?.trim() ?? '';
    return `${el.tagName.toLowerCase()} ${label}`;
  });
}

describe('keyboard only (G4-15, NFR-A3, NFR-A4)', () => {
  it('reaches every control in reading order, each with a visible focus outline', async () => {
    const page = await open('light', VIEWPORTS.desktop);
    const stops: string[] = [];
    for (let i = 0; i < 7; i += 1) {
      await page.keyboard.press('Tab');
      stops.push(await focused(page));
      const outline = await page.evaluate(() => {
        const style = getComputedStyle(document.activeElement as Element);
        return `${style.outlineStyle} ${style.outlineWidth}`;
      });
      expect(outline, stops.at(-1)).toBe('solid 2px');
    }
    expect(stops).toEqual([
      'textarea DESIGN.md',
      'textarea Code',
      'input CSS',
      'button Check',
      'button Load example',
      'a DESIGN.md format',
      'a ShawnvanWyngaardt/gryphon',
    ]);
    await page.close();
  });

  it('runs a check from the keyboard, then moves focus to the report and announces the count', async () => {
    const page = await open('light', VIEWPORTS.desktop);
    await page.getByRole('button', { name: 'Load example' }).focus();
    await page.keyboard.press('Enter');
    // Arrow keys move between the file types, as in any radio group.
    await page.getByRole('radio', { name: 'CSS', exact: true }).focus();
    await page.keyboard.press('ArrowRight');
    expect(await page.getByRole('radio', { name: 'SCSS' }).isChecked()).toBe(true);
    await page.keyboard.press('ArrowLeft');
    expect(await page.getByRole('radio', { name: 'CSS', exact: true }).isChecked()).toBe(true);

    await page.keyboard.press('Tab');
    expect(await focused(page)).toBe('button Check');
    await page.keyboard.press('Enter');

    expect(await focused(page)).toBe('h2 Report');
    // The live region was in the page before the check, so it is announced.
    await expect
      .poll(() => page.getByRole('status').textContent())
      .toMatch(/^\d+ errors?, \d+ warnings?\.$/);
    await page.close();
  });

  it('does not trap focus in the text areas', async () => {
    const page = await open('light', VIEWPORTS.desktop);
    await page.getByRole('textbox', { name: 'DESIGN.md' }).fill(EXAMPLE.design);
    await page.getByRole('textbox', { name: 'DESIGN.md' }).focus();
    await page.keyboard.press('Tab');
    expect(await focused(page)).toBe('textarea Code');
    await page.keyboard.press('Shift+Tab');
    expect(await focused(page)).toBe('textarea DESIGN.md');
    await page.close();
  });
});
