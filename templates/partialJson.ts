/**
 * 途中で切れた JSON 文字列を末尾補完して JSON.parse できるようにする
 * fine-grained tool streaming の tool-input-delta を都度可視化するためのユーティリティ
 *
 * 前提:
 * - 生成側は valid JSON を吐こうとしている（Anthropic 準拠）
 * - 途中スナップショットは文字列内で切れる / ネストが閉じていない / 末尾に , : がついている
 *
 * 保証:
 * - null を返すなら「まだ何も取り出せない」
 * - 値を返すなら JSON.parse で得られる ready オブジェクト（部分的）
 * - サロゲートペア途中や不正な数字表現は捨てる（値は返さない場合あり）
 */
const MAX_ROLLBACK_ATTEMPTS = 32 as const

export const parsePartialJson = (raw: string): unknown | null => {
  if (raw.length === 0) return null
  const trimmed = raw.trimStart()
  if (trimmed.length === 0) return null

  let source = trimmed
  for (let attempt = 0; attempt < MAX_ROLLBACK_ATTEMPTS; attempt++) {
    const closed = closePartial(source)
    if (closed === null) return null
    try {
      return JSON.parse(closed)
    } catch {
      const rolled = rollbackOne(source)
      if (rolled === null) return null
      source = rolled
    }
  }
  return null
}

/**
 * パースできない末尾を1段階削る
 * 直前のカンマ / コロン / 開括弧 / 値の末尾 まで戻す
 */
const rollbackOne = (raw: string): string | null => {
  let end = raw.length - 1
  while (end >= 0 && isWhitespace(raw[end])) end--
  if (end < 0) return null

  const char = raw[end]
  if (char === ',' || char === ':') {
    return raw.slice(0, end)
  }
  if (char === '{' || char === '[') {
    return raw.slice(0, end + 1)
  }
  if (char === '"') {
    let cursor = end - 1
    let escaped = false
    while (cursor >= 0) {
      if (raw[cursor] === '"' && !escaped) return raw.slice(0, cursor)
      if (raw[cursor] === '\\' && !escaped) escaped = true
      else escaped = false
      cursor--
    }
    return null
  }
  if (char === '}' || char === ']') {
    return raw.slice(0, end)
  }
  while (end >= 0 && isLiteralChar(raw[end])) end--
  return raw.slice(0, end + 1)
}

type ScanState = {
  stack: Array<'{' | '['>
  inString: boolean
  escapeNext: boolean
  lastMeaningfulIndex: number
  lastTokenType: TokenType
}

const TOKEN_TYPES = {
  None: 'none',
  Comma: 'comma',
  Colon: 'colon',
  OpenBrace: 'open-brace',
  OpenBracket: 'open-bracket',
  Value: 'value',
} as const

type TokenType = (typeof TOKEN_TYPES)[keyof typeof TOKEN_TYPES]

/**
 * raw を走査し、valid JSON になるよう末尾補完した文字列を返す
 * 補完不可能な状態（例: エスケープ途中で終わり）は null
 */
const closePartial = (raw: string): string | null => {
  const state: ScanState = {
    stack: [],
    inString: false,
    escapeNext: false,
    lastMeaningfulIndex: -1,
    lastTokenType: TOKEN_TYPES.None,
  }

  for (let i = 0; i < raw.length; i++) {
    const char = raw[i]
    if (state.inString) {
      handleInString(state, char, i)
      continue
    }
    handleOutString(state, char, i)
  }

  if (state.escapeNext) return null

  const anchorIndex = resolveAnchorIndex(raw, state)
  if (anchorIndex < 0) return null

  const base = raw.slice(0, anchorIndex + 1)
  const suffix = buildClosingSuffix(state)
  return base + suffix
}

/**
 * 文字列の中を1文字進める
 */
const handleInString = (
  state: ScanState,
  char: string,
  index: number,
): void => {
  if (state.escapeNext) {
    state.escapeNext = false
    state.lastMeaningfulIndex = index
    return
  }
  if (char === '\\') {
    state.escapeNext = true
    state.lastMeaningfulIndex = index
    return
  }
  if (char === '"') {
    state.inString = false
    state.lastMeaningfulIndex = index
    state.lastTokenType = TOKEN_TYPES.Value
    return
  }
  state.lastMeaningfulIndex = index
}

/**
 * 文字列の外を1文字進める
 */
const handleOutString = (
  state: ScanState,
  char: string,
  index: number,
): void => {
  if (char === '"') {
    state.inString = true
    state.lastMeaningfulIndex = index
    state.lastTokenType = TOKEN_TYPES.Value
    return
  }
  if (char === '{') {
    state.stack.push('{')
    state.lastMeaningfulIndex = index
    state.lastTokenType = TOKEN_TYPES.OpenBrace
    return
  }
  if (char === '[') {
    state.stack.push('[')
    state.lastMeaningfulIndex = index
    state.lastTokenType = TOKEN_TYPES.OpenBracket
    return
  }
  if (char === '}' || char === ']') {
    state.stack.pop()
    state.lastMeaningfulIndex = index
    state.lastTokenType = TOKEN_TYPES.Value
    return
  }
  if (char === ',') {
    state.lastMeaningfulIndex = index
    state.lastTokenType = TOKEN_TYPES.Comma
    return
  }
  if (char === ':') {
    state.lastMeaningfulIndex = index
    state.lastTokenType = TOKEN_TYPES.Colon
    return
  }
  if (isWhitespace(char)) return
  state.lastMeaningfulIndex = index
  state.lastTokenType = TOKEN_TYPES.Value
}

const isWhitespace = (char: string): boolean => {
  return char === ' ' || char === '\n' || char === '\r' || char === '\t'
}

/**
 * 末尾のカンマ/コロンや、閉じ直前の壊れた値を取り除いた「切断点」を返す
 * 返り値は raw における「使える最終文字のインデックス」（-1 なら全部捨て）
 */
const resolveAnchorIndex = (raw: string, state: ScanState): number => {
  if (state.inString) return state.lastMeaningfulIndex

  if (state.lastTokenType === TOKEN_TYPES.Comma) {
    return findPrevMeaningful(raw, state.lastMeaningfulIndex - 1)
  }
  if (state.lastTokenType === TOKEN_TYPES.Colon) {
    return findPrevMeaningful(raw, state.lastMeaningfulIndex - 1)
  }
  if (state.lastTokenType === TOKEN_TYPES.Value) {
    return dropIncompleteLiteral(raw, state.lastMeaningfulIndex)
  }
  return state.lastMeaningfulIndex
}

/**
 * 指定位置から後方に走査し、直前の意味のある文字位置を返す
 */
const findPrevMeaningful = (raw: string, from: number): number => {
  for (let i = from; i >= 0; i--) {
    if (!isWhitespace(raw[i])) return i
  }
  return -1
}

/**
 * 末尾が true / false / null / 数字 / -0.5e2 のような値の途中で切れているなら削る
 * 文字列外の値は quoted じゃないので、開始位置を特定するのが難しい
 * 簡易的に「英数字と一部記号の連続」を1トークンとみなし、それが JSON の literal でなければ削る
 */
const dropIncompleteLiteral = (raw: string, endIndex: number): number => {
  const lastChar = raw[endIndex]
  if (lastChar === '"' || lastChar === '}' || lastChar === ']') return endIndex

  let start = endIndex
  while (start > 0 && isLiteralChar(raw[start - 1])) start--
  const literal = raw.slice(start, endIndex + 1)

  if (literal === 'true' || literal === 'false' || literal === 'null') {
    return endIndex
  }
  if (isValidNumberLiteral(literal)) return endIndex

  return findPrevMeaningful(raw, start - 1)
}

const isLiteralChar = (char: string): boolean => {
  if (char >= '0' && char <= '9') return true
  if (char >= 'a' && char <= 'z') return true
  if (char >= 'A' && char <= 'Z') return true
  return char === '.' || char === '-' || char === '+'
}

const isValidNumberLiteral = (value: string): boolean => {
  if (value.length === 0) return false
  return /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(value)
}

/**
 * open スタックと inString 状態から、末尾に足すべき閉じ記号列を作る
 */
const buildClosingSuffix = (state: ScanState): string => {
  const parts: string[] = []
  if (state.inString) parts.push('"')
  for (let i = state.stack.length - 1; i >= 0; i--) {
    parts.push(state.stack[i] === '{' ? '}' : ']')
  }
  return parts.join('')
}
