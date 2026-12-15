// What the self-check refuses in this repo's gryphon.config.json. Each of
// these would let drift through while CI stays green.

// The worked examples drift on purpose, so they may be left out. Anything
// else would let a real file drop out of the check.
const ALLOWED_EXCLUDES = new Set(['examples/**']);

/** @param {string[] | undefined} exclude */
export function disallowedExcludes(exclude) {
  return (exclude ?? []).filter((pattern) => !ALLOWED_EXCLUDES.has(pattern));
}

// Any `rules` setting. Turning a rule off hides its findings. A stricter
// setting is refused too: the self-check already fails on any warning,
// so it gains nothing, and one simple rule is easier to trust.
/** @param {{ rules?: Record<string, string> }} config */
export function ruleOverrides(config) {
  return Object.keys(config.rules ?? {});
}
