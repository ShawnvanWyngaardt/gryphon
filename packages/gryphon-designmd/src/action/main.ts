/**
 * The GitHub Action's entry point (FR6, ADR 0006). Bundled into
 * action/dist/index.js by scripts/build-action.mjs.
 */
import process from 'node:process';

import { runAction } from './run-action.js';

process.exitCode = await runAction(process.env, { stdout: process.stdout, fetch });
