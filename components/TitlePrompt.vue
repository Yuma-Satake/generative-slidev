<script setup lang="ts">
import { useNav } from '@slidev/client'
import { onMounted, ref } from 'vue'
import { GENERATION_STATUS, useDeckStore } from '../composables/deckStore'
import { startWithTitle, warmupGeneration } from '../composables/useGeneration'

const TITLE_QUERY_KEY = 'title' as const
const TITLE_MAX_LENGTH = 48 as const

const title = ref('')
const localError = ref('')
const started = ref(false)
const titleField = ref<HTMLInputElement | null>(null)
const store = useDeckStore()
const { next } = useNav()

/**
 * URL クエリからタイトル文字列を読む（?title=...）
 */
const readTitleFromQuery = (): string => {
  if (typeof window === 'undefined') return ''
  const params = new URLSearchParams(window.location.search)
  const raw = params.get(TITLE_QUERY_KEY)
  if (!raw) return ''
  return raw.trim().slice(0, TITLE_MAX_LENGTH)
}

onMounted(() => {
  void warmupGeneration()

  const injected = readTitleFromQuery()
  if (injected) {
    title.value = injected
    void beginGeneration()
  }

  titleField.value?.focus()
})

/**
 * Title スライドの生成をキックする。次ページ遷移は呼び出し側が制御する。
 */
const beginGeneration = async (): Promise<boolean> => {
  if (started.value) return true
  if (store.state.status === GENERATION_STATUS.Running) return true

  const value = title.value.trim()
  if (!value) return false

  started.value = true
  localError.value = ''

  try {
    await startWithTitle(value)
    return true
  } catch {
    started.value = false
    localError.value = 'もう一度テーマを入れてみてください'
    return false
  }
}

/**
 * 入力を離れたタイミングで Title スライドだけを生成し、次ページへ進める
 * 以降のスライドは GeneratedDeck 上で Shift PTT による音声入力で1枚ずつ生成する
 */
const onLeave = async (): Promise<void> => {
  if (started.value) return
  if (store.state.status === GENERATION_STATUS.Running) return

  const value = title.value.trim()
  if (!value) return

  const generation = beginGeneration()
  next()
  await generation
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
      :maxlength="TITLE_MAX_LENGTH"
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
