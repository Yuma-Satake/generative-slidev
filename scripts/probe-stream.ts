import 'dotenv/config'

import { createAmazonBedrock } from '@ai-sdk/amazon-bedrock'
import { fromNodeProviderChain } from '@aws-sdk/credential-providers'
import { streamText, tool } from 'ai'
import { z } from 'zod'
import { DEFAULT_MODEL_ID } from '../templates/constants'

const REGION = process.env.AWS_REGION ?? 'ap-northeast-1'
const MODEL_ID = process.env.BEDROCK_MODEL_ID ?? DEFAULT_MODEL_ID

const emitSlide = tool({
  description: '発話メモから1枚分のスライドを確定する',
  inputSchema: z.object({
    template: z.enum([
      'title',
      'section',
      'bullets',
      'twoCols',
      'quote',
      'closing',
    ]),
    props: z.object({
      heading: z.string(),
      items: z.array(z.string()).optional(),
      subheading: z.string().optional(),
      label: z.string().optional(),
    }),
    nextTeaser: z.string(),
  }),
})

const createModel = () => {
  const resolveCredentials = fromNodeProviderChain()
  const bedrock = createAmazonBedrock({
    region: REGION,
    credentialProvider: async () => {
      const c = await resolveCredentials()
      return {
        accessKeyId: c.accessKeyId,
        secretAccessKey: c.secretAccessKey,
        sessionToken: c.sessionToken,
      }
    },
  })
  return bedrock(MODEL_ID)
}

const main = async (): Promise<void> => {
  console.log(`[probe] region=${REGION} model=${MODEL_ID}`)

  const start = Date.now()
  const result = streamText({
    model: createModel(),
    system: 'あなたはスライド構成エージェント。emitSlide tool を必ず1回呼ぶ。',
    prompt:
      'デッキタイトル「AIとの新しい共作の形」の Title スライドを1枚作れ。' +
      'template=title, props.heading にタイトル、props.subheading に一言問い、nextTeaser に次予告。',
    tools: { emitSlide },
    toolChoice: { type: 'tool', toolName: 'emitSlide' },
    maxOutputTokens: 800,
    temperature: 0.4,
    providerOptions: {
      bedrock: {
        anthropicBeta: ['fine-grained-tool-streaming-2025-05-14'],
      },
    },
  })

  let deltaCount = 0
  let accumulated = ''
  let firstDeltaAt: number | null = null

  for await (const part of result.stream) {
    const t = Date.now() - start
    if (part.type === 'tool-input-start') {
      console.log(
        `[+${t}ms] tool-input-start id=${part.id} name=${part.toolName}`,
      )
      continue
    }
    if (part.type === 'tool-input-delta') {
      deltaCount++
      accumulated += part.delta
      if (firstDeltaAt === null) firstDeltaAt = t
      if (deltaCount <= 8 || deltaCount % 5 === 0) {
        console.log(
          `[+${t}ms] tool-input-delta #${deltaCount} bytes=${part.delta.length} snippet=${JSON.stringify(part.delta)}`,
        )
      }
      continue
    }
    if (part.type === 'tool-input-end') {
      console.log(`[+${t}ms] tool-input-end id=${part.id}`)
      continue
    }
    if (part.type === 'tool-call') {
      console.log(
        `[+${t}ms] tool-call name=${part.toolName} input=${JSON.stringify(part.input)}`,
      )
      continue
    }
    if (part.type === 'finish') {
      console.log(`[+${t}ms] finish reason=${part.finishReason}`)
      continue
    }
    if (part.type === 'error') {
      console.log(`[+${t}ms] error`, part.error)
      continue
    }
    if (
      part.type === 'text-delta' ||
      part.type === 'text-start' ||
      part.type === 'text-end'
    ) {
      continue
    }
    console.log(`[+${t}ms] ${part.type}`)
  }

  console.log('---')
  console.log(`total deltas: ${deltaCount}`)
  console.log(`first delta at: ${firstDeltaAt}ms`)
  console.log(`total elapsed: ${Date.now() - start}ms`)
  console.log(`accumulated raw:\n${accumulated}`)
}

main().catch((error) => {
  console.error('[probe] failed:', error)
  process.exitCode = 1
})
