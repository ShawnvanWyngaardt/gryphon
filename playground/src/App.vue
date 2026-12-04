<script setup lang="ts">
// G4-10: the playground shell. The panels are filled in G4-11.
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

    <main class="columns">
      <section class="column" aria-labelledby="design-heading">
        <h2 id="design-heading" class="eyebrow">DESIGN.md</h2>
      </section>
      <section class="column" aria-labelledby="code-heading">
        <h2 id="code-heading" class="eyebrow">Code</h2>
      </section>
      <section class="column" aria-labelledby="report-heading">
        <h2 id="report-heading" class="eyebrow">Report</h2>
      </section>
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
}

.eyebrow {
  margin: 0 0 var(--space-sm);
  font-size: var(--text-label-caps);
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.footer {
  color: var(--color-secondary);
  font-size: var(--text-body-sm);
}
</style>
