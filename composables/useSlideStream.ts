import {
  type ReadySlide,
  readySlideSchema,
  templateIdSchema,
} from '../templates/catalog'
import {
  parseSseEventData,
  SSE_EVENT,
  type SseEvent,
} from '../templates/events'
import { useDeckStore } from './deckStore'

const SSE_EVENT_PREFIX = 'event:' as const
const SSE_DATA_PREFIX = 'data:' as const

type StreamCallbacks = {
  /** ストリームで最終確定 slide が得られたときに呼ばれる */
  onReady?: (slide: ReadySlide) => void
  /** ネットワークやサーバーが失敗したときに呼ばれる */
  onError?: (message: string) => void
}

type UseSlideStreamReturn = {
  /** 発話 interim 更新のたびに呼び、直前のストリームは abort して再送する */
  restart: (transcript: string) => void
  /** 現在走っているストリームを打ち切る */
  cancel: () => void
  /** ストリームが走っているか */
  isStreaming: () => boolean
}

/**
 * burst 戦略でスライドストリームを回す composable
 * interim transcript が来るたび restart で新しい接続を張り、前の接続は AbortController で kill
 * 受信した template / props イベントは deckStore の draftSlide に流し込む
 */
export const useSlideStream = (
  callbacks: StreamCallbacks = {},
): UseSlideStreamReturn => {
  const store = useDeckStore()
  let currentController: AbortController | null = null

  const cancel = (): void => {
    if (currentController) {
      currentController.abort()
      currentController = null
    }
  }

  const isStreaming = (): boolean => currentController !== null

  const restart = (transcript: string): void => {
    if (!store.state.draftSlide) return
    cancel()

    const controller = new AbortController()
    currentController = controller
    const index = store.state.draftSlide.index

    void runStream({
      transcript,
      controller,
      onSettled: () => {
        if (currentController === controller) currentController = null
      },
    }).catch((error) => {
      if (controller.signal.aborted) return
      const message = error instanceof Error ? error.message : String(error)
      callbacks.onError?.(message)
    })

    // 次イベントで参照するため index を残しておく
    void index
  }

  const runStream = async (input: {
    transcript: string
    controller: AbortController
    onSettled: () => void
  }): Promise<void> => {
    try {
      const store = useDeckStore()
      const draft = store.state.draftSlide
      if (!draft) return
      const response = await fetch('/api/slides/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: store.state.title,
          transcript: input.transcript,
          finalize: false,
          previousSlides: store.state.slides,
        }),
        signal: input.controller.signal,
      })
      if (!response.ok || !response.body) {
        if (!input.controller.signal.aborted) {
          callbacks.onError?.('stream: failed to start')
        }
        return
      }
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      await consumeSse(reader, decoder, '', input.controller, callbacks)
    } finally {
      input.onSettled()
    }
  }

  return { restart, cancel, isStreaming }
}

/**
 * SSE ストリームを再帰的に消費して applyDraft* に振り分ける
 */
const consumeSse = async (
  reader: ReadableStreamDefaultReader<Uint8Array>,
  decoder: TextDecoder,
  buffer: string,
  controller: AbortController,
  callbacks: StreamCallbacks,
): Promise<void> => {
  if (controller.signal.aborted) return
  const { done, value } = await reader.read()
  if (done) return

  const merged = `${buffer}${decoder.decode(value, { stream: true })}`
  const chunks = merged.split('\n\n')
  const rest = chunks.at(-1) ?? ''
  const completeChunks = chunks.slice(0, -1)

  for (const chunk of completeChunks) {
    if (controller.signal.aborted) return
    const event = parseSseChunk(chunk)
    if (!event) continue
    applyStreamEvent(event, callbacks)
  }

  await consumeSse(reader, decoder, rest, controller, callbacks)
}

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

const applyStreamEvent = (
  event: SseEvent,
  callbacks: StreamCallbacks,
): void => {
  const store = useDeckStore()

  if (event.type === SSE_EVENT.StreamTemplate) {
    const template = templateIdSchema.safeParse(event.template)
    if (!template.success) return
    store.applyDraftTemplate(event.index, template.data)
    return
  }

  if (event.type === SSE_EVENT.StreamProps) {
    store.applyDraftProps(event.index, event.props, event.nextTeaser)
    return
  }

  if (event.type === SSE_EVENT.SlideReady) {
    // stream 経路の完成イベントも受け付ける（final-refetch なしの構成でも動くように）
    const parsed = readySlideSchema.safeParse({
      index: event.index,
      template: event.template,
      props: event.props,
      nextTeaser: event.nextTeaser,
    })
    if (!parsed.success) return
    callbacks.onReady?.(parsed.data)
    return
  }

  if (event.type === SSE_EVENT.StreamCancelled) {
    return
  }

  if (event.type === SSE_EVENT.Error) {
    callbacks.onError?.(event.message)
    return
  }
}
