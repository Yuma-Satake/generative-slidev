<script setup lang="ts">
defineProps<{
  label?: string
}>()
</script>

<template>
  <header class="chrome">
    <p class="label" :class="{ empty: !label }">{{ label || '\u00A0' }}</p>
    <div class="rule" aria-hidden="true" />
  </header>
</template>

<style scoped>
.chrome {
  flex-shrink: 0;
  height: var(--slide-chrome-height);
  display: flex;
  flex-direction: column;
  justify-content: flex-start;
}

.label {
  margin: 0 0 var(--slide-chrome-label-gap);
  height: var(--slide-chrome-label-height);
  font-size: var(--slide-chrome-label-size);
  font-weight: 700;
  line-height: var(--slide-chrome-label-height);
  color: var(--slide-brand);
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.label.empty {
  visibility: hidden;
}

.rule {
  height: var(--slide-chrome-rule);
  width: 100%;
  background: var(--slide-brand);
  flex-shrink: 0;
}
</style>
