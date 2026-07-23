import { readySlideSchema } from '../templates/catalog'
import { DEFAULT_SLIDE_COUNT } from '../templates/constants'
import {
  parseSseEventData,
  SSE_EVENT,
  type SseEvent,
} from '../templates/events'
import { GENERATION_STATUS, useDeckStore } from './deckStore'

const SSE_EVENT_PREFIX = 'event:' as const
const SSE_DATA_PREFIX = 'data:' as const

/**
 * SSE でデッキ生成を開始する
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

  store.markError(event.message)
}

export { GENERATION_STATUS }
