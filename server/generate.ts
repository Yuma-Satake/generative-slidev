import { createAmazonBedrock } from '@ai-sdk/amazon-bedrock'
import { fromNodeProviderChain } from '@aws-sdk/credential-providers'
import type { LanguageModel } from 'ai'
import { generateText, tool } from 'ai'
import { z } from 'zod'
import {
  type ReadySlide,
  slideGenerationSchema,
  TEMPLATE_IDS,
  type TemplateId,
  type TemplateProps,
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
import {
  buildSlideUserPrompt,
  buildSystemPrompt,
  resolveForcedTemplate,
} from '../templates/prompts'
import { elapsedMs, logError, logInfo, startTimer } from './log'

const MAX_RETRIES = 1 as const

type GenerateSlideInput = {
  deckTitle: string
  index: number
  slideCount: number
  previousSlides: ReadySlide[]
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
  })
}

/**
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
  | { ok: true; slide: ReadySlide }
  | { ok: false; message: string }

const emitSlidePayloadSchema = z.object({
  /** 生成する1枚 */
  slide: slideGenerationSchema,
})

/**
 * tool 入力から slide オブジェクトを取り出す
 * Bedrock 側が slide を JSON 文字列で返すことがある
 */
const parseEmitSlideInput = (
  input: unknown,
): z.infer<typeof slideGenerationSchema> => {
  if (typeof input !== 'object' || input === null) {
    throw new Error('emitSlide input must be an object')
  }

  const record = input as Record<string, unknown>
  if ('slide' in record) {
    const slideValue = record.slide
    if (typeof slideValue === 'string') {
      return slideGenerationSchema.parse(JSON.parse(slideValue))
    }
    return slideGenerationSchema.parse(slideValue)
  }

  return slideGenerationSchema.parse(record)
}

/**
 * Bedrock 向けに tool 呼び出しで1枚分の構造化出力を取る
 * JP Bedrock は generateObject の output_config.format を拒否するため tool 経路を使う
 * tool の inputSchema トップレベルは object である必要がある
 */
const generateSlideObject = async (
  input: GenerateSlideInput,
): Promise<z.infer<typeof slideGenerationSchema>> => {
  const emitSlide = tool({
    description:
      '次の1枚のスライドを確定する。slide には template / props / nextTeaser のオブジェクトを入れる',
    inputSchema: emitSlidePayloadSchema,
  })

  const result = await generateText({
    model: createModel(),
    system: buildSystemPrompt(),
    prompt: buildSlideUserPrompt(input),
    tools: { emitSlide },
    toolChoice: { type: 'tool', toolName: 'emitSlide' },
    maxOutputTokens: SLIDE_MAX_OUTPUT_TOKENS,
  })

  const call = result.toolCalls.find((entry) => entry.toolName === 'emitSlide')
  if (!call) throw new Error('emitSlide tool was not called')
  return parseEmitSlideInput(call.input)
}

/**
 * 1回分のモデル呼び出しを試す
 */
const tryGenerateOnce = async (
  input: GenerateSlideInput,
): Promise<AttemptResult> => {
  const isLast = input.index === input.slideCount - 1

  try {
    const object = await generateSlideObject(input)

    const forced = resolveForcedTemplate(input.index, input.slideCount)
    const template = forced ?? object.template
    const rawProps: TemplateProps =
      forced && forced !== object.template
        ? propsFromForcedTemplate(forced, object.props, input.deckTitle)
        : object.props
    const props = alignPropsToTemplate({
      index: input.index,
      template,
      props: rawProps,
      deckTitle: input.deckTitle,
    })
    const nextTeaser = isLast ? '' : object.nextTeaser

    return {
      ok: true,
      slide: toReadySlide({
        index: input.index,
        template,
        props,
        nextTeaser,
      }),
    }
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
  template: TemplateId
  props: TemplateProps
  deckTitle: string
}): TemplateProps => {
  if (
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
 * リトライ付きで1枚生成する
 */
const generateWithRetry = async (
  input: GenerateSlideInput,
  attempt: number,
  lastMessage: string | null,
  startedAt: number,
): Promise<ReadySlide> => {
  if (attempt > MAX_RETRIES) {
    const slide = buildFallbackSlide(input.index, input.deckTitle, {
      slideCount: input.slideCount,
    })
    logError('slide.fallback', {
      index: input.index,
      template: slide.template,
      attempts: attempt,
      durationMs: elapsedMs(startedAt),
      reason: lastMessage ?? 'Unknown error',
    })
    return slide
  }

  const result = await tryGenerateOnce(input)
  if (result.ok) {
    logInfo('slide.ready', {
      index: input.index,
      template: result.slide.template,
      source: 'ai',
      attempt,
      durationMs: elapsedMs(startedAt),
    })
    return result.slide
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
 * 1枚のスライドを生成する
 */
export const generateSlide = async (
  input: GenerateSlideInput,
): Promise<ReadySlide> => {
  const startedAt = startTimer()
  if (isMockGeneration()) {
    const slide = await generateMockSlide(input)
    logInfo('slide.ready', {
      index: input.index,
      template: slide.template,
      source: 'mock',
      attempt: 0,
      durationMs: elapsedMs(startedAt),
    })
    return slide
  }
  return generateWithRetry(input, 0, null, startedAt)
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
