import 'dotenv/config'

import { serve } from '@hono/node-server'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { streamSSE } from 'hono/streaming'
import type { ReadySlide } from '../templates/catalog'
import { clampSlideCount } from '../templates/constants'
import {
  SSE_EVENT,
  type SseEvent,
  toSlideReadyEvent,
} from '../templates/events'
import { loadDeckCache, saveDeckCache } from './cache'
import {
  generateSlide,
  isMockGeneration,
  resolveModelId,
  resolveSlideCount,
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

console.log(
  `[generative-slidev] API on http://localhost:${PORT} (mock=${isMockGeneration()})`,
)

serve({
  fetch: app.fetch,
  port: PORT,
})
