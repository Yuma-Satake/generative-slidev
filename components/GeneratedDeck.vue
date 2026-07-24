<script setup lang="ts">
import { useIsSlideActive } from '@slidev/client'
import { type Component, computed, onMounted, onUnmounted, watch } from 'vue'
import {
  type DraftSlide,
  GENERATION_STATUS,
  useDeckStore,
} from '../composables/deckStore'
import { requestNextSlide } from '../composables/useGeneration'
import { useSlideStream } from '../composables/useSlideStream'
import { type ReadySlide, TEMPLATE_IDS } from '../templates/catalog'
import DraftPlaceholder from './DraftPlaceholder.vue'
import MicPrompt from './MicPrompt.vue'
import SlideChrome from './SlideChrome.vue'
import BulletsSlide from './templates/BulletsSlide.vue'
import ClosingSlide from './templates/ClosingSlide.vue'
import QuoteSlide from './templates/QuoteSlide.vue'
import SectionSlide from './templates/SectionSlide.vue'
import TitleSlide from './templates/TitleSlide.vue'
import TwoColsSlide from './templates/TwoColsSlide.vue'

const store = useDeckStore()
const isSlideActive = useIsSlideActive()

const slideStream = useSlideStream({
  onError: (message) => {
    console.warn('[slide.stream] error', message)
  },
})

/**
 * 表示中の完成スライド
 */
const active = computed((): ReadySlide | null => store.currentSlide.value)

/**
 * ドラフト（発話中の下書き）
 */
const draft = computed((): DraftSlide | null => store.state.draftSlide)

/**
 * テンプレート ID → Vue コンポーネントの解決
 */
const resolveTemplateComponent = (
  template: ReadySlide['template'] | null,
): Component | null => {
  if (template === TEMPLATE_IDS.Title) return TitleSlide
  if (template === TEMPLATE_IDS.Section) return SectionSlide
  if (template === TEMPLATE_IDS.Bullets) return BulletsSlide
  if (template === TEMPLATE_IDS.TwoCols) return TwoColsSlide
  if (template === TEMPLATE_IDS.Quote) return QuoteSlide
  if (template === TEMPLATE_IDS.Closing) return ClosingSlide
  return null
}

/**
 * 表示中テンプレートに対応する Vue コンポーネント
 * ドラフトがあれば draft.template を優先
 */
const templateComponent = computed((): Component | null => {
  if (draft.value?.template)
    return resolveTemplateComponent(draft.value.template)
  return resolveTemplateComponent(active.value?.template ?? null)
})

/**
 * draft の partial props に、テンプレ別のプレースホルダーを埋める
 * 未着フィールドが undefined でテンプレが v-for などで落ちないようにする
 * 発話中は「テキストを表示しない」ため、空文字プレースホルダーを詰める
 */
const withGhostPlaceholders = (
  template: ReadySlide['template'],
  partial: Record<string, unknown>,
): Record<string, unknown> => {
  if (template === TEMPLATE_IDS.Title) {
    return {
      heading: typeof partial.heading === 'string' ? partial.heading : '',
      subheading: partial.subheading,
    }
  }
  if (template === TEMPLATE_IDS.Section) {
    return {
      label: partial.label,
      heading: typeof partial.heading === 'string' ? partial.heading : '',
    }
  }
  if (template === TEMPLATE_IDS.Bullets) {
    return {
      label: partial.label,
      heading: typeof partial.heading === 'string' ? partial.heading : '',
      items: Array.isArray(partial.items) ? partial.items : [],
    }
  }
  if (template === TEMPLATE_IDS.TwoCols) {
    return {
      label: partial.label,
      heading: typeof partial.heading === 'string' ? partial.heading : '',
      leftTitle: typeof partial.leftTitle === 'string' ? partial.leftTitle : '',
      leftBody: typeof partial.leftBody === 'string' ? partial.leftBody : '',
      rightTitle:
        typeof partial.rightTitle === 'string' ? partial.rightTitle : '',
      rightBody: typeof partial.rightBody === 'string' ? partial.rightBody : '',
    }
  }
  if (template === TEMPLATE_IDS.Quote) {
    return {
      quote: typeof partial.quote === 'string' ? partial.quote : '',
      attribution: partial.attribution,
    }
  }
  if (template === TEMPLATE_IDS.Closing) {
    return {
      heading: typeof partial.heading === 'string' ? partial.heading : '',
      takeaways: Array.isArray(partial.takeaways) ? partial.takeaways : [],
      cta: partial.cta,
    }
  }
  return partial
}

/**
 * テンプレートへ渡す props
 * ドラフトがあれば partialProps をプレースホルダー付きで渡す
 */
const contentProps = computed((): Record<string, unknown> => {
  if (draft.value?.template) {
    return withGhostPlaceholders(draft.value.template, draft.value.partialProps)
  }
  return active.value?.props ?? {}
})

/**
 * draft はあるが template がまだ未確定な状態
 * この間は空欄のプレースホルダーだけを出し、発話テキストは表示しない
 */
const showDraftPlaceholder = computed((): boolean => {
  if (!draft.value) return false
  return draft.value.template === null
})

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
 * 生成中でユーザ発話を受け付けない状態か
 * ドラフト中は「録音中」なので生成中扱いしない
 */
const isGenerating = computed((): boolean => {
  if (store.isDrafting.value) return false
  return store.state.status === GENERATION_STATUS.Running
})

/**
 * 音声入力で次スライドを追加できる状態か
 * スライド末尾を表示中で、Closing 未到達、生成中でもない
 */
const canAcceptSpeech = computed((): boolean => {
  if (!isSlideActive.value) return false
  if (store.isFinalized.value) return false
  const hasSlide = store.state.slides.length > 0
  if (!hasSlide) return false
  return store.state.currentIndex === store.state.slides.length - 1
})

/**
 * Shift 押下開始: 空の draft を作り、TranscriptEcho を出す
 */
const onSpeechStart = (): void => {
  if (store.isFinalized.value) return
  store.startDraft('')
}

/**
 * 発話中: interim を draft.transcript に反映しつつ、burst で LLM ストリームを再送
 */
const onInterim = (text: string): void => {
  if (!store.state.draftSlide) return
  store.updateDraftTranscript(text)
  if (text.trim().length === 0) return
  slideStream.restart(text)
}

/**
 * Shift 離し: 進行中ストリームを打ち切り、finalize なしの確定リクエストを叩き直す
 */
const onTranscript = async (transcript: string): Promise<void> => {
  slideStream.cancel()
  if (store.isFinalized.value) {
    store.clearDraft()
    return
  }
  try {
    await requestNextSlide(transcript)
  } finally {
    store.clearDraft()
  }
}

/**
 * PTT 保持時間不足など、無効な離しでキャンセルされた場合
 */
const onSpeechCancel = (): void => {
  slideStream.cancel()
  store.clearDraft()
}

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
  slideStream.cancel()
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
      v-if="!active && !draft"
      class="slide-frame slide-frame--brand slide-frame--hero waiting"
    >
      <h1 class="slide-heading--hero">{{ store.state.title || '…' }}</h1>
    </div>

    <div v-else class="frame">
      <DraftPlaceholder v-if="showDraftPlaceholder" />
      <component
        v-else-if="templateComponent"
        :is="templateComponent"
        v-bind="contentProps"
      />
      <SlideChrome
        v-if="active && !draft"
        :next-teaser="active.nextTeaser"
        :is-awaiting-next="isAwaitingNext"
        :has-next-slide="canGoNext"
      />
    </div>

    <MicPrompt
      :active="canAcceptSpeech"
      :disabled="isGenerating"
      @start="onSpeechStart"
      @interim="onInterim"
      @transcript="onTranscript"
      @cancel="onSpeechCancel"
    />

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
