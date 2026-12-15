// Which `exclude` entries in gryphon.config.json the self-check refuses.
// The worked examples drift on purpose, so they may be left out. Anything
// else would let a real file drop out of the check while CI stays green.
const ALLOWED = new Set(['examples/**']);

/** @param {string[] | undefined} exclude */
export function disallowedExcludes(exclude) {
  return (exclude ?? []).filter((pattern) => !ALLOWED.has(pattern));
}
