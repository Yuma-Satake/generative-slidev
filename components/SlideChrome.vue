<script setup lang="ts">
defineProps<{
  nextTeaser?: string
  isAwaitingNext?: boolean
  hasNextSlide?: boolean
}>()
</script>

<template>
  <div class="slide-chrome">
    <div v-if="nextTeaser && hasNextSlide && !isAwaitingNext" class="next-row">
      <span class="next-label">→ Next:</span>
      <span class="next-body">{{ nextTeaser }}</span>
    </div>
  </div>
</template>

<style scoped>
.slide-chrome {
  position: absolute;
  left: var(--slide-pad-x);
  right: var(--slide-pad-x);
  bottom: var(--slide-next-bottom);
  pointer-events: none;
  z-index: 5;
  font-family: var(--slide-font);
}

.next-row {
  display: inline-flex;
  align-items: baseline;
  gap: 0.5rem;
  max-width: 100%;
  padding: 0.3rem 0.65rem;
  border-radius: 999px;
  font-size: 0.88rem;
  letter-spacing: 0.01em;
  color: var(--slide-ink);
  background: rgba(255, 255, 255, 0.92);
  border: 1px solid color-mix(in srgb, var(--slide-brand) 28%, transparent);
}

.next-label {
  font-weight: 700;
  color: var(--slide-brand);
  white-space: nowrap;
}

.next-body {
  transition: opacity 0.35s ease, filter 0.35s ease;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
