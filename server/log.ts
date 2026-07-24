type LogFields = Record<string, string | number | boolean | null | undefined>

/**
 * 観測用の1行ログを出す
 */
export const logInfo = (event: string, fields: LogFields = {}): void => {
  console.info(formatLogLine(event, fields))
}

/**
 * 観測用のエラーログを出す
 */
export const logError = (event: string, fields: LogFields = {}): void => {
  console.error(formatLogLine(event, fields))
}

/**
 * 経過ミリ秒を測るための開始時刻を返す
 */
export const startTimer = (): number => Date.now()

/**
 * 開始時刻からの経過ミリ秒
 */
export const elapsedMs = (startedAt: number): number => Date.now() - startedAt

/**
 * event=... key=value ... 形式の1行にする
 */
const formatLogLine = (event: string, fields: LogFields): string => {
  const parts = [`event=${event}`, `ts=${new Date().toISOString()}`]
  const entries = Object.entries(fields).filter(([, value]) => value != null)
  return [
    ...parts,
    ...entries.map(([key, value]) => `${key}=${stringifyField(value)}`),
  ].join(' ')
}

/**
 * ログフィールド値を1トークンにする
 */
const stringifyField = (
  value: string | number | boolean | null | undefined,
): string => {
  if (typeof value === 'string') {
    const normalized = value.replace(/[\r\n]+/g, ' ⏎ ')
    if (
      normalized.includes(' ') ||
      normalized.includes('"') ||
      normalized === ''
    ) {
      return `"${normalized.replaceAll('"', '\\"')}"`
    }
    return normalized
  }
  return String(value)
}
