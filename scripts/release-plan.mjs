// What a version tag releases (G4-19). The release workflow runs this
// before anything is published:
//   node scripts/release-plan.mjs <tag>              prints the plan for $GITHUB_OUTPUT
//   node scripts/release-plan.mjs --npm <version>    fails if npm is too old
// The rules live here, with tests, not as shell in the workflow.
import console from 'node:console';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

// Semver without leading zeros, and an optional pre-release part. The tag
// reaches a shell later, so nothing else is allowed in it.
const TAG = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z.]+)?$/;

/** The plan for a tag, or why it must not be released. */
export function releasePlan(tag, pkg) {
  const match = TAG.exec(tag);
  if (match === null) {
    return {
      ok: false,
      error: `"${tag}" is not a release tag. Use vMAJOR.MINOR.PATCH, such as v1.0.0.`,
    };
  }
  const version = tag.slice(1);
  if (version !== pkg.version) {
    return {
      ok: false,
      error: `Tag ${tag} does not match the package version ${pkg.version}. Bump the version in a release PR first.`,
    };
  }
  if (pkg.private === true) {
    return {
      ok: false,
      error:
        'The package is still private. The release PR (G5-02) removes "private" from its package.json.',
    };
  }
  const prerelease = match[4] !== undefined;
  // A pre-release goes to npm's `next` tag, and `v1` keeps pointing at the
  // last stable release, so `npm install` and `uses: ...@v1` stay stable.
  return {
    ok: true,
    version,
    npmTag: prerelease ? 'next' : 'latest',
    majorTag: prerelease ? '' : `v${match[1]}`,
  };
}

/** npm documents 11.5.1 as the first version with Trusted Publishing. */
export function newEnoughNpm(version) {
  const [major = 0, minor = 0, patch = 0] = version
    .split('.')
    .map((part) => Number.parseInt(part, 10));
  if (major !== 11) return major > 11;
  return minor > 5 || (minor === 5 && patch >= 1);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [flag, value = ''] = process.argv.slice(2);
  if (flag === '--npm') {
    if (!newEnoughNpm(value)) {
      console.error(`npm ${value} is too old for Trusted Publishing. It needs 11.5.1 or newer.`);
      process.exit(1);
    }
    console.log(`npm ${value} supports Trusted Publishing.`);
  } else {
    const root = join(import.meta.dirname, '..');
    const pkg = JSON.parse(
      readFileSync(join(root, 'packages/gryphon-designmd/package.json'), 'utf8'),
    );
    const plan = releasePlan(flag ?? '', pkg);
    if (!plan.ok) {
      console.error(plan.error);
      process.exit(1);
    }
    console.log(`version=${plan.version}\nnpm-tag=${plan.npmTag}\nmajor-tag=${plan.majorTag}`);
  }
}
