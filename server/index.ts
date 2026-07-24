import 'dotenv/config'

import { serve } from '@hono/node-server'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { streamSSE } from 'hono/streaming'
import { z } from 'zod'
import {
  type ReadySlide,
  readySlideSchema,
  summarizeSlideHeading,
} from '../templates/catalog'
import { clampSlideCount } from '../templates/constants'
import {
  SSE_EVENT,
  type SseEvent,
  toSlideReadyEvent,
} from '../templates/events'
import { loadDeckCache, saveDeckCache } from './cache'
import {
  generateSlide,
  generateSlides,
  isMockGeneration,
  resolveModelId,
  resolveSlideCount,
  streamSlide,
  warmupModel,
} from './generate'
import { elapsedMs, logError, logInfo, startTimer } from './log'

const DEFAULT_API_PORT = 8787 as const
const DEFAULT_SLIDEV_PORT = 3030 as const
const PORT = Number(process.env.PORT ?? DEFAULT_API_PORT)
const CLIENT_ERROR_MESSAGE = 'リクエストを処理できませんでした' as const

const app = new Hono()

app.use(
  '*',
  cors({
    origin: [
      `http://localhost:${DEFAULT_SLIDEV_PORT}`,
      `http://127.0.0.1:${DEFAULT_SLIDEV_PORT}`,
    ],
  }),
)

/**
 * ヘルスチェック
 */
app.get('/api/health', (c) => {
  return c.json({
    ok: true,
    mock: isMockGeneration(),
    model: resolveModelId(),
  })
})

/**
 * モデルウォームアップ
 */
app.post('/api/warmup', async (c) => {
  try {
    await warmupModel()
    return c.json({ ok: true })
  } catch {
    return c.json({ ok: false, message: CLIENT_ERROR_MESSAGE }, 500)
  }
})

/**
 * 1枚ずつスライドを生成して SSE で流す
 */
app.post('/api/generate', async (c) => {
  const body = await c.req.json<{
    title?: string
    slideCount?: number
    replayCache?: boolean
  }>()
  const title = body.title?.trim()
  if (!title) return c.json({ error: 'title is required' }, 400)

  const slideCount = body.slideCount
    ? clampSlideCount(body.slideCount)
    : resolveSlideCount()

  return streamSSE(c, async (stream) => {
    /**
     * SSE イベントを1件送信する
     */
    const send = async (event: SseEvent): Promise<void> => {
      await stream.writeSSE({
        event: event.type,
        data: JSON.stringify(event),
      })
    }

    const deckStartedAt = startTimer()
    logInfo('deck.start', {
      title,
      slideCount,
      mock: isMockGeneration(),
      model: resolveModelId(),
    })

    try {
      if (body.replayCache || process.env.REPLAY_CACHE === '1') {
        const cached = await loadDeckCache()
        if (cached) {
          await replayCachedDeck(cached.slides, cached.title, send)
          logInfo('deck.done', {
            title: cached.title,
            slideCount: cached.slides.length,
            source: 'cache',
            durationMs: elapsedMs(deckStartedAt),
          })
          return
        }
      }

      const slides = await generateDeckSequentially({
        title,
        slideCount,
        send,
      })
      await saveDeckCache(title, slides)
      await send({
        type: SSE_EVENT.Done,
        title,
        slideCount,
      })
      logInfo('deck.done', {
        title,
        slideCount: slides.length,
        source: 'generate',
        durationMs: elapsedMs(deckStartedAt),
      })
    } catch (error) {
      logError('deck.failed', {
        title,
        slideCount,
        durationMs: elapsedMs(deckStartedAt),
        reason: error instanceof Error ? error.message : 'Unknown error',
      })
      await send({
        type: SSE_EVENT.Error,
        message: CLIENT_ERROR_MESSAGE,
      })
    }
  })
})

type SendEvent = (event: SseEvent) => Promise<void>

/**
 * キャッシュ済みデッキを順に再生する
 */
const replayCachedDeck = async (
  slides: ReadySlide[],
  title: string,
  send: SendEvent,
): Promise<void> => {
  /**
   * キャッシュ済みスライドを1枚ずつ再生する
   */
  const replayOne = async (index: number): Promise<void> => {
    const slide = slides[index]
    if (!slide) return
    await send({ type: SSE_EVENT.SlideGenerating, index: slide.index })
    await send(toSlideReadyEvent(slide))
    await replayOne(index + 1)
  }

  await replayOne(0)
  await send({
    type: SSE_EVENT.Done,
    title,
    slideCount: slides.length,
  })
}

/**
 * デッキを1枚ずつ生成しながら SSE 送信する
 */
const generateDeckSequentially = async (input: {
  title: string
  slideCount: number
  send: SendEvent
}): Promise<ReadySlide[]> => {
  /**
   * 指定インデックスから順に生成して蓄積する
   */
  const run = async (
    index: number,
    previousSlides: ReadySlide[],
  ): Promise<ReadySlide[]> => {
    if (index >= input.slideCount) return previousSlides

    await input.send({ type: SSE_EVENT.SlideGenerating, index })
    const slide = await generateSlide({
      deckTitle: input.title,
      index,
      slideCount: input.slideCount,
      previousSlides,
    })
    await input.send(toSlideReadyEvent(slide))
    return run(index + 1, [...previousSlides, slide])
  }

  return run(0, [])
}

/**
 * 音声駆動フロー用の1枚生成エンドポイント
 * 逐次生成なので slideCount は 0（未確定）でも受け付ける
 */
const slidesNextRequestSchema = z.object({
  title: z.string().min(1),
  transcript: z.string().max(4000).optional().default(''),
  finalize: z.boolean().optional().default(false),
  previousSlides: z.array(readySlideSchema).default([]),
})

const TRANSCRIPT_LOG_PREVIEW_MAX = 120 as const

/**
 * 長い transcript をログ用に短縮する
 */
const previewText = (text: string): string => {
  const normalized = text.replace(/\s+/g, ' ').trim()
  if (normalized.length <= TRANSCRIPT_LOG_PREVIEW_MAX) return normalized
  return `${normalized.slice(0, TRANSCRIPT_LOG_PREVIEW_MAX)}…`
}

app.post('/api/slides/next', async (c) => {
  const parsed = slidesNextRequestSchema.safeParse(await c.req.json())
  if (!parsed.success) {
    return c.json({ error: 'invalid payload' }, 400)
  }
  const payload = parsed.data
  const nextIndex = payload.previousSlides.length
  const startedAt = startTimer()

  logInfo('slide.request', {
    title: payload.title,
    index: nextIndex,
    finalize: payload.finalize,
    transcriptLength: payload.transcript.length,
    transcript: previewText(payload.transcript),
  })

  try {
    const slides = await generateSlides({
      deckTitle: payload.title,
      index: nextIndex,
      slideCount: 0,
      previousSlides: payload.previousSlides,
      transcript: payload.transcript,
      isClosing: payload.finalize,
    })
    slides.forEach((slide) => {
      logInfo('slide.done', {
        index: slide.index,
        template: slide.template,
        finalize: payload.finalize,
        heading: previewText(summarizeSlideHeading(slide)),
        durationMs: elapsedMs(startedAt),
      })
    })
    return c.json({ slides })
  } catch (error) {
    logError('slide.failed', {
      index: nextIndex,
      durationMs: elapsedMs(startedAt),
      reason: error instanceof Error ? error.message : 'Unknown error',
    })
    return c.json({ error: CLIENT_ERROR_MESSAGE }, 500)
  }
})

/**
 * 音声駆動フロー用のストリーミング生成エンドポイント
 * interim transcript を受け、fine-grained tool streaming で部分 props を SSE 配信する
 * クライアントは前の接続を close して再送する（burst 戦略）
 */
app.post('/api/slides/stream', async (c) => {
  const parsed = slidesNextRequestSchema.safeParse(await c.req.json())
  if (!parsed.success) {
    return c.json({ error: 'invalid payload' }, 400)
  }
  const payload = parsed.data
  const nextIndex = payload.previousSlides.length
  const startedAt = startTimer()

  logInfo('slide.stream.start', {
    title: payload.title,
    index: nextIndex,
    finalize: payload.finalize,
    transcriptLength: payload.transcript.length,
    transcript: previewText(payload.transcript),
  })

  return streamSSE(c, async (stream) => {
    const controller = new AbortController()
    stream.onAbort(() => {
      controller.abort()
    })

    const send = async (event: SseEvent): Promise<void> => {
      await stream.writeSSE({
        event: event.type,
        data: JSON.stringify(event),
      })
    }

    try {
      for await (const event of streamSlide(
        {
          deckTitle: payload.title,
          index: nextIndex,
          slideCount: 0,
          previousSlides: payload.previousSlides,
          transcript: payload.transcript,
          isClosing: payload.finalize,
        },
        { abortSignal: controller.signal },
      )) {
        if (controller.signal.aborted) break

        if (event.type === 'template') {
          await send({
            type: SSE_EVENT.StreamTemplate,
            index: nextIndex,
            template: event.template,
          })
          continue
        }
        if (event.type === 'props') {
          await send({
            type: SSE_EVENT.StreamProps,
            index: nextIndex,
            props: event.props,
            nextTeaser: event.nextTeaser,
          })
          continue
        }
        if (event.type === 'ready') {
          await send(toSlideReadyEvent(event.slide))
          continue
        }
        if (event.type === 'cancelled') {
          await send({
            type: SSE_EVENT.StreamCancelled,
            index: nextIndex,
          })
          continue
        }
        if (event.type === 'error') {
          await send({ type: SSE_EVENT.Error, message: event.message })
        }
      }
    } catch (error) {
      if (controller.signal.aborted) {
        logInfo('slide.stream.aborted', {
          index: nextIndex,
          durationMs: elapsedMs(startedAt),
        })
        return
      }
      logError('slide.stream.failed', {
        index: nextIndex,
        durationMs: elapsedMs(startedAt),
        reason: error instanceof Error ? error.message : 'Unknown error',
      })
      await send({ type: SSE_EVENT.Error, message: CLIENT_ERROR_MESSAGE })
    }
  })
})

console.log(
  `[generative-slidev] API on http://localhost:${PORT} (mock=${isMockGeneration()})`,
)

serve({
  fetch: app.fetch,
  port: PORT,
})
