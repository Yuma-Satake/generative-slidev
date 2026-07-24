<script setup lang="ts">
/**
 * 発話中に表示する空欄プレースホルダー。
 * transcript は敢えて出さず、白背景に青いアクセントラインだけを見せて
 * 「これから内容が入る枠」であることを暗示する。
 */
</script>

<template>
  <div class="slide-frame slide-frame--surface draft-placeholder">
    <div class="draft-placeholder__rule" aria-hidden="true" />
  </div>
</template>

<style scoped>
.draft-placeholder {
  display: flex;
  align-items: center;
  justify-content: center;
}

.draft-placeholder__rule {
  width: 60%;
  height: 2px;
  background: var(--slide-brand);
  border-radius: 999px;
  animation: draftPulse 1.4s ease-in-out infinite;
}

@keyframes draftPulse {
  0%,
  100% {
    opacity: 0.55;
    transform: scaleX(0.94);
  }
  50% {
    opacity: 1;
    transform: scaleX(1);
  }
}
</style>
