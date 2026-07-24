import { createAmazonBedrock } from '@ai-sdk/amazon-bedrock'
import { fromNodeProviderChain } from '@aws-sdk/credential-providers'
import type { LanguageModel } from 'ai'
import { generateText, streamText, tool } from 'ai'
import { z } from 'zod'
import {
  type ReadySlide,
  slideGenerationSchema,
  TEMPLATE_IDS,
  type TemplateId,
  type TemplateProps,
  templateIdSchema,
  toReadySlide,
} from '../templates/catalog'
import {
  AGENDA_SLIDE_INDEX,
  clampSlideCount,
  DEFAULT_MODEL_ID,
  DEFAULT_SLIDE_COUNT,
  MOCK_BASE_DELAY_MS,
  MOCK_INDEX_DELAY_MS,
  SHORT_DELAY_MS,
  SLIDE_MAX_OUTPUT_TOKENS,
  WARMUP_MAX_OUTPUT_TOKENS,
} from '../templates/constants'
import {
  AGENDA_FALLBACK_PROPS,
  buildFallbackSlide,
  CLOSING_FALLBACK_PROPS,
} from '../templates/fallback'
import { parsePartialJson } from '../templates/partialJson'
import {
  buildSlideUserPrompt,
  buildSystemPrompt,
  resolveForcedTemplate,
} from '../templates/prompts'
import { elapsedMs, logError, logInfo, startTimer } from './log'

const MAX_RETRIES = 1 as const
const MAX_SLIDES_PER_CALL = 3 as const

export type GenerateSlideInput = {
  deckTitle: string
  index: number
  slideCount: number
  previousSlides: ReadySlide[]
  /** 音声駆動フローの口述メモ */
  transcript?: string
  /** 最終枚として Closing を強制する */
  isClosing?: boolean
}

/**
 * 環境変数からスライド枚数を読む
 */
export const resolveSlideCount = (): number => {
  const raw = Number(process.env.SLIDE_COUNT ?? DEFAULT_SLIDE_COUNT)
  return clampSlideCount(raw)
}

/**
 * モック生成かどうかを判定する
 */
export const isMockGeneration = (): boolean => {
  return process.env.MOCK_GENERATION === '1'
}

/**
 * 既定モデル ID を返す
 */
export const resolveModelId = (): string => {
  return process.env.BEDROCK_MODEL_ID ?? DEFAULT_MODEL_ID
}

/**
 * 指定ミリ秒待機する
 */
const sleep = async (ms: number): Promise<void> => {
  await new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

/**
 * モックで1枚分のスライドを返す
 */
export const generateMockSlide = async (
  input: GenerateSlideInput,
): Promise<ReadySlide> => {
  await sleep(MOCK_BASE_DELAY_MS + input.index * MOCK_INDEX_DELAY_MS)
  return buildFallbackSlide(input.index, input.deckTitle, {
    slideCount: input.slideCount,
    transcript: input.transcript,
    isClosing: input.isClosing,
  })
} /**
 * Bedrock モデルハンドルを作る
 */
const createModel = (): LanguageModel => {
  const resolveCredentials = fromNodeProviderChain()
  const bedrock = createAmazonBedrock({
    region: process.env.AWS_REGION ?? 'ap-northeast-1',
    credentialProvider: async () => {
      const credentials = await resolveCredentials()
      return {
        accessKeyId: credentials.accessKeyId,
        secretAccessKey: credentials.secretAccessKey,
        sessionToken: credentials.sessionToken,
      }
    },
  })
  return bedrock(resolveModelId())
}

/**
 * エラーをログ用メッセージにする
 */
const toErrorMessage = (error: unknown): string => {
  if (error instanceof Error) return error.message
  return 'Unknown error'
}

type AttemptResult =
  | { ok: true; slides: ReadySlide[] }
  | { ok: false; message: string }

const emitSlidesPayloadSchema = z.object({
  /** 生成する 1〜3 枚のスライド。順序が表示順 */
  slides: z.array(slideGenerationSchema).min(1).max(MAX_SLIDES_PER_CALL),
})

/**
 * tool 入力から slides 配列を取り出す
 * Bedrock 側が slides を JSON 文字列で返すことがあるため両対応する
 * 個別スライドは repairRawSlide で軽く整えてから schema 検証する
 */
const parseEmitSlidesInput = (
  input: unknown,
): z.infer<typeof slideGenerationSchema>[] => {
  if (typeof input !== 'object' || input === null) {
    throw new Error('emitSlides input must be an object')
  }

  const record = input as Record<string, unknown>
  const rawList = extractRawSlidesList(record)
  if (rawList.length === 0) throw new Error('emitSlides returned empty')

  return rawList.map((raw) => slideGenerationSchema.parse(repairRawSlide(raw)))
}

/**
 * 入力から生の slides 配列（未検証）を取り出す
 */
const extractRawSlidesList = (record: Record<string, unknown>): unknown[] => {
  if ('slides' in record) {
    const value = record.slides
    const parsed = typeof value === 'string' ? JSON.parse(value) : value
    if (!Array.isArray(parsed)) throw new Error('slides must be an array')
    return parsed.slice(0, MAX_SLIDES_PER_CALL)
  }
  // 単数 slide しか返さないモデルへの後方互換
  if ('slide' in record) {
    const slideValue = record.slide
    const parsed =
      typeof slideValue === 'string' ? JSON.parse(slideValue) : slideValue
    return [parsed]
  }
  return [record]
}

/**
 * 生の slide オブジェクトを最低限整える
 * hard 制約（items 3〜5 など）を破るときは安全な template に降格する
 */
const repairRawSlide = (raw: unknown): unknown => {
  if (typeof raw !== 'object' || raw === null) return raw
  const source = raw as Record<string, unknown>
  const template = source.template
  const props =
    typeof source.props === 'object' && source.props !== null
      ? { ...(source.props as Record<string, unknown>) }
      : {}
  const nextTeaser =
    typeof source.nextTeaser === 'string' ? source.nextTeaser : ''

  if (template === TEMPLATE_IDS.Bullets) {
    const items = normalizeStringArray(props.items)
    if (items.length < 3) {
      return demoteToSection(props, nextTeaser, items[0])
    }
    return {
      template,
      props: { ...props, items: items.slice(0, 5) },
      nextTeaser,
    }
  }

  if (template === TEMPLATE_IDS.TwoCols) {
    const required = ['leftTitle', 'leftBody', 'rightTitle', 'rightBody']
    const hasAll = required.every(
      (key) => typeof props[key] === 'string' && (props[key] as string).length,
    )
    if (!hasAll) return demoteToSection(props, nextTeaser)
    return { template, props, nextTeaser }
  }

  if (template === TEMPLATE_IDS.Closing) {
    const takeaways = normalizeStringArray(props.takeaways)
    const padded =
      takeaways.length === 0
        ? ['つづく', 'つづく']
        : takeaways.length === 1
          ? [takeaways[0], takeaways[0]]
          : takeaways
    return {
      template,
      props: { ...props, takeaways: padded.slice(0, 4) },
      nextTeaser,
    }
  }

  return { template, props, nextTeaser }
}

/**
 * 文字列配列を正規化して空要素を除く
 */
const normalizeStringArray = (value: unknown): string[] => {
  if (!Array.isArray(value)) return []
  return value.flatMap((entry) => {
    if (typeof entry !== 'string') return []
    const trimmed = entry.trim()
    if (!trimmed) return []
    return [trimmed]
  })
}

/**
 * 制約を満たせない Bullets / TwoCols を Section に降格する
 */
const demoteToSection = (
  props: Record<string, unknown>,
  nextTeaser: string,
  fallbackHeading?: string,
): unknown => {
  const label = typeof props.label === 'string' ? props.label : ''
  const heading =
    typeof props.heading === 'string' && props.heading.length
      ? props.heading
      : (fallbackHeading ?? 'ポイント')
  return {
    template: TEMPLATE_IDS.Section,
    props: { label, heading },
    nextTeaser,
  }
}

/**
 * Bedrock 向けに tool 呼び出しで 1〜3 枚分の構造化出力を取る
 * JP Bedrock は generateObject の output_config.format を拒否するため tool 経路を使う
 */
const generateSlidesObject = async (
  input: GenerateSlideInput,
): Promise<z.infer<typeof slideGenerationSchema>[]> => {
  const constrainToOne = shouldConstrainToSingle(input)
  const emitSlides = tool({
    description: constrainToOne
      ? 'このスライド1枚を確定する。slides 配列には1要素だけ入れる。'
      : '発話メモの論点数に応じて 1〜3 枚のスライドを一度に確定する。slides は表示順の配列。',
    inputSchema: emitSlidesPayloadSchema,
  })

  const hasTranscript = Boolean(input.transcript?.trim())

  const result = await generateText({
    model: createModel(),
    system: buildSystemPrompt(),
    prompt: buildSlideUserPrompt(input),
    tools: { emitSlides },
    toolChoice: { type: 'tool', toolName: 'emitSlides' },
    maxOutputTokens: SLIDE_MAX_OUTPUT_TOKENS,
    temperature: hasTranscript ? 0.2 : 0.6,
  })

  const call = result.toolCalls.find((entry) => entry.toolName === 'emitSlides')
  if (!call) throw new Error('emitSlides tool was not called')
  return parseEmitSlidesInput(call.input)
}

/**
 * 出力を1枚に絞るべきかを返す
 * 最初の Title 枚と、Closing 強制時は複数枚を許さない
 */
const shouldConstrainToSingle = (input: GenerateSlideInput): boolean => {
  if (input.index === 0) return true
  if (input.isClosing) return true
  return false
}

/**
 * 1回分のモデル呼び出しを試す
 * 発話1回で 1〜3 枚まで返り得る
 */
const tryGenerateOnce = async (
  input: GenerateSlideInput,
): Promise<AttemptResult> => {
  const constrainToOne = shouldConstrainToSingle(input)

  try {
    const rawSlides = await generateSlidesObject(input)
    if (rawSlides.length === 0) throw new Error('emitSlides returned empty')
    const objects = constrainToOne ? rawSlides.slice(0, 1) : rawSlides

    const slides = objects.map((object, offset) => {
      const idx = input.index + offset
      const isLastInResponse = offset === objects.length - 1
      const finalizeThis = Boolean(input.isClosing) && isLastInResponse
      const isLastByIndex = input.slideCount > 0 && idx === input.slideCount - 1
      const isLast = finalizeThis || isLastByIndex

      const forced = resolveForcedTemplate({
        index: idx,
        slideCount: input.slideCount,
        isClosing: finalizeThis,
      })
      const template = forced ?? object.template
      const rawProps: TemplateProps =
        forced && forced !== object.template
          ? propsFromForcedTemplate(forced, object.props, input.deckTitle)
          : object.props
      const props = alignPropsToTemplate({
        index: idx,
        slideCount: input.slideCount,
        template,
        props: rawProps,
        deckTitle: input.deckTitle,
      })
      const nextTeaser = isLast ? '' : object.nextTeaser

      return toReadySlide({ index: idx, template, props, nextTeaser })
    })

    return { ok: true, slides }
  } catch (error) {
    return { ok: false, message: toErrorMessage(error) }
  }
}

/**
 * 強制テンプレート向けに props を最低限そろえる
 */
const propsFromForcedTemplate = (
  template: TemplateId,
  props: TemplateProps,
  deckTitle: string,
): TemplateProps => {
  if (template === TEMPLATE_IDS.Title) {
    if ('heading' in props) {
      return {
        heading: deckTitle,
        subheading: props.heading,
      }
    }
    return {
      heading: deckTitle,
      subheading: '',
    }
  }
  if (template === TEMPLATE_IDS.Bullets) {
    if ('items' in props) {
      return {
        label: AGENDA_FALLBACK_PROPS.label,
        heading: AGENDA_FALLBACK_PROPS.heading,
        items: props.items,
      }
    }
    return AGENDA_FALLBACK_PROPS
  }
  if (template === TEMPLATE_IDS.Closing) return CLOSING_FALLBACK_PROPS
  return props
}

/**
 * 位置ポリシーに合わせて props を整える
 */
const alignPropsToTemplate = (input: {
  index: number
  slideCount: number
  template: TemplateId
  props: TemplateProps
  deckTitle: string
}): TemplateProps => {
  if (
    input.slideCount > 0 &&
    input.index === AGENDA_SLIDE_INDEX &&
    input.template === TEMPLATE_IDS.Bullets
  ) {
    if ('items' in input.props) {
      return {
        label: AGENDA_FALLBACK_PROPS.label,
        heading: AGENDA_FALLBACK_PROPS.heading,
        items: input.props.items,
      }
    }
    return AGENDA_FALLBACK_PROPS
  }

  if (input.template !== TEMPLATE_IDS.Title) return input.props
  if (!('heading' in input.props)) {
    return {
      heading: input.deckTitle,
      subheading: '',
    }
  }
  if ('subheading' in input.props) {
    return {
      heading: input.deckTitle,
      subheading: input.props.subheading,
    }
  }
  return {
    heading: input.deckTitle,
    subheading: '',
  }
}

/**
 * リトライ付きで 1〜3 枚生成する
 * フォールバックは常に1枚
 */
const generateWithRetry = async (
  input: GenerateSlideInput,
  attempt: number,
  lastMessage: string | null,
  startedAt: number,
): Promise<ReadySlide[]> => {
  if (attempt > MAX_RETRIES) {
    const slide = buildFallbackSlide(input.index, input.deckTitle, {
      slideCount: input.slideCount,
      transcript: input.transcript,
      isClosing: input.isClosing,
    })
    logError('slide.fallback', {
      index: input.index,
      template: slide.template,
      attempts: attempt,
      durationMs: elapsedMs(startedAt),
      reason: lastMessage ?? 'Unknown error',
    })
    return [slide]
  }

  const result = await tryGenerateOnce(input)
  if (result.ok) {
    result.slides.forEach((slide, offset) => {
      logInfo('slide.ready', {
        index: slide.index,
        template: slide.template,
        source: 'ai',
        attempt,
        offset,
        emittedCount: result.slides.length,
        durationMs: elapsedMs(startedAt),
      })
    })
    return result.slides
  }

  logInfo('slide.retry', {
    index: input.index,
    attempt,
    durationMs: elapsedMs(startedAt),
    reason: result.message,
  })
  return generateWithRetry(input, attempt + 1, result.message, startedAt)
}

/**
 * 発話1回で 1〜3 枚のスライドを生成する
 */
export const generateSlides = async (
  input: GenerateSlideInput,
): Promise<ReadySlide[]> => {
  const startedAt = startTimer()
  if (isMockGeneration()) {
    const slide = await generateMockSlide(input)
    logInfo('slide.ready', {
      index: input.index,
      template: slide.template,
      source: 'mock',
      attempt: 0,
      offset: 0,
      emittedCount: 1,
      durationMs: elapsedMs(startedAt),
    })
    return [slide]
  }
  return generateWithRetry(input, 0, null, startedAt)
}

/**
 * 1枚だけ返す互換 API（従来の SSE 経路や warmup が期待する形）
 */
export const generateSlide = async (
  input: GenerateSlideInput,
): Promise<ReadySlide> => {
  const slides = await generateSlides(input)
  return slides[0]
}

/**
 * ウォームアップ用の軽い呼び出し
 */
export const warmupModel = async (): Promise<void> => {
  const startedAt = startTimer()
  if (isMockGeneration()) {
    await sleep(SHORT_DELAY_MS)
    logInfo('warmup.done', { source: 'mock', durationMs: elapsedMs(startedAt) })
    return
  }

  const ping = tool({
    description: 'ウォームアップ応答',
    inputSchema: z.object({ ok: z.boolean() }),
  })

  try {
    await generateText({
      model: createModel(),
      prompt: 'Call ping with ok=true',
      tools: { ping },
      toolChoice: { type: 'tool', toolName: 'ping' },
      maxOutputTokens: WARMUP_MAX_OUTPUT_TOKENS,
    })
    logInfo('warmup.done', { source: 'ai', durationMs: elapsedMs(startedAt) })
  } catch (error) {
    logError('warmup.failed', {
      durationMs: elapsedMs(startedAt),
      reason: toErrorMessage(error),
    })
    throw error
  }
}

/**
 * ストリーミング生成が発火するイベント
 * サーバは AsyncGenerator の要素を SSE に転送する
 */
export type SlideStreamEvent =
  | {
      type: 'template'
      template: TemplateId
    }
  | {
      type: 'props'
      props: Record<string, unknown>
      nextTeaser?: string
    }
  | {
      type: 'ready'
      slide: ReadySlide
    }
  | {
      type: 'cancelled'
    }
  | {
      type: 'error'
      message: string
    }

const emitSlideStreamToolSchema = z.object({
  /** テンプレート ID */
  template: templateIdSchema,
  /** テンプレート固有 props（構造検証は tool 実行後に slideGenerationSchema で行う） */
  props: z.record(z.string(), z.any()),
  /** 次スライドの短い予告 */
  nextTeaser: z.string(),
})

type EmitSlideStreamInput = z.infer<typeof emitSlideStreamToolSchema>

/**
 * 単数枚専用の emitSlide tool（stream モード用）
 * Bedrock は root inputSchema が type=object でないと拒否するため、フラット object 形式にする
 * template ごとの props 構造は tool-call 到達後に slideGenerationSchema で再検証する
 */
const buildEmitSlideTool = () => {
  return tool({
    description:
      '発話メモから今スライド1枚を確定する。template / props / nextTeaser を返す。props は template ごとの必須フィールドを埋めること。',
    inputSchema: emitSlideStreamToolSchema,
  })
}

/**
 * partial JSON から抜き出した「これまでの props スナップショット」の変化を検知するためのシグネチャ
 */
const propsSignature = (props: Record<string, unknown>): string => {
  return JSON.stringify(props)
}

/**
 * partial parse 結果から template / props / nextTeaser を安全に取り出す
 */
const extractPartial = (
  raw: unknown,
): {
  template?: TemplateId
  props?: Record<string, unknown>
  nextTeaser?: string
} => {
  if (!raw || typeof raw !== 'object') return {}
  const record = raw as Record<string, unknown>
  const templateRaw = record.template
  const propsRaw = record.props
  const teaserRaw = record.nextTeaser
  const template =
    typeof templateRaw === 'string' && isKnownTemplateId(templateRaw)
      ? (templateRaw as TemplateId)
      : undefined
  const props =
    typeof propsRaw === 'object' && propsRaw !== null
      ? (propsRaw as Record<string, unknown>)
      : undefined
  const nextTeaser = typeof teaserRaw === 'string' ? teaserRaw : undefined
  return { template, props, nextTeaser }
}

const KNOWN_TEMPLATE_IDS = new Set<string>(Object.values(TEMPLATE_IDS))

const isKnownTemplateId = (value: string): boolean => {
  return KNOWN_TEMPLATE_IDS.has(value)
}

/**
 * 完成 raw を tryGenerateOnce と同じルールで ReadySlide に整形する
 * emitSlideStreamToolSchema はフラットなので、ここで slideGenerationSchema による構造検証を通す
 */
const finalizeStreamedSlide = (input: {
  base: GenerateSlideInput
  raw: EmitSlideStreamInput
}): ReadySlide => {
  const object = slideGenerationSchema.parse(repairRawSlide(input.raw))
  const idx = input.base.index
  const finalizeThis = Boolean(input.base.isClosing)
  const isLastByIndex =
    input.base.slideCount > 0 && idx === input.base.slideCount - 1
  const isLast = finalizeThis || isLastByIndex

  const forced = resolveForcedTemplate({
    index: idx,
    slideCount: input.base.slideCount,
    isClosing: finalizeThis,
  })
  const template = forced ?? object.template
  const rawProps: TemplateProps =
    forced && forced !== object.template
      ? propsFromForcedTemplate(forced, object.props, input.base.deckTitle)
      : object.props
  const props = alignPropsToTemplate({
    index: idx,
    slideCount: input.base.slideCount,
    template,
    props: rawProps,
    deckTitle: input.base.deckTitle,
  })
  const nextTeaser = isLast ? '' : object.nextTeaser
  return toReadySlide({ index: idx, template, props, nextTeaser })
}

type StreamSlideOptions = {
  /** 上流でキャンセルされたら stream 打ち切り */
  abortSignal?: AbortSignal
}

/**
 * モック用の fake stream
 * Bedrock を使わずに使えるように、buildFallbackSlide の完成 slide を段階的に配信する
 */
const mockStreamSlide = async function* (
  input: GenerateSlideInput,
  options: StreamSlideOptions,
): AsyncGenerator<SlideStreamEvent> {
  const slide = buildFallbackSlide(input.index, input.deckTitle, {
    slideCount: input.slideCount,
    transcript: input.transcript,
    isClosing: input.isClosing,
  })
  yield { type: 'template', template: slide.template }

  const keys = Object.keys(slide.props) as Array<keyof typeof slide.props>
  const growing: Record<string, unknown> = {}
  for (const key of keys) {
    if (options.abortSignal?.aborted) {
      yield { type: 'cancelled' }
      return
    }
    await sleep(SHORT_DELAY_MS)
    growing[key as string] = slide.props[key]
    yield {
      type: 'props',
      props: { ...growing },
      nextTeaser: slide.nextTeaser,
    }
  }
  if (options.abortSignal?.aborted) {
    yield { type: 'cancelled' }
    return
  }
  await sleep(SHORT_DELAY_MS)
  yield { type: 'ready', slide }
}

/**
 * Bedrock ストリーミングで1枚のスライドを生成する
 * fine-grained tool streaming を有効化し、tool-input-delta を都度部分パースして yield する
 */
export const streamSlide = async function* (
  input: GenerateSlideInput,
  options: StreamSlideOptions = {},
): AsyncGenerator<SlideStreamEvent> {
  const startedAt = startTimer()

  if (isMockGeneration()) {
    yield* mockStreamSlide(input, options)
    logInfo('slide.stream.done', {
      index: input.index,
      source: 'mock',
      durationMs: elapsedMs(startedAt),
    })
    return
  }

  const emitSlide = buildEmitSlideTool()
  const hasTranscript = Boolean(input.transcript?.trim())

  let accumulated = ''
  let lastEmittedTemplate: TemplateId | null = null
  let lastEmittedPropsSig = ''
  let lastEmittedTeaser: string | undefined
  let capturedInput: EmitSlideStreamInput | null = null
  let capturedError: string | null = null

  try {
    const result = streamText({
      model: createModel(),
      system: buildSystemPrompt(),
      prompt: buildSlideUserPrompt(input),
      tools: { emitSlide },
      toolChoice: { type: 'tool', toolName: 'emitSlide' },
      maxOutputTokens: SLIDE_MAX_OUTPUT_TOKENS,
      temperature: hasTranscript ? 0.2 : 0.6,
      abortSignal: options.abortSignal,
      providerOptions: {
        bedrock: {
          anthropicBeta: ['fine-grained-tool-streaming-2025-05-14'],
        },
      },
    })

    for await (const part of result.stream) {
      if (options.abortSignal?.aborted) break

      if (part.type === 'tool-input-delta') {
        accumulated += part.delta
        const parsed = parsePartialJson(accumulated)
        const { template, props, nextTeaser } = extractPartial(parsed)

        if (template && template !== lastEmittedTemplate) {
          lastEmittedTemplate = template
          yield { type: 'template', template }
        }

        if (props) {
          const sig = propsSignature(props)
          if (sig !== lastEmittedPropsSig || nextTeaser !== lastEmittedTeaser) {
            lastEmittedPropsSig = sig
            lastEmittedTeaser = nextTeaser
            yield { type: 'props', props, nextTeaser }
          }
        }
        continue
      }

      if (part.type === 'tool-call' && part.toolName === 'emitSlide') {
        const parsed = emitSlideStreamToolSchema.safeParse(part.input)
        if (parsed.success) capturedInput = parsed.data
        else capturedError = `invalid tool input: ${parsed.error.message}`
        continue
      }

      if (part.type === 'error') {
        capturedError =
          part.error instanceof Error ? part.error.message : String(part.error)
      }
    }
  } catch (error) {
    if (options.abortSignal?.aborted) {
      yield { type: 'cancelled' }
      logInfo('slide.stream.cancelled', {
        index: input.index,
        durationMs: elapsedMs(startedAt),
      })
      return
    }
    yield {
      type: 'error',
      message: toErrorMessage(error),
    }
    logError('slide.stream.failed', {
      index: input.index,
      durationMs: elapsedMs(startedAt),
      reason: toErrorMessage(error),
    })
    return
  }

  if (options.abortSignal?.aborted) {
    yield { type: 'cancelled' }
    logInfo('slide.stream.cancelled', {
      index: input.index,
      durationMs: elapsedMs(startedAt),
    })
    return
  }

  if (!capturedInput) {
    yield {
      type: 'error',
      message: capturedError ?? 'emitSlide tool was not called',
    }
    logError('slide.stream.failed', {
      index: input.index,
      durationMs: elapsedMs(startedAt),
      reason: capturedError ?? 'no tool call',
    })
    return
  }

  try {
    const slide = finalizeStreamedSlide({ base: input, raw: capturedInput })
    yield { type: 'ready', slide }
    logInfo('slide.stream.done', {
      index: input.index,
      template: slide.template,
      source: 'ai',
      durationMs: elapsedMs(startedAt),
    })
  } catch (error) {
    yield { type: 'error', message: toErrorMessage(error) }
    logError('slide.stream.failed', {
      index: input.index,
      durationMs: elapsedMs(startedAt),
      reason: toErrorMessage(error),
    })
  }
}
