/**
 * Public entry point of the checking engine, and the package's public API.
 * From v1.0.0 every export here is frozen under semver, so it stays small:
 * the two functions a tool needs, two version constants, and the types
 * of their inputs and of the report. Internals (matcher, scanners, fixer)
 * are imported from their own modules, inside the package only (G4-19).
 *
 * Everything under src/core must run in Node and in the browser.
 * Do not import Node modules here. ESLint enforces this rule.
 */
export const SPEC_VERSION = 'alpha';

export { check } from './check.js';
export type { CheckInput, CheckOptions, RuleSetting } from './check.js';
export { REPORT_SCHEMA_VERSION } from './report.js';
export { parseDesignMd } from './parser/parse.js';
export type {
  ParseError,
  ParseErrorCode,
  ParseFailure,
  ParseResult,
  ParseSuccess,
  ParseWarning,
  ParseWarningCode,
  Section,
} from './parser/parse.js';
export type { FixNaming } from './fixes.js';
export type * from './types.js';
