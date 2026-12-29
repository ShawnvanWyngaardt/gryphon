import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

/** Folders never scanned, with or without git (AC2.9). */
const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', 'coverage', '.git']);
/** File types the CLI checks. */
export const EXTENSIONS = ['.css', '.scss', '.vue'];

const toPosix = (path: string): string => path.split(sep).join('/');
const wanted = (path: string): boolean =>
  EXTENSIONS.some((ext) => path.endsWith(ext)) &&
  !path.split('/').some((part) => SKIP_DIRS.has(part));

/** Files to check, and links that were not followed because they leave the project. */
export interface FoundFiles {
  files: string[];
  outside: string[];
}

/**
 * Lists files to check, relative to `cwd`, sorted. Inside a git
 * repository, git decides what is ignored, so `.gitignore` is followed
 * exactly. Otherwise, or if git is missing or refuses, we walk the
 * folders ourselves and skip only the default folders.
 *
 * A symlink is followed only if its real path stays inside the project:
 * `cwd`, or for a path outside `cwd`, that path. Otherwise a pull request
 * could make the Action read a file elsewhere on the runner and print it
 * in an error (G4-16, finding 1).
 */
export function findFiles(cwd: string, paths: readonly string[]): FoundFiles {
  const roots = (paths.length > 0 ? paths : ['.']).flatMap((target) => {
    const root = isWithin(resolve(cwd), resolve(cwd, target)) ? cwd : resolve(cwd, target);
    const real = realOrNull(root);
    if (real === null) return [];
    return [statSync(real).isFile() ? dirname(real) : real];
  });
  const allowed = (path: string): boolean => {
    const real = realOrNull(path);
    return real !== null && roots.some((root) => isWithin(root, real));
  };
  const outside: string[] = [];
  // A path typed through a linked folder (`link/a.css`) is checked here,
  // because below it only links are checked (review of this fix).
  const kept = paths.filter((path) => {
    if (allowed(resolve(cwd, path))) return true;
    outside.push(path);
    return false;
  });
  if (paths.length > 0 && kept.length === 0) return { files: [], outside: outside.map(toPosix) };
  const targets = kept.length > 0 ? kept : ['.'];
  // git lists a link as a file and never walks into a linked folder, so
  // only a listed style file can itself be a link: lstat is enough, and
  // the slower realpath runs only for links (dogfood: 33% slower without).
  const fromGit = gitFiles(cwd, targets)?.filter((file) => {
    const path = join(cwd, file);
    if (!wanted(toPosix(file))) {
      // A folder link is listed as a file: name it if it leaves the project.
      if (isLink(path) && isDirectory(path) && !allowed(path)) outside.push(file);
      return false;
    }
    if (!isLink(path) || allowed(path)) return true;
    outside.push(file);
    return false;
  });
  // resolve, not join: an absolute target must stay absolute.
  const files =
    fromGit ??
    targets.flatMap((target) => walk(cwd, resolve(cwd, target), allowed, outside, new Set()));
  return {
    files: [...new Set(files.map(toPosix).filter(wanted))].sort(),
    outside: [...new Set(outside.map(toPosix))].sort(),
  };
}

function realOrNull(path: string): string | null {
  try {
    return realpathSync(path);
  } catch {
    return null;
  }
}

function isLink(path: string): boolean {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function isWithin(root: string, path: string): boolean {
  const rel = relative(root, path);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

function gitFiles(cwd: string, targets: readonly string[]): string[] | null {
  try {
    // core.fsmonitor=false: a repository's own git config must never make
    // us run a program (NFR-S4). ls-files only reads the index.
    const output = execFileSync(
      'git',
      [
        '-c',
        'core.fsmonitor=false',
        'ls-files',
        '-z',
        '--cached',
        '--others',
        '--exclude-standard',
        '--',
        ...targets,
      ],
      { cwd, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 },
    ).toString('utf8');
    // Deleted files can still be in the index.
    return output.split('\0').filter((path) => path !== '' && existsSync(join(cwd, path)));
  } catch {
    return null;
  }
}

/** `above` holds the real paths of the folders above, to stop at link loops. */
function walk(
  cwd: string,
  path: string,
  allowed: (path: string) => boolean,
  outside: string[],
  above: ReadonlySet<string>,
): string[] {
  let stats;
  try {
    stats = lstatSync(path);
    if (stats.isSymbolicLink()) {
      if (!allowed(path)) {
        // Name only links we would have checked: style files and folders.
        const rel = relative(cwd, path);
        if (wanted(toPosix(rel)) || isDirectory(path)) outside.push(rel);
        return [];
      }
      stats = statSync(path);
    }
  } catch {
    return [];
  }
  if (stats.isFile()) return [relative(cwd, path)];
  if (!stats.isDirectory()) return [];
  const real = realOrNull(path);
  if (real === null || above.has(real)) return [];
  const next = new Set(above).add(real);
  return readdirSync(path, { withFileTypes: true }).flatMap((entry) => {
    if (SKIP_DIRS.has(entry.name) && entry.isDirectory()) return [];
    return walk(cwd, join(path, entry.name), allowed, outside, next);
  });
}
