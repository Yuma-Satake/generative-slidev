<script setup lang="ts">
import { useIsSlideActive } from '@slidev/client'
import { type Component, computed, onMounted, onUnmounted, watch } from 'vue'
import { GENERATION_STATUS, useDeckStore } from '../composables/deckStore'
import { type ReadySlide, TEMPLATE_IDS } from '../templates/catalog'
import SlideChrome from './SlideChrome.vue'
import BulletsSlide from './templates/BulletsSlide.vue'
import ClosingSlide from './templates/ClosingSlide.vue'
import QuoteSlide from './templates/QuoteSlide.vue'
import SectionSlide from './templates/SectionSlide.vue'
import TitleSlide from './templates/TitleSlide.vue'
import TwoColsSlide from './templates/TwoColsSlide.vue'

const store = useDeckStore()
const isSlideActive = useIsSlideActive()

/**
 * 表示中の完成スライド
 */
const active = computed((): ReadySlide | null => store.currentSlide.value)

/**
 * 表示中テンプレートに対応する Vue コンポーネント
 */
const templateComponent = computed((): Component | null => {
  const template = active.value?.template
  if (template === TEMPLATE_IDS.Title) return TitleSlide
  if (template === TEMPLATE_IDS.Section) return SectionSlide
  if (template === TEMPLATE_IDS.Bullets) return BulletsSlide
  if (template === TEMPLATE_IDS.TwoCols) return TwoColsSlide
  if (template === TEMPLATE_IDS.Quote) return QuoteSlide
  if (template === TEMPLATE_IDS.Closing) return ClosingSlide
  return null
})

/**
 * テンプレートへ渡す props
 */
const contentProps = computed(
  (): ReadySlide['props'] | Record<string, never> => {
    return active.value?.props ?? {}
  },
)

/**
 * 次の完成スライドへ進めるか
 */
const canGoNext = computed((): boolean => {
  return store.state.currentIndex < store.state.slides.length - 1
})

/**
 * 前のスライドへ戻れるか
 */
const canGoPrev = computed((): boolean => store.state.currentIndex > 0)

/**
 * 次枚の到着を待っているか
 */
const isAwaitingNext = computed((): boolean => store.isAwaitingNext.value)

/**
 * 次の完成スライドへ進む
 */
const goNext = (): void => {
  if (!canGoNext.value) return
  store.setCurrentIndex(store.state.currentIndex + 1)
}

/**
 * 前のスライドへ戻る
 */
const goPrev = (): void => {
  if (!canGoPrev.value) return
  store.setCurrentIndex(store.state.currentIndex - 1)
}

/**
 * デッキ表示中だけキーを奪い、前後の Slidev ページ送りを邪魔しない
 */
const onKeydown = (event: KeyboardEvent): void => {
  if (!isSlideActive.value) return

  if (event.key === 'ArrowRight' || event.key === ' ') {
    if (canGoNext.value) {
      event.preventDefault()
      event.stopPropagation()
      goNext()
      return
    }
    if (store.state.status === GENERATION_STATUS.Running) {
      event.preventDefault()
      event.stopPropagation()
    }
    return
  }

  if (event.key !== 'ArrowLeft') return
  if (!canGoPrev.value) return
  event.preventDefault()
  event.stopPropagation()
  goPrev()
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown, true)
})

onUnmounted(() => {
  window.removeEventListener('keydown', onKeydown, true)
})

watch(
  () => store.state.slides.length,
  (length, previous) => {
    if (previous === 0 && length > 0) store.setCurrentIndex(0)
  },
)
</script>

<template>
  <div class="deck">
    <div
      v-if="!active"
      class="slide-frame slide-frame--brand slide-frame--hero waiting"
    >
      <h1 class="slide-heading--hero">{{ store.state.title || '…' }}</h1>
    </div>

    <div v-else class="frame">
      <component :is="templateComponent" v-bind="contentProps" />
      <SlideChrome
        :next-teaser="active.nextTeaser"
        :is-awaiting-next="isAwaitingNext"
      />
    </div>

    <p
      v-if="store.state.status === GENERATION_STATUS.Error"
      class="error"
    >
      {{ store.state.errorMessage }}
    </p>
  </div>
</template>

<style scoped>
.deck {
  position: absolute;
  inset: 0;
  overflow: hidden;
}

.frame {
  position: absolute;
  inset: 0;
}

.error {
  position: absolute;
  left: 1.4rem;
  top: 1.2rem;
  margin: 0;
  color: #b91c1c;
  font-size: 0.9rem;
  z-index: 3;
}
</style>
