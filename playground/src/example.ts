import type { Kind } from './run-check.js';

/**
 * The built-in example (FR7): a small design system, and a stylesheet
 * that drifts from it in a few typical ways.
 */
export const EXAMPLE: { design: string; code: string; kind: Kind } = {
  kind: 'css',
  design: `---
version: alpha
name: Example
colors:
  ink: "#1B1A17"
  paper: "#F6F3EC"
  accent: "#1F5C45"
typography:
  body:
    fontFamily: Inter
    fontSize: 16px
  small:
    fontFamily: Inter
    fontSize: 14px
rounded:
  sm: 2px
  md: 4px
spacing:
  sm: 8px
  md: 16px
  lg: 24px
---

# Example

A small design system: three colours, two type sizes, two radii and a spacing scale.
`,
  code: `:root {
  --ink: #1B1A17;
  --accent: #1F5C45;
  --space-md: 16px;
}

.card {
  color: var(--ink);
  padding: 16px;
  border-radius: 6px;
}

.card__title {
  font-size: 15px;
  color: #4f46e5;
}

.card__link {
  color: var(--accent);
  margin-top: 8px;
}
`,
};
