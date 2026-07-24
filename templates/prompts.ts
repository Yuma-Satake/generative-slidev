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
  /** 話し手が Push-to-Talk で口述した本文（音声駆動フロー用） */
  transcript?: string
  /** 最終枚として Closing テンプレートを強制するか */
  isClosing?: boolean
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

type ForcedTemplateInput = {
  index: number
  slideCount: number
  /** 音声駆動フローで最終枚として確定させたい場合 */
  isClosing?: boolean
}

/**
 * 位置と finalize フラグから強制テンプレートを返す
 * 音声駆動フローでは Title だけ強制し、Closing はキーワード検出で明示的に指定する
 * 一括生成フロー（/api/generate）は従来通り Agenda / Closing も index で強制する
 */
export const resolveForcedTemplate = (
  input: ForcedTemplateInput,
): TemplateId | null => {
  if (input.index === 0) return TEMPLATE_IDS.Title
  if (input.isClosing) return TEMPLATE_IDS.Closing
  if (input.slideCount > 0 && input.index === input.slideCount - 1) {
    return TEMPLATE_IDS.Closing
  }
  if (input.slideCount > 0 && input.index === AGENDA_SLIDE_INDEX) {
    return TEMPLATE_IDS.Bullets
  }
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
 * 直前スライドを別ブロックで際立たせる（重複回避のために目立たせる）
 */
export const buildPreviousHighlight = (
  previousSlides: ReadySlide[],
): string => {
  const last = previousSlides.at(-1)
  if (!last) return ''
  const heading = summarizeSlideHeading(last)
  return [
    '## 直前スライド（この見出しと同一・類似は禁止）',
    `- template: ${last.template}`,
    `- heading: ${heading}`,
    '- 次の枚では 別の角度 / 別の粒度 / 別テンプレート を選ぶ。',
    '',
  ].join('\n')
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
    '## 直前スライドとの重複回避（最重要）',
    '- 直前スライドの heading とそっくりな見出しを使わない（1〜2字違いでもNG）。',
    '- 話し手が同じ話題を続けている場合でも、直前と「別の角度」「別の粒度」「別テンプレート」に切り替える。例: 直前が Bullets の要点列挙 → 具体例（Quote / TwoCols）や次論点（Section）に移す。',
    '- 直前と全く同じ論点しか語られていない（発話に新情報がない）と判断したら、直前の続き・具体化・言い換えに絞って別テンプレートを選ぶ。同じ heading の同じテンプレートを繰り返さない。',
    '- 「これまでのスライド」に既出の論点・キーワードは繰り返しの中心に据えない。',
    '',
    '## 出力枚数（emitSlides.slides の要素数）',
    '- 迷ったら 1 枚。複数枚は「明らかに独立した話題境界」がある時だけ許可する。',
    '- 口述メモが空 → 1枚のみ。デッキタイトルから Title スライドを構成。',
    '- 口述メモが単一テーマの説明・単一の主張・単一の導入・自己紹介 → 1枚。',
    '- 口述メモに「まず〜、次に〜」「それから」「あと」など明示的な話題境界があり、2〜3個の別々の話題が語られている時のみ 2〜3枚。',
    '- 4個以上の並列点は 1 枚の Bullets にまとめる。同じ話題を薄めて複数枚に増やさない。',
    '- 複数枚を返す時、slides は表示順に並べる。各スライドの nextTeaser は「同じレスポンス内の次スライド」を短く予告する。最後の1枚は次発話待ちなので短い問い or 空文字。',
    '',
    '## テンプレートごとの hard 制約（違反したら生成失敗になる）',
    `- ${TEMPLATE_IDS.Bullets}: items は必ず 3〜5 個。2 個以下なら Bullets を選ばず ${TEMPLATE_IDS.Section} か ${TEMPLATE_IDS.Quote} を選ぶ。`,
    `- ${TEMPLATE_IDS.TwoCols}: 左右 title/body すべて必須。対比が弱いなら Bullets か Section を選ぶ。`,
    `- ${TEMPLATE_IDS.Closing}: takeaways は 2〜4 個必須。`,
    `- ${TEMPLATE_IDS.Section}: 本文なし。heading と短い label だけ。単一テーマの宣言・話題転換・「まず〜から話します」のようなメタ発話はここ。`,
    `- ${TEMPLATE_IDS.Quote}: 1 文以内の一言。長い説明は Section か Bullets に回す。`,
    `- ${TEMPLATE_IDS.Title}: 冒頭専用。他の位置では選ばない。`,
    '',
    '## メタ発話の扱い',
    '- 「次のスライドでは〜について話します」「まず〜から始めます」のような予告発話は、その話題を Section の heading にした 1 枚を出す。',
    '- 具体的な中身が語られていないので Bullets や TwoCols は選ばない（items が埋まらない）。',
    '- nextTeaser で「次: 〜」と続きの内容を短く予告する。',
    '',
    '## 最優先ルール',
    '- ユーザーの口述メモ（transcript）が渡されたら、それが唯一の入力ソース。話題・語彙・具体例・数字・固有名詞をそのまま活かす。',
    '- transcript にない話題を追加しない。要約はしても、話し手が言っていない主張・比喩・結論を発明しない。',
    '- 抽象化して汎用化しない。口述の言い回しを尊重した見出し・箇条書きにする。',
    '- transcript が空／ほぼ空のときのみ、デッキタイトルから最小限に発想してよい。',
    '',
    '## 役割',
    '1. transcript（あれば）を最優先で解釈し、なければデッキタイトルと既存スライドから今の1枚の役割を決める',
    '2. transcript の情報構造に合う template をカタログから1つ選ぶ',
    '3. transcript を短い日本語 props に写し取り、nextTeaser で次の関心だけ短く予告する',
    '',
    '## transcript からのテンプレート選び方',
    `- 短い一言・キャッチコピー・引用調 → ${TEMPLATE_IDS.Quote}`,
    `- 単一テーマの宣言・章立て → ${TEMPLATE_IDS.Section}`,
    `- 3〜5個の並列した論点・要素 → ${TEMPLATE_IDS.Bullets}`,
    `- 2つの対比・比較・Before/After・メリット/デメリット → ${TEMPLATE_IDS.TwoCols}`,
    `- まとめ・以上・終わり系のキーワード → ${TEMPLATE_IDS.Closing}`,
    '',
    '## 品質基準',
    '- 日本語。見出しは短く、箇条書きはスキャンできる一行単位',
    '- transcript の具体（数字・固有名詞・比喩）を優先し、抽象化しすぎない',
    '- 既存スライドと見出し・論点が重ならない',
    `- props / nextTeaser に手法の種明かし（${spoilerList} など）を入れない`,
    '- nextTeaser は 40 文字以内の次枚予告。最終枚は空文字',
    '',
    '## テンプレート一覧',
    buildCatalogPrompt(),
    '',
    '## エッジケース',
    '- 位置ガイドの「推奨 template」は transcript の情報構造と一致するときだけ従う。矛盾するときは transcript を優先する。',
    '- transcript が長文で複数話題を含むなら、最も強く主張されている一点に絞って構成する（残りは次スライドで扱われる想定）',
    '- 最終枚の takeaways はデッキ内容の要約に留め、実装手法には触れない',
  ].join('\n')
}

/**
 * 位置と物語役割に応じた指示文を返す
 * transcript がある時は「推奨」を弱め、transcript の情報構造に合わせる余地を残す
 */
export const buildPositionGuidance = (
  index: number,
  slideCount: number,
  previousSlides: ReadySlide[],
  isClosing?: boolean,
  hasTranscript?: boolean,
): string => {
  const isFirst = index === 0
  const hasFixedLength = slideCount > 0
  const isAgendaByIndex = hasFixedLength && index === AGENDA_SLIDE_INDEX
  const isLastByIndex = hasFixedLength && index === slideCount - 1
  const forceClosing = Boolean(isClosing) || isLastByIndex

  if (isFirst) {
    return [
      `位置: 最初の枚。template は ${TEMPLATE_IDS.Title}。`,
      'heading はデッキタイトルをそのまま使う。subheading は今日の問いを一言で添える。',
      'nextTeaser は次の展開だけを短く予告する。',
    ].join('\n')
  }

  if (isAgendaByIndex) {
    return [
      `位置: アジェンダ。template は ${TEMPLATE_IDS.Bullets}。`,
      'label は「アジェンダ」、heading は「きょう話すこと」に固定する。',
      'items はちょうど 3 つ。デッキタイトルに沿った章立てにする。',
      '手法の種明かしはしない。デモがあることだけ匂わせてよい。',
      'nextTeaser は本編の入口だけを短く予告する。',
    ].join('\n')
  }

  if (forceClosing) {
    return [
      `位置: 最終枚。template は ${TEMPLATE_IDS.Closing}。`,
      'takeaways は 2〜4 個。デッキの学びを要約し、手法の種明かしは書かない。',
      'nextTeaser は空文字。',
    ].join('\n')
  }

  const arc = resolveMiddleArcStep(index, hasFixedLength ? slideCount : 6)
  const previousTemplate = previousSlides.at(-1)?.template
  const avoidLine = previousTemplate
    ? `直前の template（${previousTemplate}）は避ける。`
    : '直前と同じ template は避ける。'
  const positionLine = hasFixedLength
    ? `位置: 途中の枚（${index + 1} / ${slideCount}）。`
    : `位置: 途中の枚（${index + 1} 枚目 / 合計は未確定）。`

  if (hasTranscript) {
    return [
      positionLine,
      '選択方針: 上の「口述メモ」の情報構造を最優先で見て template を決める。',
      `参考（弱い推奨・矛盾したら無視）: ${arc.preferredTemplate} を軸に ${arc.role}`,
      `候補: ${TEMPLATE_IDS.Section} / ${TEMPLATE_IDS.Bullets} / ${TEMPLATE_IDS.TwoCols} / ${TEMPLATE_IDS.Quote}`,
      avoidLine,
    ].join('\n')
  }

  return [
    positionLine,
    `物語上の役割: ${arc.role}`,
    `推奨 template: ${arc.preferredTemplate}`,
    `指針: ${arc.guidance}`,
    `候補: ${TEMPLATE_IDS.Section} / ${TEMPLATE_IDS.Bullets} / ${TEMPLATE_IDS.TwoCols} / ${TEMPLATE_IDS.Quote}`,
    avoidLine,
  ].join('\n')
}

/**
 * transcript を prompt に整形して埋め込む
 */
const buildTranscriptBlock = (transcript?: string): string => {
  const value = transcript?.trim() ?? ''
  if (!value) return ''
  return [
    '## 話し手の口述メモ（このスライドで話す内容そのもの・最優先ソース）',
    '```',
    value,
    '```',
    '注入ルール:',
    '- このメモに含まれる話題・語彙・固有名詞・数字・比喩をできる限り保持して props に写す',
    '- メモにない主張・数字・比較・結論は書き足さない',
    '- メモが並列論点を含むなら Bullets、対比なら TwoCols、単一テーマの宣言なら Section、短い一言なら Quote を選ぶ',
    '- 既存スライドで既出の論点は繰り返さない（メモが同じでも別角度に絞る）',
    '',
  ].join('\n')
}

/**
 * 1枚生成向けの user prompt
 */
export const buildSlideUserPrompt = (input: SlidePromptInput): string => {
  const lengthLine =
    input.slideCount > 0
      ? `枚数: ${input.index + 1} / ${input.slideCount}`
      : `枚数: ${input.index + 1} 枚目（合計は未確定・逐次生成）`
  const hasTranscript = Boolean(input.transcript?.trim())

  return [
    buildTranscriptBlock(input.transcript),
    `デッキタイトル: ${input.deckTitle}`,
    lengthLine,
    'これまでのスライド:',
    summarizePreviousSlides(input.previousSlides),
    '',
    buildPreviousHighlight(input.previousSlides),
    buildPositionGuidance(
      input.index,
      input.slideCount,
      input.previousSlides,
      input.isClosing,
      hasTranscript,
    ),
    '',
    '出力は schema に従う。props は短く日本語。nextTeaser は次スライドの短い予告（最終枚は空）。',
    'emitSlides.slides は上の「出力枚数」ルールに従って 1〜3 要素を入れる（迷ったら 1 枚）。',
    '直前スライドの heading と同じ言葉を再利用しない。',
  ].join('\n')
}
