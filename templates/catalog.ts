import { z } from 'zod'

/**
 * 許可されたスライドテンプレート ID
 */
export const TEMPLATE_IDS = {
  Title: 'title',
  Section: 'section',
  Bullets: 'bullets',
  TwoCols: 'twoCols',
  Quote: 'quote',
  Closing: 'closing',
} as const

export type TemplateId = (typeof TEMPLATE_IDS)[keyof typeof TEMPLATE_IDS]

export const templateIdSchema = z.enum([
  TEMPLATE_IDS.Title,
  TEMPLATE_IDS.Section,
  TEMPLATE_IDS.Bullets,
  TEMPLATE_IDS.TwoCols,
  TEMPLATE_IDS.Quote,
  TEMPLATE_IDS.Closing,
])

export const titlePropsSchema = z.object({
  /** メインタイトル */
  heading: z.string().min(1).max(48),
  /** サブタイトル */
  subheading: z.string().max(80).optional().default(''),
})

export const sectionPropsSchema = z.object({
  /** 章番号など短いラベル */
  label: z.string().max(24).optional().default(''),
  /** 章タイトル */
  heading: z.string().min(1).max(40),
})

export const bulletsPropsSchema = z.object({
  /** 左上セクションラベル */
  label: z.string().max(24).optional().default(''),
  /** 見出し */
  heading: z.string().min(1).max(40),
  /** 箇条書き（3〜5） */
  items: z.array(z.string().min(1).max(60)).min(3).max(5),
})

export const twoColsPropsSchema = z.object({
  /** 左上セクションラベル */
  label: z.string().max(24).optional().default(''),
  /** 見出し */
  heading: z.string().min(1).max(40),
  /** 左カラム見出し */
  leftTitle: z.string().min(1).max(24),
  /** 左カラム本文 */
  leftBody: z.string().min(1).max(120),
  /** 右カラム見出し */
  rightTitle: z.string().min(1).max(24),
  /** 右カラム本文 */
  rightBody: z.string().min(1).max(120),
})

export const quotePropsSchema = z.object({
  /** 強調文 */
  quote: z.string().min(1).max(100),
  /** 補足 */
  attribution: z.string().max(40).optional().default(''),
})

export const closingPropsSchema = z.object({
  /** 締め見出し */
  heading: z.string().min(1).max(40),
  /** まとめポイント */
  takeaways: z.array(z.string().min(1).max(60)).min(2).max(4),
  /** CTA */
  cta: z.string().max(40).optional().default(''),
})

export type TitleProps = z.infer<typeof titlePropsSchema>
export type SectionProps = z.infer<typeof sectionPropsSchema>
export type BulletsProps = z.infer<typeof bulletsPropsSchema>
export type TwoColsProps = z.infer<typeof twoColsPropsSchema>
export type QuoteProps = z.infer<typeof quotePropsSchema>
export type ClosingProps = z.infer<typeof closingPropsSchema>

export type TemplateProps =
  | TitleProps
  | SectionProps
  | BulletsProps
  | TwoColsProps
  | QuoteProps
  | ClosingProps

const nextTeaserSchema = z.string().max(40)

/**
 * 1枚生成時のモデル出力スキーマ（template と props が相関）
 */
export const slideGenerationSchema = z.discriminatedUnion('template', [
  z.object({
    template: z.literal(TEMPLATE_IDS.Title),
    props: titlePropsSchema,
    nextTeaser: nextTeaserSchema,
  }),
  z.object({
    template: z.literal(TEMPLATE_IDS.Section),
    props: sectionPropsSchema,
    nextTeaser: nextTeaserSchema,
  }),
  z.object({
    template: z.literal(TEMPLATE_IDS.Bullets),
    props: bulletsPropsSchema,
    nextTeaser: nextTeaserSchema,
  }),
  z.object({
    template: z.literal(TEMPLATE_IDS.TwoCols),
    props: twoColsPropsSchema,
    nextTeaser: nextTeaserSchema,
  }),
  z.object({
    template: z.literal(TEMPLATE_IDS.Quote),
    props: quotePropsSchema,
    nextTeaser: nextTeaserSchema,
  }),
  z.object({
    template: z.literal(TEMPLATE_IDS.Closing),
    props: closingPropsSchema,
    nextTeaser: nextTeaserSchema,
  }),
])

export type SlideGeneration = z.infer<typeof slideGenerationSchema>

/**
 * UI / キャッシュ用の完成スライド
 */
export const readySlideSchema = z.discriminatedUnion('template', [
  z.object({
    index: z.number().int().nonnegative(),
    template: z.literal(TEMPLATE_IDS.Title),
    props: titlePropsSchema,
    nextTeaser: nextTeaserSchema,
  }),
  z.object({
    index: z.number().int().nonnegative(),
    template: z.literal(TEMPLATE_IDS.Section),
    props: sectionPropsSchema,
    nextTeaser: nextTeaserSchema,
  }),
  z.object({
    index: z.number().int().nonnegative(),
    template: z.literal(TEMPLATE_IDS.Bullets),
    props: bulletsPropsSchema,
    nextTeaser: nextTeaserSchema,
  }),
  z.object({
    index: z.number().int().nonnegative(),
    template: z.literal(TEMPLATE_IDS.TwoCols),
    props: twoColsPropsSchema,
    nextTeaser: nextTeaserSchema,
  }),
  z.object({
    index: z.number().int().nonnegative(),
    template: z.literal(TEMPLATE_IDS.Quote),
    props: quotePropsSchema,
    nextTeaser: nextTeaserSchema,
  }),
  z.object({
    index: z.number().int().nonnegative(),
    template: z.literal(TEMPLATE_IDS.Closing),
    props: closingPropsSchema,
    nextTeaser: nextTeaserSchema,
  }),
])

export type ReadySlide = z.infer<typeof readySlideSchema>

/**
 * テンプレートの用途説明（モデルへの材料）
 */
export const TEMPLATE_CATALOG = [
  {
    id: TEMPLATE_IDS.Title,
    description:
      '冒頭のみ。heading=デッキタイトル、subheading=今日の問い（短文）',
  },
  {
    id: TEMPLATE_IDS.Section,
    description:
      '章の入口。短い label + heading で論点を立てる。本文は書かない',
  },
  {
    id: TEMPLATE_IDS.Bullets,
    description:
      '要点の列挙。短い label + heading + items 3〜5。各 item は一行で読み切る',
  },
  {
    id: TEMPLATE_IDS.TwoCols,
    description:
      '対比。短い label + heading + left/right の title+body。差が伝わる短い対句にする',
  },
  {
    id: TEMPLATE_IDS.Quote,
    description: '一言で刺す。短い quote。attribution は任意（空可）',
  },
  {
    id: TEMPLATE_IDS.Closing,
    description:
      '最終枚のみ。heading + takeaways 2〜4 + 任意 CTA。手法の種明かしは書かない',
  },
] as const

/**
 * カタログ説明を system prompt 用テキストにする
 */
export const buildCatalogPrompt = (): string => {
  return TEMPLATE_CATALOG.map(
    (entry) => `- ${entry.id}: ${entry.description}`,
  ).join('\n')
}

/**
 * テンプレート ID に対応する props スキーマを返す
 */
export const propsSchemaForTemplate = (
  template: TemplateId,
):
  | typeof titlePropsSchema
  | typeof sectionPropsSchema
  | typeof bulletsPropsSchema
  | typeof twoColsPropsSchema
  | typeof quotePropsSchema
  | typeof closingPropsSchema => {
  if (template === TEMPLATE_IDS.Title) return titlePropsSchema
  if (template === TEMPLATE_IDS.Section) return sectionPropsSchema
  if (template === TEMPLATE_IDS.Bullets) return bulletsPropsSchema
  if (template === TEMPLATE_IDS.TwoCols) return twoColsPropsSchema
  if (template === TEMPLATE_IDS.Quote) return quotePropsSchema
  return closingPropsSchema
}

/**
 * template / props / nextTeaser から ReadySlide を検証付きで作る
 */
export const toReadySlide = (input: {
  index: number
  template: TemplateId
  props: TemplateProps
  nextTeaser: string
}): ReadySlide => {
  return readySlideSchema.parse({
    index: input.index,
    template: input.template,
    props: propsSchemaForTemplate(input.template).parse(input.props),
    nextTeaser: input.nextTeaser,
  })
}

/**
 * スライド見出し相当の短い文言を取り出す
 */
export const summarizeSlideHeading = (slide: ReadySlide): string => {
  if (slide.template === TEMPLATE_IDS.Quote) return slide.props.quote
  return slide.props.heading
}
