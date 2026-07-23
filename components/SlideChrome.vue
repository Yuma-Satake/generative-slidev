<script setup lang="ts">
defineProps<{
  nextTeaser?: string
  isAwaitingNext?: boolean
}>()
</script>

<template>
  <div class="slide-chrome">
    <div
      v-if="isAwaitingNext || nextTeaser"
      class="next-row"
      :class="{ awaiting: isAwaitingNext }"
    >
      <span class="next-label">→ Next:</span>
      <span
        class="next-body"
        :class="{ placeholder: isAwaitingNext && !nextTeaser }"
      >
        {{ nextTeaser || '············' }}
      </span>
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

.next-row.awaiting .next-body:not(.placeholder) {
  animation: softPulse 1.6s ease-in-out infinite;
}

.next-body.placeholder {
  opacity: 0.35;
  letter-spacing: 0.18em;
  filter: blur(0.2px);
  animation: pulse 1.4s ease-in-out infinite;
}

@keyframes pulse {
  0%,
  100% {
    opacity: 0.28;
  }
  50% {
    opacity: 0.5;
  }
}

@keyframes softPulse {
  0%,
  100% {
    opacity: 0.75;
  }
  50% {
    opacity: 1;
  }
}
</style>
