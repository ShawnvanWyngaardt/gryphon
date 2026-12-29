/**
 * A small glob subset for gryphon.config.json: `**` (any folders,
 * including none), `*` (anything except `/`), `?` (one character
 * except `/`). Paths use `/`. No dependency, and easy to test.
 */
type Token =
  | { kind: 'folders' } // "**/": zero or more folders
  | { kind: 'rest' } // "**" not followed by "/": anything
  | { kind: 'star' } // "*": anything except "/"
  | { kind: 'one' } // "?": one character except "/"
  | { kind: 'char'; ch: string };

function tokens(glob: string): Token[] {
  const found: Token[] = [];
  for (let i = 0; i < glob.length; i++) {
    const ch = glob[i] ?? '';
    if (ch === '*' && glob[i + 1] === '*') {
      if (glob[i + 2] === '/') {
        found.push({ kind: 'folders' });
        i += 2;
      } else {
        found.push({ kind: 'rest' });
        i += 1;
      }
    } else if (ch === '*') found.push({ kind: 'star' });
    else if (ch === '?') found.push({ kind: 'one' });
    else found.push({ kind: 'char', ch });
  }
  return found;
}

/**
 * Matches without backtracking: `next[p]` says whether the tokens after
 * this one match the path from `p`, worked out from the last token back.
 * Time is tokens times path length. The regex this replaced took over a
 * minute for eight `**\/` against a deep path (G4-16, finding 5).
 */
function matches(glob: string, path: string): boolean {
  const n = path.length;
  let next: boolean[] = Array.from({ length: n + 1 }, (_, p) => p === n);
  for (const token of tokens(glob).reverse()) {
    const here: boolean[] = new Array<boolean>(n + 1).fill(false);
    // `later`: some position after p, reachable as this token allows, matches.
    let later = false;
    for (let p = n; p >= 0; p--) {
      const ch = path[p];
      switch (token.kind) {
        case 'rest':
          later ||= next[p] === true;
          here[p] = later;
          break;
        case 'folders':
          // Zero folders, or up to and including a "/" further on.
          if (ch === '/' && next[p + 1] === true) later = true;
          here[p] = next[p] === true || later;
          break;
        case 'star':
          here[p] = next[p] === true || (ch !== undefined && ch !== '/' && here[p + 1] === true);
          break;
        case 'one':
          here[p] = ch !== undefined && ch !== '/' && next[p + 1] === true;
          break;
        case 'char':
          here[p] = ch === token.ch && next[p + 1] === true;
          break;
      }
    }
    next = here;
  }
  return next[0] === true;
}

/** Windows users may write `\` in globs or paths; our subset has no escapes, so it is a separator. */
const toSlash = (text: string): string => text.replaceAll('\\', '/');

/** True when the path matches at least one glob. Accepts `/` and `\` (review of PR 21). */
export function matchesAny(globs: readonly string[], path: string): boolean {
  const normalised = toSlash(path);
  return globs.some((glob) => matches(toSlash(glob), normalised));
}
