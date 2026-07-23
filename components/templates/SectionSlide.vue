<script setup lang="ts">
import ContentChrome from './ContentChrome.vue'

defineProps<{
  label?: string
  heading: string
}>()
</script>

<template>
  <div class="slide-frame slide-frame--surface slide-frame--stack section-tpl">
    <ContentChrome :label="label || 'Section'" />
    <div class="body">
      <h1 class="slide-heading--hero">{{ heading }}</h1>
    </div>
  </div>
</template>

<style scoped>
.body {
  flex: 1;
  min-height: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  /* 見出し帯の下端から本文エリアを揃えるため、左右はフレーム既定に任せる */
  padding: 0;
}

.body .slide-heading--hero {
  max-width: min(100%, 16em);
}
</style>
