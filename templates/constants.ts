/**
 * Bedrock 既定モデル ID
 */
export const DEFAULT_MODEL_ID =
  'jp.anthropic.claude-haiku-4-5-20251001-v1:0' as const

/**
 * デッキ枚数の下限
 */
export const MIN_SLIDE_COUNT = 5 as const

/**
 * デッキ枚数の上限
 */
export const MAX_SLIDE_COUNT = 12 as const

/**
 * デッキ枚数の既定値（Title + Agenda + 中盤7 + Closing）
 */
export const DEFAULT_SLIDE_COUNT = 10 as const

/**
 * アジェンダ枚のインデックス（Title の次）
 */
export const AGENDA_SLIDE_INDEX = 1 as const

/**
 * モック生成の基本待機ミリ秒
 */
export const MOCK_BASE_DELAY_MS = 700 as const

/**
 * モック生成のインデックス加算ミリ秒
 */
export const MOCK_INDEX_DELAY_MS = 120 as const

/**
 * モック / ウォームアップの短い待機ミリ秒
 */
export const SHORT_DELAY_MS = 100 as const

/**
 * Next 予告を埋めるまでの演出遅延ミリ秒
 */
export const NEXT_TEASER_REVEAL_MS = 280 as const

/**
 * スライド1枚生成の maxOutputTokens
 */
export const SLIDE_MAX_OUTPUT_TOKENS = 500 as const

/**
 * ウォームアップの maxOutputTokens
 */
export const WARMUP_MAX_OUTPUT_TOKENS = 20 as const

/**
 * 枚数を許容範囲に収める
 */
export const clampSlideCount = (value: number): number => {
  if (!Number.isFinite(value)) return DEFAULT_SLIDE_COUNT
  return Math.min(MAX_SLIDE_COUNT, Math.max(MIN_SLIDE_COUNT, Math.trunc(value)))
}
