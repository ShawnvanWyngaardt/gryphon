<script setup lang="ts">
import { nextTick, ref } from 'vue';

import ReportPanel from './ReportPanel.vue';
import { EXAMPLE } from './example.js';
import { runCheck, type CheckResult, type Kind } from './run-check.js';

// Input lives only in this page's memory: never stored, never sent (AC7.6).
const design = ref('');
const code = ref('');
const kind = ref<Kind>('css');
const result = ref<CheckResult | null>(null);
const report = ref<InstanceType<typeof ReportPanel> | null>(null);

const kinds: { value: Kind; label: string }[] = [
  { value: 'css', label: 'CSS' },
  { value: 'scss', label: 'SCSS' },
  { value: 'vue', label: 'Vue' },
];

function loadExample(): void {
  design.value = EXAMPLE.design;
  code.value = EXAMPLE.code;
  kind.value = EXAMPLE.kind;
}

async function check(): Promise<void> {
  result.value = runCheck(design.value, code.value, kind.value);
  // Focus moves to the report heading after a check (NFR-A4).
  await nextTick();
  report.value?.focusHeading();
}
</script>

<template>
  <div class="page">
    <header class="header">
      <h1 class="title">James the Gryphon</h1>
      <p class="lede">
        Paste a DESIGN.md and some CSS, SCSS or Vue, and see where the code drifts from the design
        tokens. It runs in your browser: nothing you paste is sent anywhere.
      </p>
    </header>

    <main class="columns" :class="{ 'has-run': result !== null }">
      <section class="column" aria-labelledby="design-heading">
        <h2 id="design-heading" class="eyebrow">
          <label for="design-input">DESIGN.md</label>
        </h2>
        <textarea
          id="design-input"
          v-model="design"
          class="input"
          rows="18"
          spellcheck="false"
          aria-describedby="design-hint"
        ></textarea>
        <p id="design-hint" class="hint">The tokens go in the YAML front matter at the top.</p>
      </section>

      <section class="column" aria-labelledby="code-heading">
        <h2 id="code-heading" class="eyebrow"><label for="code-input">Code</label></h2>
        <textarea
          id="code-input"
          v-model="code"
          class="input"
          rows="18"
          spellcheck="false"
        ></textarea>
        <fieldset class="kinds">
          <legend class="hint">File type</legend>
          <label v-for="option in kinds" :key="option.value" class="kind">
            <input v-model="kind" type="radio" name="kind" :value="option.value" />
            {{ option.label }}
          </label>
        </fieldset>
        <div class="actions">
          <button type="button" class="button button--primary" @click="check">Check</button>
          <button type="button" class="button button--secondary" @click="loadExample">
            Load example
          </button>
        </div>
      </section>

      <ReportPanel ref="report" class="column column--report" :result="result" />
    </main>

    <footer class="footer">
      <p>
        Checks follow the
        <a href="https://github.com/google-labs-code/design.md">DESIGN.md format</a>. Source and
        CLI: <a href="https://github.com/ShawnvanWyngaardt/gryphon">ShawnvanWyngaardt/gryphon</a>.
      </p>
    </footer>
  </div>
</template>

<style scoped>
.page {
  max-width: var(--space-page-max);
  margin: 0 auto;
  padding: var(--space-lg);
}

.title {
  margin: 0;
  font-size: var(--text-headline-md);
  line-height: 1.2;
}

.lede {
  max-width: var(--space-measure);
  margin: var(--space-sm) 0 var(--space-lg);
  color: var(--color-secondary);
}

/* Three columns separated by 1px rules, stacked below 1024px (DESIGN.md Layout). */
.columns {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  border-top: 1px solid var(--color-rule);
  border-bottom: 1px solid var(--color-rule);
}

.column {
  min-width: 0;
  padding: var(--space-md);
}

.column + .column {
  border-left: 1px solid var(--color-rule);
}

@media (max-width: 1023px) {
  .columns {
    grid-template-columns: minmax(0, 1fr);
  }

  .column + .column {
    border-left: 0;
    border-top: 1px solid var(--color-rule);
  }

  /* After a run, the report comes first (DESIGN.md Layout). */
  .has-run .column--report {
    order: -1;
    border-top: 0;
    border-bottom: 1px solid var(--color-rule);
  }
}

.eyebrow {
  margin: 0 0 var(--space-sm);
  font-size: var(--text-label-caps);
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

/* Inputs: surface, 1px Rule Strong border, square, code-md (DESIGN.md). */
.input {
  display: block;
  width: 100%;
  padding: var(--space-sm);
  border: 1px solid var(--color-rule-strong);
  border-radius: var(--radius-none);
  background: var(--color-surface);
  color: var(--color-on-surface);
  font-size: var(--text-code-md);
  line-height: 1.5;
  resize: vertical;
}

/* Focus thickens the border to 2px ink. */
.input:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: -1px;
}

.hint {
  margin: var(--space-xs) 0 0;
  color: var(--color-secondary);
  font-size: var(--text-body-sm);
}

.kinds {
  display: flex;
  gap: var(--space-md);
  margin: var(--space-md) 0 0;
  padding: 0;
  border: 0;
}

.kinds legend {
  float: left;
  margin: 0 var(--space-sm) 0 0;
}

/* Vert, the only action colour, instead of the browser's blue (DESIGN.md). */
.kind input {
  accent-color: var(--color-tertiary);
}

.kind {
  display: inline-flex;
  gap: var(--space-xs);
  align-items: center;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-sm);
  margin-top: var(--space-md);
}

/* Buttons: 40px high, 2px radius. Primary is vert, secondary is surface (DESIGN.md). */
.button {
  min-height: 40px;
  padding: 0 var(--space-md);
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  font: inherit;
  font-size: var(--text-label-md);
  font-weight: 700;
  cursor: pointer;
}

.button--primary {
  background: var(--color-tertiary);
  color: var(--color-on-tertiary);
}

.button--primary:hover {
  background: var(--color-tertiary-hover);
}

.button--secondary {
  border-color: var(--color-rule-strong);
  background: var(--color-surface);
  color: var(--color-on-surface);
}

.footer {
  color: var(--color-secondary);
  font-size: var(--text-body-sm);
}
</style>
