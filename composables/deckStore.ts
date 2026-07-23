import { type ComputedRef, computed, reactive } from 'vue'
import type {
  ReadySlide,
  TemplateId,
  TemplateProps,
} from '../templates/catalog'
import {
  DEFAULT_SLIDE_COUNT,
  NEXT_TEASER_REVEAL_MS,
} from '../templates/constants'

/**
 * 生成フェーズ
 */
export const GENERATION_STATUS = {
  Idle: 'idle',
  Running: 'running',
  Done: 'done',
  Error: 'error',
} as const

export type GenerationStatus =
  (typeof GENERATION_STATUS)[keyof typeof GENERATION_STATUS]

type DeckState = {
  title: string
  slides: ReadySlide[]
  currentIndex: number
  status: GenerationStatus
  generatingIndex: number | null
  errorMessage: string
  slideCountTarget: number
}

const state = reactive<DeckState>({
  title: '',
  slides: [],
  currentIndex: 0,
  status: GENERATION_STATUS.Idle,
  generatingIndex: null,
  errorMessage: '',
  slideCountTarget: DEFAULT_SLIDE_COUNT,
})

type DeckStore = {
  state: DeckState
  currentSlide: ComputedRef<ReadySlide | null>
  isAwaitingNext: ComputedRef<boolean>
  reset: (title: string, slideCountTarget?: number) => void
  markGenerating: (index: number) => void
  pushSlide: (slide: ReadySlide) => void
  setNextTeaser: (index: number, nextTeaser: string) => void
  applyReadySlide: (slide: ReadySlide) => void
  markDone: () => void
  markError: (message: string) => void
  setCurrentIndex: (index: number) => void
}

/**
 * デッキ生成用の共有ストア
 */
export const useDeckStore = (): DeckStore => {
  /**
   * 生成開始時に状態を初期化する
   */
  const reset = (
    title: string,
    slideCountTarget: number = DEFAULT_SLIDE_COUNT,
  ): void => {
    state.title = title
    state.slides = []
    state.currentIndex = 0
    state.status = GENERATION_STATUS.Running
    state.generatingIndex = 0
    state.errorMessage = ''
    state.slideCountTarget = slideCountTarget
  }

  /**
   * 指定インデックスの生成中を記録する
   */
  const markGenerating = (index: number): void => {
    state.generatingIndex = index
    state.status = GENERATION_STATUS.Running
  }

  /**
   * スライドを追加または置換する
   */
  const pushSlide = (slide: ReadySlide): void => {
    const without = state.slides.filter((entry) => entry.index !== slide.index)
    const insertAt = without.findIndex((entry) => entry.index > slide.index)
    state.slides =
      insertAt === -1
        ? [...without, slide]
        : [...without.slice(0, insertAt), slide, ...without.slice(insertAt)]
    if (state.slides.length === 1) state.currentIndex = 0
  }

  /**
   * Next 予告文だけ更新する
   */
  const setNextTeaser = (index: number, nextTeaser: string): void => {
    state.slides = state.slides.map((slide) => {
      if (slide.index !== index) return slide
      return { ...slide, nextTeaser }
    })
  }

  /**
   * ready スライドを受け取り、予告文の演出込みで反映する
   */
  const applyReadySlide = (slide: ReadySlide): void => {
    pushSlide({
      ...slide,
      nextTeaser: '',
    })
    if (!slide.nextTeaser) return
    globalThis.setTimeout(() => {
      setNextTeaser(slide.index, slide.nextTeaser)
    }, NEXT_TEASER_REVEAL_MS)
  }

  /**
   * 生成完了にする
   */
  const markDone = (): void => {
    state.status = GENERATION_STATUS.Done
    state.generatingIndex = null
  }

  /**
   * エラー状態にする
   */
  const markError = (message: string): void => {
    state.status = GENERATION_STATUS.Error
    state.errorMessage = message
    state.generatingIndex = null
  }

  /**
   * 表示中インデックスを更新する
   */
  const setCurrentIndex = (index: number): void => {
    if (index < 0) return
    if (index >= state.slides.length) return
    state.currentIndex = index
  }

  /**
   * 表示中の完成スライド
   */
  const currentSlide = computed((): ReadySlide | null => {
    return state.slides[state.currentIndex] ?? null
  })

  /**
   * 表示中の次枚を待っているか
   */
  const isAwaitingNext = computed((): boolean => {
    if (state.status !== GENERATION_STATUS.Running) return false
    if (state.generatingIndex === null) return false
    const current = state.slides[state.currentIndex]
    if (!current) return false
    return state.generatingIndex > current.index
  })

  return {
    state,
    currentSlide,
    isAwaitingNext,
    reset,
    markGenerating,
    pushSlide,
    setNextTeaser,
    applyReadySlide,
    markDone,
    markError,
    setCurrentIndex,
  }
}

export type { ReadySlide, TemplateId, TemplateProps }
