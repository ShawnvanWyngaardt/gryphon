import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

/**
 * G4-06, AC5.5: the report schema ships in the package, and tools that
 * read our reports can load it by the package name.
 */

const packageDir = fileURLToPath(new URL('..', import.meta.url));
const SCHEMA = 'schema/report-v1.schema.json';

describe('the published package (G4-06)', () => {
  it('lets other tools resolve the schema by package name', () => {
    const require = createRequire(import.meta.url);
    const path = require.resolve(`gryphon-designmd/${SCHEMA}`);
    const schema = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
    expect(schema.title).toBe('gryphon-designmd report, version 1');
    expect(schema.properties).toMatchObject({ schemaVersion: { const: 1 } });
  });

  it('includes the schema in the npm package', () => {
    // npm is a .cmd file on Windows, which needs a shell to run.
    const pack = spawnSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {
      cwd: packageDir,
      encoding: 'utf8',
      shell: process.platform === 'win32',
    });
    expect(pack.status, pack.stderr).toBe(0);
    const [info] = JSON.parse(pack.stdout) as { files: { path: string }[] }[];
    expect(info?.files.map((f) => f.path)).toContain(SCHEMA);
  }, 30_000);
});
