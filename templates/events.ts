import { z } from 'zod'
import { readySlideSchema } from './catalog'

/**
 * SSE イベント名
 */
export const SSE_EVENT = {
  SlideGenerating: 'slide:generating',
  SlideReady: 'slide:ready',
  Done: 'done',
  Error: 'error',
} as const

export type SseEventName = (typeof SSE_EVENT)[keyof typeof SSE_EVENT]

export const slideGeneratingEventSchema = z.object({
  type: z.literal(SSE_EVENT.SlideGenerating),
  index: z.number().int().nonnegative(),
})

export const slideReadyEventSchema = z.intersection(
  z.object({
    type: z.literal(SSE_EVENT.SlideReady),
  }),
  readySlideSchema,
)

export const doneEventSchema = z.object({
  type: z.literal(SSE_EVENT.Done),
  title: z.string().min(1),
  slideCount: z.number().int().positive(),
})

export const errorEventSchema = z.object({
  type: z.literal(SSE_EVENT.Error),
  message: z.string().min(1),
})

/**
 * サーバー→クライアントの SSE ペイロード
 */
export const sseEventSchema = z.union([
  slideGeneratingEventSchema,
  slideReadyEventSchema,
  doneEventSchema,
  errorEventSchema,
])

export type SseEvent = z.infer<typeof sseEventSchema>

/**
 * slide:ready イベントを組み立てる
 */
export const toSlideReadyEvent = (
  slide: z.infer<typeof readySlideSchema>,
): z.infer<typeof slideReadyEventSchema> => {
  return {
    type: SSE_EVENT.SlideReady,
    ...slide,
  }
}

/**
 * SSE data JSON を検証する
 */
export const parseSseEventData = (data: string): SseEvent | null => {
  try {
    return sseEventSchema.parse(JSON.parse(data))
  } catch {
    return null
  }
}
