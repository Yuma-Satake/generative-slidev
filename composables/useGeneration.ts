import { readySlideSchema, TEMPLATE_IDS } from '../templates/catalog'
import { CLOSING_KEYWORDS, DEFAULT_SLIDE_COUNT } from '../templates/constants'
import {
  parseSseEventData,
  SSE_EVENT,
  type SseEvent,
} from '../templates/events'
import { GENERATION_STATUS, useDeckStore } from './deckStore'

const SSE_EVENT_PREFIX = 'event:' as const
const SSE_DATA_PREFIX = 'data:' as const
const TEASER_MAX_LENGTH = 32 as const

/**
 * 発話内容から「まとめ」系キーワードを検出して Closing を強制すべきか判定する
 */
export const shouldFinalize = (transcript: string): boolean => {
  const normalized = transcript.trim()
  if (!normalized) return false
  return CLOSING_KEYWORDS.some((keyword) => normalized.includes(keyword))
}

/**
 * タイトルだけを受け取り、Title スライド1枚を生成して deckStore に流し込む
 * 音声駆動フローの初動として使う
 */
export const startWithTitle = async (title: string): Promise<void> => {
  const trimmed = title.trim()
  if (!trimmed) return

  const store = useDeckStore()
  store.reset(trimmed, 0)
  store.markGenerating(0)

  const response = await requestSlideOnce({
    title: trimmed,
    transcript: '',
    finalize: false,
    previousSlides: [],
  })
  if (!response.ok || response.slides.length === 0) {
    store.markError('開始できませんでした。もう一度試してください。')
    return
  }
  response.slides.forEach((slide) => {
    store.applyReadySlide(slide)
  })
  store.markAwaitingInput()
}

/**
 * 音声メモを受け取り、次の 1〜3 枚を生成して deckStore に流し込む
 */
export const requestNextSlide = async (transcript: string): Promise<void> => {
  const store = useDeckStore()
  const title = store.state.title.trim()
  if (!title) return
  if (store.isFinalized.value) return

  const nextIndex = store.nextSlideIndex.value
  const previousSlides = [...store.state.slides]
  const finalize = shouldFinalize(transcript)

  store.markGenerating(nextIndex)

  const response = await requestSlideOnce({
    title,
    transcript,
    finalize,
    previousSlides,
  })
  if (!response.ok || response.slides.length === 0) {
    store.markError('生成に失敗しました。もう一度話してみてください。')
    return
  }
  response.slides.forEach((slide) => {
    store.applyReadySlide(slide)
  })
  // 自動遷移はしない。ユーザが手動で進めるまで直前のスライドに留まる。
  // 直前スライドの nextTeaser を新しいスライドの内容に差し替えて Next チップに反映する
  const firstNewSlide = response.slides[0]
  const anchorIndex = firstNewSlide.index - 1
  if (anchorIndex >= 0) {
    store.setNextTeaser(anchorIndex, teaserFromSlide(firstNewSlide))
  }
  if (finalize) {
    store.markDone()
    return
  }
  store.markAwaitingInput()
}

/**
 * ReadySlide から Next チップ用の短い teaser 文字列を作る
 */
const teaserFromSlide = (
  slide: ReturnType<typeof readySlideSchema.parse>,
): string => {
  const raw =
    slide.template === TEMPLATE_IDS.Quote
      ? slide.props.quote
      : slide.props.heading
  const trimmed = raw.trim()
  if (trimmed.length <= TEASER_MAX_LENGTH) return trimmed
  return `${trimmed.slice(0, TEASER_MAX_LENGTH)}…`
}

type SlideRequestPayload = {
  title: string
  transcript: string
  finalize: boolean
  previousSlides: unknown[]
}

type SlideRequestResult =
  | { ok: true; slides: ReturnType<typeof readySlideSchema.parse>[] }
  | { ok: false }

/**
 * /api/slides/next を1回叩いて ReadySlide 配列（1〜3枚）を得る
 * 旧形式（{ slide }）も後方互換で受ける
 */
const requestSlideOnce = async (
  payload: SlideRequestPayload,
): Promise<SlideRequestResult> => {
  try {
    const response = await fetch('/api/slides/next', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    if (!response.ok) return { ok: false }
    const data = (await response.json()) as {
      slides?: unknown[]
      slide?: unknown
    }
    const rawSlides = Array.isArray(data.slides)
      ? data.slides
      : data.slide !== undefined
        ? [data.slide]
        : []
    if (rawSlides.length === 0) return { ok: false }
    const slides = rawSlides.map((slide) => readySlideSchema.parse(slide))
    return { ok: true, slides }
  } catch {
    return { ok: false }
  }
}

/**
 * SSE でデッキ生成を開始する（従来の一括生成フロー）
 */
export const startGeneration = async (
  title: string,
  slideCount = DEFAULT_SLIDE_COUNT,
): Promise<void> => {
  const store = useDeckStore()
  store.reset(title, slideCount)

  try {
    const response = await fetch('/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, slideCount }),
    })

    if (!response.ok || !response.body) {
      store.markError('開始できませんでした。もう一度試してください。')
      return
    }

    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    await consumeSse(reader, decoder, '')
  } catch {
    store.markError('開始できませんでした。もう一度試してください。')
  }
}

/**
 * ウォームアップを叩く
 */
export const warmupGeneration = async (): Promise<boolean> => {
  try {
    const response = await fetch('/api/warmup', { method: 'POST' })
    return response.ok
  } catch {
    return false
  }
}

/**
 * SSE ストリームを再帰的に消費する
 */
const consumeSse = async (
  reader: ReadableStreamDefaultReader<Uint8Array>,
  decoder: TextDecoder,
  buffer: string,
): Promise<void> => {
  const { done, value } = await reader.read()
  if (done) return

  const merged = `${buffer}${decoder.decode(value, { stream: true })}`
  const chunks = merged.split('\n\n')
  const rest = chunks.at(-1) ?? ''
  const completeChunks = chunks.slice(0, -1)

  completeChunks.forEach((chunk) => {
    const event = parseSseChunk(chunk)
    if (!event) return
    applyServerEvent(event)
  })

  await consumeSse(reader, decoder, rest)
}

/**
 * SSE チャンク文字列をイベントに変換する
 */
const parseSseChunk = (chunk: string): SseEvent | null => {
  const lines = chunk.split('\n')
  const eventName =
    lines
      .find((line) => line.startsWith(SSE_EVENT_PREFIX))
      ?.slice(SSE_EVENT_PREFIX.length)
      .trim() ?? ''
  const data = lines
    .filter((line) => line.startsWith(SSE_DATA_PREFIX))
    .map((line) => line.slice(SSE_DATA_PREFIX.length).trim())
    .join('')

  if (!data) return null

  const parsed = parseSseEventData(data)
  if (!parsed) return null
  if (eventName && parsed.type !== eventName) return null
  return parsed
}

/**
 * サーバーイベントをストアへ反映する
 */
const applyServerEvent = (event: SseEvent): void => {
  const store = useDeckStore()

  if (event.type === SSE_EVENT.SlideGenerating) {
    store.markGenerating(event.index)
    return
  }

  if (event.type === SSE_EVENT.SlideReady) {
    store.applyReadySlide(
      readySlideSchema.parse({
        index: event.index,
        template: event.template,
        props: event.props,
        nextTeaser: event.nextTeaser,
      }),
    )
    return
  }

  if (event.type === SSE_EVENT.Done) {
    store.markDone()
    return
  }

  if (event.type === SSE_EVENT.Error) {
    store.markError(event.message)
    return
  }

  // stream 系イベントは startGeneration の SSE では発火しない前提。無視する。
}

export { GENERATION_STATUS }
