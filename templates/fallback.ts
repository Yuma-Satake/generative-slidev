import {
  type BulletsProps,
  type ClosingProps,
  type ReadySlide,
  TEMPLATE_IDS,
  toReadySlide,
} from './catalog'
import { AGENDA_SLIDE_INDEX } from './constants'

type FallbackPreset = Omit<ReadySlide, 'index'>

const TITLE_FALLBACK_INDEX = 0 as const
const DEFAULT_FALLBACK_INDEX = 3 as const

/**
 * Closing 用の共通 props（最終枚専用。途中枚のインデックスには紐づけない）
 */
export const CLOSING_FALLBACK_PROPS: ClosingProps = {
  heading: 'まとめ',
  takeaways: ['制約が安定を作る', '迷いが減ると速い', '見た目の一貫性を保てる'],
  cta: 'Thank you',
}

/**
 * アジェンダ用の共通 props
 */
export const AGENDA_FALLBACK_PROPS: BulletsProps = {
  label: 'アジェンダ',
  heading: 'きょう話すこと',
  items: ['きっかけ', 'ひとつの考え方', 'デモ'],
}

const FALLBACK_BY_INDEX: Record<number, FallbackPreset> = {
  [TITLE_FALLBACK_INDEX]: {
    template: TEMPLATE_IDS.Title,
    props: {
      heading: '今日のテーマ',
      subheading: '今日のテーマをひらく',
    },
    nextTeaser: 'きょう話すこと',
  },
  [AGENDA_SLIDE_INDEX]: {
    template: TEMPLATE_IDS.Bullets,
    props: AGENDA_FALLBACK_PROPS,
    nextTeaser: '本編へ',
  },
  2: {
    template: TEMPLATE_IDS.Section,
    props: {
      label: '01',
      heading: '自由生成の落とし穴',
    },
    nextTeaser: '崩れやすいポイント',
  },
  [DEFAULT_FALLBACK_INDEX]: {
    template: TEMPLATE_IDS.Bullets,
    props: {
      label: '要点',
      heading: '崩れやすいポイント',
      items: [
        'レイアウトが毎回変わる',
        '箇条書きの量が安定しない',
        '余白と階層が崩れる',
      ],
    },
    nextTeaser: '制約で勝つ',
  },
  4: {
    template: TEMPLATE_IDS.TwoCols,
    props: {
      label: '対比',
      heading: '二つのアプローチ',
      leftTitle: '毎回描き直す',
      leftBody: '速いが、見た目がぶれやすい',
      rightTitle: '約束を決める',
      rightBody: '決めた約束の中で中身を揃える',
    },
    nextTeaser: 'ひとこと',
  },
  5: {
    template: TEMPLATE_IDS.Quote,
    props: {
      quote: '制約があるほど、見た目は安定する',
      attribution: '',
    },
    nextTeaser: 'まとめ',
  },
}

type BuildFallbackOptions = {
  slideCount: number
  transcript?: string
  isClosing?: boolean
}

/**
 * 発話メモから短い見出しを削り出す（プロンプト失敗時の下地）
 */
const summarizeTranscript = (transcript: string): string => {
  const trimmed = transcript.trim().replace(/\s+/g, ' ')
  if (trimmed.length <= 24) return trimmed
  return `${trimmed.slice(0, 24)}…`
}

/**
 * 指定インデックス向けのフォールバックスライドを返す
 */
export const buildFallbackSlide = (
  index: number,
  deckTitle: string,
  options: BuildFallbackOptions,
): ReadySlide => {
  const hasFixedLength = options.slideCount > 0
  const isLast =
    Boolean(options.isClosing) ||
    (hasFixedLength && index === options.slideCount - 1)
  if (isLast) {
    return toReadySlide({
      index,
      template: TEMPLATE_IDS.Closing,
      props: CLOSING_FALLBACK_PROPS,
      nextTeaser: '',
    })
  }

  if (hasFixedLength && index === AGENDA_SLIDE_INDEX) {
    return toReadySlide({
      index,
      template: TEMPLATE_IDS.Bullets,
      props: AGENDA_FALLBACK_PROPS,
      nextTeaser: '本編へ',
    })
  }

  const transcriptSummary = options.transcript
    ? summarizeTranscript(options.transcript)
    : ''

  if (index > 0 && transcriptSummary) {
    return toReadySlide({
      index,
      template: TEMPLATE_IDS.Section,
      props: {
        label: `#${index + 1}`,
        heading: transcriptSummary,
      },
      nextTeaser: '',
    })
  }

  const preset = ((): FallbackPreset => {
    const found = FALLBACK_BY_INDEX[index]
    if (found) return found
    return FALLBACK_BY_INDEX[DEFAULT_FALLBACK_INDEX]
  })()

  if (
    index === TITLE_FALLBACK_INDEX &&
    preset.template === TEMPLATE_IDS.Title
  ) {
    return toReadySlide({
      index,
      template: preset.template,
      props: {
        heading: deckTitle,
        subheading: '今日のテーマをひらく',
      },
      nextTeaser: preset.nextTeaser,
    })
  }

  return toReadySlide({
    index,
    template: preset.template,
    props: preset.props,
    nextTeaser: preset.nextTeaser,
  })
}
