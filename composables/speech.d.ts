/**
 * Web Speech API の最小限の型宣言
 * TS の DOM lib は SpeechRecognition を含まないため、composable 用に補う
 */
export type SpeechRecognitionAlternative = {
  transcript: string
  confidence: number
}

export type SpeechRecognitionResult = {
  isFinal: boolean
  length: number
  [index: number]: SpeechRecognitionAlternative
}

export type SpeechRecognitionResultList = {
  length: number
  [index: number]: SpeechRecognitionResult
}

export type SpeechRecognitionEventLike = {
  resultIndex: number
  results: SpeechRecognitionResultList
}

export type SpeechRecognitionErrorEventLike = {
  error: string
  message?: string
}

export interface SpeechRecognitionLike {
  lang: string
  continuous: boolean
  interimResults: boolean
  maxAlternatives: number
  onstart: ((event: Event) => void) | null
  onend: ((event: Event) => void) | null
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null
  onresult: ((event: SpeechRecognitionEventLike) => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}

export type SpeechRecognitionConstructor = new () => SpeechRecognitionLike

declare global {
  interface Window {
    SpeechRecognition?: SpeechRecognitionConstructor
    webkitSpeechRecognition?: SpeechRecognitionConstructor
  }
}
