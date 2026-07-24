import { type ComputedRef, computed, reactive } from 'vue'
import {
  type ReadySlide,
  TEMPLATE_IDS,
  type TemplateId,
  type TemplateProps,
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

/**
 * ストリーミング中の下書きスライド
 * template 未確定なら null 相当、確定後は部分 props を保持する
 */
export type DraftSlide = {
  /** 次に確定する予定のインデックス */
  index: number
  /** ユーザの発話メモ（interim を含む最新スナップショット） */
  transcript: string
  /** LLM が最初に決めた template（未確定なら null） */
  template: TemplateId | null
  /** LLM が逐次埋めていく props（キーは template ごとに増える） */
  partialProps: Record<string, unknown>
  /** nextTeaser の途中スナップショット */
  nextTeaser: string
}

type DeckState = {
  title: string
  slides: ReadySlide[]
  currentIndex: number
  status: GenerationStatus
  generatingIndex: number | null
  errorMessage: string
  slideCountTarget: number
  /** 音声駆動フローで走っている下書き（Shift 押下中） */
  draftSlide: DraftSlide | null
}

const state = reactive<DeckState>({
  title: '',
  slides: [],
  currentIndex: 0,
  status: GENERATION_STATUS.Idle,
  generatingIndex: null,
  errorMessage: '',
  slideCountTarget: DEFAULT_SLIDE_COUNT,
  draftSlide: null,
})

type DeckStore = {
  state: DeckState
  currentSlide: ComputedRef<ReadySlide | null>
  isAwaitingNext: ComputedRef<boolean>
  nextSlideIndex: ComputedRef<number>
  isFinalized: ComputedRef<boolean>
  isDrafting: ComputedRef<boolean>
  reset: (title: string, slideCountTarget?: number) => void
  markGenerating: (index: number) => void
  markAwaitingInput: () => void
  pushSlide: (slide: ReadySlide) => void
  setNextTeaser: (index: number, nextTeaser: string) => void
  applyReadySlide: (slide: ReadySlide) => void
  markDone: () => void
  markError: (message: string) => void
  setCurrentIndex: (index: number) => void
  startDraft: (transcript: string) => void
  updateDraftTranscript: (transcript: string) => void
  applyDraftTemplate: (index: number, template: TemplateId) => void
  applyDraftProps: (
    index: number,
    props: Record<string, unknown>,
    nextTeaser?: string,
  ) => void
  clearDraft: () => void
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
    state.draftSlide = null
  }

  /**
   * 指定インデックスの生成中を記録する
   */
  const markGenerating = (index: number): void => {
    state.generatingIndex = index
    state.status = GENERATION_STATUS.Running
  }

  /**
   * 生成待ち（ユーザ発話待ち）に戻す
   * 音声駆動フローで、1枚を出し終えたあと次の Push-to-Talk まで待機する状態
   */
  const markAwaitingInput = (): void => {
    state.generatingIndex = null
    state.status = GENERATION_STATUS.Idle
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

  /**
   * 次に生成すべきインデックス
   */
  const nextSlideIndex = computed((): number => state.slides.length)

  /**
   * Closing スライドが到達済みか
   */
  const isFinalized = computed((): boolean => {
    return state.slides.some((slide) => slide.template === TEMPLATE_IDS.Closing)
  })

  /**
   * 音声駆動フローで下書き（Shift 押下中の枠）を持っているか
   */
  const isDrafting = computed((): boolean => state.draftSlide !== null)

  /**
   * 発話開始時に空の draft を作る
   * まだ template も props も未確定。transcript-echo 用の transcript だけ入る
   */
  const startDraft = (transcript: string): void => {
    state.draftSlide = {
      index: state.slides.length,
      transcript,
      template: null,
      partialProps: {},
      nextTeaser: '',
    }
  }

  /**
   * 発話中の interim を draft に流し込む
   */
  const updateDraftTranscript = (transcript: string): void => {
    if (!state.draftSlide) return
    state.draftSlide.transcript = transcript
  }

  /**
   * SSE の template 確定イベントを draft に反映する
   * 同じ index の draft でなければ捨てる（キャンセルされた古いレスポンス）
   */
  const applyDraftTemplate = (index: number, template: TemplateId): void => {
    if (!state.draftSlide) return
    if (state.draftSlide.index !== index) return
    if (state.draftSlide.template === template) return
    state.draftSlide.template = template
    state.draftSlide.partialProps = {}
  }

  /**
   * SSE の props 更新イベントを draft に反映する
   * 部分オブジェクトをまるっと差し替える（監視の再計算がシンプル）
   */
  const applyDraftProps = (
    index: number,
    props: Record<string, unknown>,
    nextTeaser?: string,
  ): void => {
    if (!state.draftSlide) return
    if (state.draftSlide.index !== index) return
    state.draftSlide.partialProps = { ...props }
    if (typeof nextTeaser === 'string') {
      state.draftSlide.nextTeaser = nextTeaser
    }
  }

  /**
   * draft を捨てる（Shift 離しで確定 slide に置き換わった時など）
   */
  const clearDraft = (): void => {
    state.draftSlide = null
  }

  return {
    state,
    currentSlide,
    isAwaitingNext,
    nextSlideIndex,
    isFinalized,
    isDrafting,
    reset,
    markGenerating,
    markAwaitingInput,
    pushSlide,
    setNextTeaser,
    applyReadySlide,
    markDone,
    markError,
    setCurrentIndex,
    startDraft,
    updateDraftTranscript,
    applyDraftTemplate,
    applyDraftProps,
    clearDraft,
  }
}

export type { ReadySlide, TemplateId, TemplateProps }

/**
 * dev モードでのみ window に露出し、ブラウザ DevTools / E2E から状態を直接触れるようにする
 * デモ検証時に音声入力なしで draft スライドを注入できる
 */
if (
  typeof window !== 'undefined' &&
  (import.meta as ImportMeta & { env?: { DEV?: boolean } }).env?.DEV
) {
  const globalWindow = window as Window & { __deckStore?: DeckStore }
  globalWindow.__deckStore = useDeckStore()
}
