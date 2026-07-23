<script setup lang="ts">
import { useNav } from '@slidev/client'
import { onMounted, ref } from 'vue'
import { GENERATION_STATUS, useDeckStore } from '../composables/deckStore'
import { startGeneration, warmupGeneration } from '../composables/useGeneration'
import { DEFAULT_SLIDE_COUNT } from '../templates/constants'

const title = ref('')
const localError = ref('')
const started = ref(false)
const titleField = ref<HTMLInputElement | null>(null)
const store = useDeckStore()
const { next } = useNav()

onMounted(() => {
  void warmupGeneration()
  titleField.value?.focus()
})

/**
 * 入力を離れたタイミングで生成を開始する
 */
const onLeave = async (): Promise<void> => {
  if (started.value) return
  if (store.state.status === GENERATION_STATUS.Running) return

  const value = title.value.trim()
  if (!value) return

  started.value = true
  localError.value = ''

  try {
    const generation = startGeneration(value, DEFAULT_SLIDE_COUNT)
    next()
    await generation
  } catch {
    started.value = false
    localError.value = 'もう一度テーマを入れてみてください'
  }
}

/**
 * Enter でフォーカスを外し、leave と同じ流れに乗せる
 */
const onEnter = (event: KeyboardEvent): void => {
  event.preventDefault()
  ;(event.target as HTMLInputElement).blur()
}
</script>

<template>
  <div class="slide-frame slide-frame--brand slide-frame--hero stage">
    <input
      ref="titleField"
      v-model="title"
      class="title-field"
      type="text"
      maxlength="48"
      placeholder="きょうのテーマ"
      spellcheck="false"
      autocomplete="off"
      :disabled="started || store.state.status === GENERATION_STATUS.Running"
      @blur="onLeave"
      @keydown.enter="onEnter"
    />
    <p v-if="localError" class="note">{{ localError }}</p>
  </div>
</template>

<style scoped>
.title-field {
  width: min(18em, 100%);
  margin: 0;
  padding: 0;
  border: none;
  outline: none;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: var(--slide-hero-heading-size);
  line-height: var(--slide-hero-heading-line);
  font-weight: 700;
  letter-spacing: 0.01em;
  text-align: center;
  caret-color: color-mix(in srgb, var(--slide-on-brand) 70%, transparent);
}

.title-field::placeholder {
  color: color-mix(in srgb, var(--slide-on-brand) 45%, transparent);
}

.title-field:disabled {
  opacity: 1;
}

.note {
  margin: 1.4rem 0 0;
  font-size: 0.95rem;
  opacity: 0.8;
}
</style>
