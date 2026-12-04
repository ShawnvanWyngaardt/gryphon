import { check, parseDesignMd, type Report } from 'gryphon-designmd';

/** The file types the playground can check (FR7). */
export type Kind = 'css' | 'scss' | 'vue';

export type CheckResult =
  { kind: 'report'; report: Report } | { kind: 'design-error'; message: string };

/** The name the pasted code gets in the report: its type decides how it is read. */
export const FILE_NAME: Record<Kind, string> = {
  css: 'styles.css',
  scss: 'styles.scss',
  vue: 'Component.vue',
};

/**
 * Checks pasted code against a pasted DESIGN.md with the same `check()`
 * as the CLI (AC7.1, G4-11a). Runs in the browser; nothing is sent
 * anywhere (AC7.2).
 */
export function runCheck(design: string, code: string, kind: Kind): CheckResult {
  const parsed = parseDesignMd(design);
  if (!parsed.ok) {
    const at = parsed.error.position;
    return {
      kind: 'design-error',
      message: `${at === undefined ? '' : `Line ${at.line}: `}${parsed.error.message}`,
    };
  }
  const report = check({
    designPath: 'DESIGN.md',
    tokens: parsed.tokens,
    files: [{ path: FILE_NAME[kind], text: code }],
    toolVersion: 'playground',
  });
  return { kind: 'report', report };
}
