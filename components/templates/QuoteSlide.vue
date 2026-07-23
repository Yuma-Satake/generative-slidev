<script setup lang="ts">
defineProps<{
  quote: string
  attribution?: string
}>()
</script>

<template>
  <div class="slide-frame slide-frame--brand slide-frame--hero quote-tpl">
    <blockquote>{{ quote }}</blockquote>
    <p v-if="attribution" class="attr">{{ attribution }}</p>
  </div>
</template>

<style scoped>
blockquote {
  margin: 0;
  font-size: var(--slide-heading-size);
  line-height: 1.45;
  font-weight: 700;
  max-width: min(100%, 16em);
}

.attr {
  margin: 1.5rem 0 0;
  font-size: 1rem;
  font-weight: 500;
  opacity: 0.88;
}
</style>
