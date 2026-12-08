// G4-12, AC7.4: the playground's JavaScript must stay under 150 KB
// gzipped. Run after `npm run build -w playground`.
import console from 'node:console';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { URL, fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

// 1 KB = 1,000 bytes, as Vite reports sizes: the stricter reading of AC7.4.
const LIMIT = 150_000;
const assets = fileURLToPath(new URL('../dist/assets/', import.meta.url));

let files;
try {
  files = readdirSync(assets).filter((name) => name.endsWith('.js'));
} catch {
  console.error('No build found. Run: npm run build -w playground');
  process.exit(1);
}
if (files.length === 0) {
  console.error('The build has no JavaScript files.');
  process.exit(1);
}

let total = 0;
for (const name of files) {
  // zlib's default level, as Vite reports it: a little larger than level 9.
  const size = gzipSync(readFileSync(join(assets, name))).length;
  total += size;
  console.log(`${name}: ${(size / 1000).toFixed(1)} KB gzipped`);
}
const kb = (n) => `${(n / 1000).toFixed(1)} KB`;
if (total > LIMIT) {
  console.error(`JavaScript is ${kb(total)} gzipped, over the ${kb(LIMIT)} limit (AC7.4).`);
  process.exit(1);
}
console.log(`JavaScript: ${kb(total)} gzipped, under the ${kb(LIMIT)} limit (AC7.4).`);
