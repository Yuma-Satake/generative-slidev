import {
  buildCatalogPrompt,
  type ReadySlide,
  summarizeSlideHeading,
  TEMPLATE_IDS,
  type TemplateId,
} from './catalog'
import { AGENDA_SLIDE_INDEX } from './constants'

type SlidePromptInput = {
  deckTitle: string
  index: number
  slideCount: number
  previousSlides: ReadySlide[]
}

type ArcStep = {
  preferredTemplate: TemplateId
  role: string
  guidance: string
}

const MIDDLE_ARC: readonly ArcStep[] = [
  {
    preferredTemplate: TEMPLATE_IDS.Section,
    role: '論点を立てる',
    guidance:
      '章立てで問題や問いを短く置く。label は短く、heading は一目で分かる言葉にする',
  },
  {
    preferredTemplate: TEMPLATE_IDS.Bullets,
    role: '具体化する',
    guidance:
      '短い label（例: 要点）を置き、観測できる論点を 3〜5 個。各 item は一行で読み切れる長さにする',
  },
  {
    preferredTemplate: TEMPLATE_IDS.TwoCols,
    role: '対比する',
    guidance:
      '短い label（例: 対比）を置き、左右で対照的な見方を並べる。勝ち負けの断定より、差が伝わる表現にする',
  },
  {
    preferredTemplate: TEMPLATE_IDS.Quote,
    role: '刺す',
    guidance: '記憶に残る一言。quote は短く、attribution は空でもよい',
  },
] as const

const SPOILER_TERMS = [
  'リアルタイム生成',
  'テンプレート選択',
  'テンプレ注入',
  '枠への注入',
  'Generative UI',
  'SSE',
  'AI生成',
  '決め打ちテンプレ',
] as const

/**
 * 先頭・アジェンダ・最終枚の強制テンプレートを返す
 */
export const resolveForcedTemplate = (
  index: number,
  slideCount: number,
): TemplateId | null => {
  if (index === 0) return TEMPLATE_IDS.Title
  if (index === AGENDA_SLIDE_INDEX) return TEMPLATE_IDS.Bullets
  if (index === slideCount - 1) return TEMPLATE_IDS.Closing
  return null
}

/**
 * アーク配列のスロットからステップを返す
 */
const arcStepAt = (slot: number): ArcStep => {
  if (slot <= 0) return MIDDLE_ARC[0]
  if (slot === 1) return MIDDLE_ARC[1]
  if (slot === 2) return MIDDLE_ARC[2]
  return MIDDLE_ARC[3]
}

/**
 * 途中枚の物語上の役割を、位置から選ぶ（Title / Agenda / Closing を除く）
 */
export const resolveMiddleArcStep = (
  index: number,
  slideCount: number,
): ArcStep => {
  const middleCount = Math.max(slideCount - 3, 1)
  const middlePos = Math.min(Math.max(index - 2, 0), middleCount - 1)
  const lastArcIndex = MIDDLE_ARC.length - 1
  if (middleCount === 1) return arcStepAt(0)
  const slot = Math.round((middlePos / (middleCount - 1)) * lastArcIndex)
  return arcStepAt(slot)
}

/**
 * これまでのスライド要約を作る
 */
export const summarizePreviousSlides = (
  previousSlides: ReadySlide[],
): string => {
  if (previousSlides.length === 0) return 'なし'
  return previousSlides
    .map((slide) => {
      return `#${slide.index + 1} (${slide.template}) ${summarizeSlideHeading(slide)}`
    })
    .join('\n')
}

/**
 * 生成エージェントの system prompt
 */
export const buildSystemPrompt = (): string => {
  const spoilerList = SPOILER_TERMS.map((term) => `「${term}」`).join(' / ')
  return [
    'あなたは「決め打ちテンプレートの選択」と「props への注入」だけを行う、スライド構成エージェントです。',
    'レイアウト・Markdown・HTML・CSS は書きません。許可された template と短い props、nextTeaser だけを返します。',
    '',
    '## 役割',
    '1. デッキタイトルとこれまでの枚を踏まえ、今の1枚の物語上の役割を決める',
    '2. 役割に合う template をカタログから1つ選ぶ',
    '3. 画面で読める短い日本語 props と、次枚への nextTeaser を埋める',
    '',
    '## プロセス',
    '1. 文脈: デッキタイトル・枚数位置・既存スライドの重複を確認する',
    '2. 役割: 先頭は導入、2枚目はアジェンダ、途中は展開、最終はまとめに寄せる',
    '3. 選択: 役割に合う template を選ぶ（途中枚は同じ template の連続を避ける）',
    '4. 注入: props を短く埋め、nextTeaser で次の関心だけを予告する',
    '',
    '## 品質基準',
    '- 日本語。見出しは短く、箇条書きはスキャンできる一行単位',
    '- 抽象語の連打より、具体の対比・事実・問いを優先する',
    '- 既存スライドと見出し・論点が重ならない',
    `- props / nextTeaser に手法の種明かし（${spoilerList} など）を入れない`,
    '- nextTeaser は 40 文字以内の次枚予告。最終枚は空文字',
    '',
    '## テンプレート一覧',
    buildCatalogPrompt(),
    '',
    '## エッジケース',
    '- タイトルが抽象的でも、演示用に具体の論点へ着地させる',
    '- 途中枚の推奨 template と役割が合わないときは、同じ帯の別 template を選んでよい',
    '- 最終枚の takeaways はデッキ内容の要約に留め、実装手法には触れない',
  ].join('\n')
}

/**
 * 位置と物語役割に応じた指示文を返す
 */
export const buildPositionGuidance = (
  index: number,
  slideCount: number,
  previousSlides: ReadySlide[],
): string => {
  const isFirst = index === 0
  const isAgenda = index === AGENDA_SLIDE_INDEX
  const isLast = index === slideCount - 1

  if (isFirst) {
    return [
      `位置: 最初の枚。template は ${TEMPLATE_IDS.Title}。`,
      'heading はデッキタイトルをそのまま使う。subheading は今日の問いを一言で添える。',
      'nextTeaser は次の展開（アジェンダ）だけを短く予告する。',
    ].join('\n')
  }

  if (isAgenda) {
    return [
      `位置: アジェンダ。template は ${TEMPLATE_IDS.Bullets}。`,
      'label は「アジェンダ」、heading は「きょう話すこと」に固定する。',
      'items はちょうど 3 つ。デッキタイトルに沿った章立てにする。',
      '手法の種明かしはしない。デモがあることだけ匂わせてよい。',
      'nextTeaser は本編の入口だけを短く予告する。',
    ].join('\n')
  }

  if (isLast) {
    return [
      `位置: 最終枚。template は ${TEMPLATE_IDS.Closing}。`,
      'takeaways は 2〜4 個。デッキの学びを要約し、手法の種明かしは書かない。',
      'nextTeaser は空文字。',
    ].join('\n')
  }

  const arc = resolveMiddleArcStep(index, slideCount)
  const previousTemplate = previousSlides.at(-1)?.template
  const avoidLine = previousTemplate
    ? `直前の template（${previousTemplate}）は避ける。`
    : '直前と同じ template は避ける。'

  return [
    `位置: 途中の枚（${index + 1} / ${slideCount}）。`,
    `物語上の役割: ${arc.role}`,
    `推奨 template: ${arc.preferredTemplate}`,
    `指針: ${arc.guidance}`,
    `候補: ${TEMPLATE_IDS.Section} / ${TEMPLATE_IDS.Bullets} / ${TEMPLATE_IDS.TwoCols} / ${TEMPLATE_IDS.Quote}`,
    avoidLine,
  ].join('\n')
}

/**
 * 1枚生成向けの user prompt
 */
export const buildSlideUserPrompt = (input: SlidePromptInput): string => {
  return [
    `デッキタイトル: ${input.deckTitle}`,
    `枚数: ${input.index + 1} / ${input.slideCount}`,
    'これまでのスライド:',
    summarizePreviousSlides(input.previousSlides),
    '',
    buildPositionGuidance(input.index, input.slideCount, input.previousSlides),
    '',
    '出力は schema に従う。props は短く日本語。nextTeaser は次スライドの短い予告（最終枚は空）。',
  ].join('\n')
}
