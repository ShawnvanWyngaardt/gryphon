# Releasing

How a release goes out (G4-19, ADR 0006). Releases are rare, so this is a checklist, not a tool.

`.github/workflows/release.yml` does the work when a version tag is pushed:

1. **Verify** the tagged commit. The tag must be plain semver, match `packages/gryphon-designmd/package.json`, and be on `main`, and the package must not be private (`scripts/release-plan.mjs`). Then every check runs again: lint, types, audit, tests, build, self-check, the packed package (`pack:check`) and the committed Action bundle.
2. **Publish to npm** with provenance. This job waits for approval if the `npm` environment has a reviewer.
3. **Move the Action's major tag** (`v1`) to the release commit. Pre-releases such as `v1.1.0-rc.1` go to npm's `next` tag and leave `v1` alone.

Nobody publishes from a laptop. No npm token is stored, except once, for the first publish.

## One-time setup (Shawn, before v1.0.0)

These are settings on GitHub and npm that only Shawn can change.

1. **GitHub environment.** Settings, Environments, New environment, name `npm`. Add yourself as a required reviewer, and limit deployment to tags matching `v*`. Then no release reaches npm without your click.
2. **Tag protection.** Settings, Rules, Rulesets, a tag ruleset: only you may create, move or delete tags matching `v*.*.*`. Leave the major tag (`v1`) out of it: the workflow moves that one.
3. **First publish token.** On npmjs.com, create a granular access token with read and write access, valid for 1 day. Add it as the secret `NPM_TOKEN` in the `npm` environment (not as a repository secret).
4. After the first release has published, **delete the token** on npmjs.com and the secret on GitHub.
5. **Trusted publisher.** On npmjs.com, open the package settings for `gryphon-designmd`, then Trusted publishing, then GitHub Actions. Enter owner `ShawnvanWyngaardt`, repository `gryphon`, workflow `release.yml`, environment `npm`. Every later release uses this, with no token.

## Each release

1. **Release PR.** Bump `version` in `packages/gryphon-designmd/package.json` and run `npm install --package-lock-only` so the lock file matches. Note the changes in the PR. For v1.0.0 only, also remove `"private": true` (G5-02). Merge it on green.
2. **Tag `main`.** In PowerShell, one command per line:

   ```bash
   git checkout main
   ```

   ```bash
   git pull
   ```

   ```bash
   git tag v1.0.0
   ```

   ```bash
   git push origin v1.0.0
   ```

3. **Approve** the `npm` job in the Actions tab when it asks.
4. **Check** the package page on npmjs.com. It shows the provenance badge, which links to the release run and the commit.
5. **Marketplace** (first release only, G5-03): on GitHub, draft a release from the tag and tick "Publish this Action to the GitHub Marketplace".

## If a release fails

- **Verify fails:** nothing was published. Fix it in a PR, delete the tag (`git push origin :refs/tags/v1.0.0`, then `git tag -d v1.0.0`), and tag again.
- **npm publish fails:** nothing was published. Re-run the failed job from the Actions tab.
- **The major tag did not move:** npm has the release. Re-run only that job.
- **A broken version reached npm:** never unpublish. Release a fixed patch version, and deprecate the bad one with `npm deprecate gryphon-designmd@1.0.0 "Use 1.0.1"`.
