<script setup lang="ts">
import { computed, ref } from 'vue';

import type { CheckResult } from './run-check.js';

const props = defineProps<{ result: CheckResult | null }>();
const heading = ref<HTMLElement | null>(null);

/** Moves focus to the report heading after a check (NFR-A4). */
function focusHeading(): void {
  heading.value?.focus();
}
defineExpose({ focusHeading });

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The count, also read out by screen readers through the live region (NFR-A4). */
const status = computed(() => {
  const result = props.result;
  if (result === null) return 'Press Check to see the findings.';
  if (result.kind === 'design-error') return 'DESIGN.md could not be read.';
  const { errors, warnings } = result.report.summary;
  return errors + warnings === 0
    ? 'No problems found.'
    : `${plural(errors, 'error')}, ${plural(warnings, 'warning')}.`;
});
</script>

<template>
  <section aria-labelledby="report-heading">
    <h2 id="report-heading" ref="heading" class="eyebrow" tabindex="-1">Report</h2>
    <p class="status" role="status">{{ status }}</p>

    <p v-if="result?.kind === 'design-error'" class="problem">{{ result.message }}</p>

    <template v-else-if="result?.kind === 'report'">
      <p v-if="result.report.findings.length === 0" class="pass">
        <span class="badge badge--pass">
          <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 6.5l2.5 2.5L10 3.5" /></svg>
          Pass
        </span>
        The code follows DESIGN.md in the categories it defines.
      </p>

      <ol v-else class="findings">
        <li
          v-for="f in result.report.findings"
          :key="`${f.line}:${f.column}:${f.rule}`"
          class="finding"
        >
          <span class="badge" :class="`badge--${f.severity}`">
            <svg v-if="f.severity === 'error'" viewBox="0 0 12 12" aria-hidden="true">
              <path d="M3 3l6 6M9 3l-6 6" />
            </svg>
            <svg v-else viewBox="0 0 12 12" aria-hidden="true"><path d="M6 1.5L11 10.5H1z" /></svg>
            {{ f.severity }}
          </span>
          <code class="where">Line {{ f.line }}, column {{ f.column }}</code>
          <p class="message">{{ f.message }}</p>
          <code v-if="f.fix !== null" class="fix">Fix: {{ f.fix }}</code>
        </li>
      </ol>

      <template v-if="result.report.notices.length > 0">
        <h3 class="eyebrow subhead">Notices</h3>
        <ul class="notices">
          <li v-for="n in result.report.notices" :key="n.message">{{ n.message }}</li>
        </ul>
      </template>

      <p v-for="s in result.report.skipped" :key="s.file" class="problem">
        The code was not checked: {{ s.reason }}
      </p>
    </template>
  </section>
</template>

<style scoped>
.eyebrow {
  margin: 0 0 var(--space-sm);
  font-size: var(--text-label-caps);
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.subhead {
  margin-top: var(--space-lg);
}

.status {
  margin: 0 0 var(--space-md);
  font-weight: 700;
}

.problem {
  margin: 0 0 var(--space-sm);
  color: var(--color-error);
}

.pass {
  display: flex;
  gap: var(--space-sm);
  align-items: center;
  margin: 0;
}

.findings,
.notices {
  margin: 0;
  padding: 0;
  list-style: none;
}

/* Finding rows: compact, 8px vertical padding, divided by rules (DESIGN.md). */
.finding {
  padding: var(--space-sm) 0;
  border-bottom: 1px solid var(--color-rule);
}

.finding:first-child {
  border-top: 1px solid var(--color-rule);
}

/* Severity badges: square, label-caps on a tint, an icon and a word. */
.badge {
  display: inline-flex;
  gap: var(--space-xs);
  align-items: center;
  padding: 0 var(--space-xs);
  border-radius: var(--radius-none);
  font-size: var(--text-label-caps);
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.badge svg {
  width: 12px;
  height: 12px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
}

.badge--error {
  background: var(--color-error-tint);
  color: var(--color-error);
}

.badge--warning {
  background: var(--color-warning-tint);
  color: var(--color-warning);
}

.badge--warning svg {
  fill: currentColor;
  stroke: none;
}

.badge--pass {
  background: var(--color-tertiary-tint);
  color: var(--color-tertiary);
}

.where {
  margin-left: var(--space-sm);
  color: var(--color-secondary);
  font-size: var(--text-code-sm);
}

.message {
  margin: var(--space-xs) 0 0;
  font-size: var(--text-body-sm);
  line-height: 1.5;
}

/* The fix: code-sm on a surface block. */
.fix {
  display: block;
  margin-top: var(--space-xs);
  padding: var(--space-xs) var(--space-sm);
  background: var(--color-surface);
  font-size: var(--text-code-sm);
  overflow-x: auto;
}

.notices li {
  margin-bottom: var(--space-xs);
  color: var(--color-secondary);
  font-size: var(--text-body-sm);
}
</style>
