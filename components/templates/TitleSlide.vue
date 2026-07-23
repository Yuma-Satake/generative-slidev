<script setup lang="ts">
defineProps<{
  heading: string
  subheading?: string
}>()
</script>

<template>
  <div class="slide-frame slide-frame--brand slide-frame--hero title-tpl">
    <h1 class="slide-heading--hero">{{ heading }}</h1>
    <p v-if="subheading" class="sub">{{ subheading }}</p>
  </div>
</template>

<style scoped>
.sub {
  margin: 1.6rem 0 0;
  font-size: 1.15rem;
  line-height: 1.5;
  font-weight: 500;
  opacity: 0.92;
  max-width: min(100%, 28em);
}
</style>
