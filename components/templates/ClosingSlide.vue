<script setup lang="ts">
import ContentChrome from './ContentChrome.vue'

defineProps<{
  heading: string
  takeaways: string[]
  cta?: string
}>()
</script>

<template>
  <div class="slide-frame slide-frame--surface slide-frame--stack closing-tpl">
    <ContentChrome label="最後に" />
    <h1 class="slide-heading">{{ heading }}</h1>
    <ul class="slide-list">
      <li v-for="(item, index) in takeaways" :key="index">{{ item }}</li>
    </ul>
    <p v-if="cta" class="cta">{{ cta }}</p>
  </div>
</template>

<style scoped>
.cta {
  margin: 1.8rem 0 0;
  font-size: 1.15rem;
  font-weight: 700;
  color: var(--slide-brand);
}
</style>
