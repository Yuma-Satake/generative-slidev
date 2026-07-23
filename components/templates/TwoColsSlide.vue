<script setup lang="ts">
import ContentChrome from './ContentChrome.vue'

defineProps<{
  label?: string
  heading: string
  leftTitle: string
  leftBody: string
  rightTitle: string
  rightBody: string
}>()
</script>

<template>
  <div class="slide-frame slide-frame--surface slide-frame--stack two-cols-tpl">
    <ContentChrome :label="label || '対比'" />
    <h1 class="slide-heading">{{ heading }}</h1>
    <div class="cols">
      <section>
        <h2>{{ leftTitle }}</h2>
        <p>{{ leftBody }}</p>
      </section>
      <section>
        <h2>{{ rightTitle }}</h2>
        <p>{{ rightBody }}</p>
      </section>
    </div>
  </div>
</template>

<style scoped>
.cols {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 2.2rem;
  min-width: 0;
}

section {
  min-width: 0;
}

h2 {
  margin: 0 0 0.7rem;
  font-size: var(--slide-body-size);
  line-height: var(--slide-body-line);
  font-weight: 700;
  color: var(--slide-brand);
}

p {
  margin: 0;
  font-size: 1.05rem;
  line-height: 1.55;
  font-weight: 500;
  color: var(--slide-ink-soft);
}
</style>
