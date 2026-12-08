import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { chromium, type Browser, type Page } from 'playwright-core';
import { preview, type PreviewServer } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { EXAMPLE } from '../src/example.js';
import { runCheck } from '../src/run-check.js';

/**
 * G4-12: the built playground, in a real browser, with the network
 * blocked after load (AC7.2). Run with `npm run e2e -w playground`
 * after `npm run build -w playground`.
 */

const root = fileURLToPath(new URL('..', import.meta.url));
const dist = fileURLToPath(new URL('../dist/index.html', import.meta.url));

/**
 * CI uses the runner's own Chrome, so nothing is downloaded. Set
 * GRYPHON_E2E_BROWSER to a Chromium binary to use another one.
 */
const launch = (): Promise<Browser> => {
  const path = process.env.GRYPHON_E2E_BROWSER;
  return chromium.launch(path ? { executablePath: path } : { channel: 'chrome' });
};

let server: PreviewServer;
let browser: Browser;
let page: Page;
let origin: string;
/** Every request the page makes, in order, and whether the page had loaded. */
const requests: { url: string; afterLoad: boolean }[] = [];
let loaded = false;

beforeAll(async () => {
  if (!existsSync(dist)) throw new Error('Build the playground first: npm run build -w playground');
  server = await preview({
    root,
    logLevel: 'silent',
    preview: { host: '127.0.0.1', port: 0, strictPort: false, open: false },
  });
  const url = server.resolvedUrls?.local[0];
  if (url === undefined) throw new Error('The preview server gave no URL.');
  origin = new URL(url).origin;

  browser = await launch();
  const context = await browser.newContext();
  // CSP violations are recorded in the page, where the browser reports them.
  await context.addInitScript(() => {
    const seen: string[] = [];
    (window as unknown as { cspViolations: string[] }).cspViolations = seen;
    document.addEventListener('securitypolicyviolation', (e) =>
      seen.push(`${e.violatedDirective} ${e.blockedURI}`),
    );
  });
  page = await context.newPage();
  page.on('request', (r) => requests.push({ url: r.url(), afterLoad: loaded }));
  await page.goto(url, { waitUntil: 'networkidle' });

  // From here on the network is gone: any request fails, and is recorded.
  loaded = true;
  await context.route('**/*', (route) => route.abort('internetdisconnected'));
  await context.setOffline(true);
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await server?.close();
});

describe('playground offline (G4-12, AC7.2)', () => {
  it('loads everything from its own origin', () => {
    const before = requests.filter((r) => !r.afterLoad);
    expect(before.length).toBeGreaterThan(0);
    expect(before.filter((r) => new URL(r.url).origin !== origin)).toEqual([]);
  });

  it('ships a CSP that forbids connections', () => {
    const html = readFileSync(dist, 'utf8');
    expect(html).toMatch(
      /<meta http-equiv="Content-Security-Policy" content="[^"]*connect-src 'none'/,
    );
  });

  it('checks the example with no network, and gives the same findings as core check()', async () => {
    await page.getByRole('button', { name: 'Load example' }).click();
    await page.getByRole('button', { name: 'Check' }).click();

    const expected = runCheck(EXAMPLE.design, EXAMPLE.code, EXAMPLE.kind);
    if (expected.kind !== 'report') throw new Error('The example DESIGN.md must parse.');
    const { errors, warnings } = expected.report.summary;
    expect(errors + warnings).toBeGreaterThan(0);

    await expect.poll(() => page.getByRole('status').textContent()).toContain(`${errors} error`);
    const shown = await page.locator('.finding .message').allTextContents();
    expect(shown).toEqual(expected.report.findings.map((f) => f.message));
  });

  it('made no request after load and broke no CSP rule', async () => {
    const violations = await page.evaluate(
      () => (window as unknown as { cspViolations: string[] }).cspViolations,
    );
    // One assertion, so a failure shows both lists.
    expect({ requests: requests.filter((r) => r.afterLoad), violations }).toEqual({
      requests: [],
      violations: [],
    });
  });
});
