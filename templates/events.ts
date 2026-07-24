import { z } from 'zod'
import { readySlideSchema, templateIdSchema } from './catalog'

/**
 * SSE イベント名
 */
export const SSE_EVENT = {
  SlideGenerating: 'slide:generating',
  SlideReady: 'slide:ready',
  StreamTemplate: 'slide:stream:template',
  StreamProps: 'slide:stream:props',
  StreamCancelled: 'slide:stream:cancelled',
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

/**
 * ストリーミング中に、部分パースから template が特定できた瞬間に流す
 */
export const streamTemplateEventSchema = z.object({
  type: z.literal(SSE_EVENT.StreamTemplate),
  index: z.number().int().nonnegative(),
  template: templateIdSchema,
})

/**
 * ストリーミング中に、部分パースで得られた最新の props スナップショットを流す
 * props はまだ schema 未検証。単純な key/value のみ
 */
export const streamPropsEventSchema = z.object({
  type: z.literal(SSE_EVENT.StreamProps),
  index: z.number().int().nonnegative(),
  props: z.record(z.string(), z.unknown()),
  nextTeaser: z.string().optional(),
})

/**
 * ストリームがサーバ側でキャンセルされたことを通知する
 */
export const streamCancelledEventSchema = z.object({
  type: z.literal(SSE_EVENT.StreamCancelled),
  index: z.number().int().nonnegative(),
})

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
  streamTemplateEventSchema,
  streamPropsEventSchema,
  streamCancelledEventSchema,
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
