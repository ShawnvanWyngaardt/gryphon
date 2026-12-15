import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { chromium, type Browser } from 'playwright-core';
import { preview, type PreviewServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
export const dist = fileURLToPath(new URL('../dist/index.html', import.meta.url));

/**
 * CI uses the runner's own Chrome, so nothing is downloaded. Set
 * GRYPHON_E2E_BROWSER to a Chromium binary to use another one.
 */
export const launch = (): Promise<Browser> => {
  const path = process.env.GRYPHON_E2E_BROWSER;
  return chromium.launch(path ? { executablePath: path } : { channel: 'chrome' });
};

/** Serves the built playground on a free local port, and gives its URL. */
export async function serve(): Promise<{ server: PreviewServer; url: string }> {
  if (!existsSync(dist)) throw new Error('Build the playground first: npm run build -w playground');
  const server = await preview({
    root,
    logLevel: 'silent',
    preview: { host: '127.0.0.1', port: 0, strictPort: false, open: false },
  });
  const url = server.resolvedUrls?.local[0];
  if (url === undefined) throw new Error('The preview server gave no URL.');
  return { server, url };
}
