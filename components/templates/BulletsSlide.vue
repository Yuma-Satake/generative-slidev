<script setup lang="ts">
import ContentChrome from './ContentChrome.vue'

defineProps<{
  label?: string
  heading: string
  items: string[]
}>()
</script>

<template>
  <div class="slide-frame slide-frame--surface slide-frame--stack bullets-tpl">
    <ContentChrome :label="label || '要点'" />
    <h1 class="slide-heading">{{ heading }}</h1>
    <ul class="slide-list">
      <li v-for="(item, index) in items" :key="index">{{ item }}</li>
    </ul>
  </div>
</template>
