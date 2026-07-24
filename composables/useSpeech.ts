import { ref, shallowRef } from 'vue'
import type {
  SpeechRecognitionConstructor,
  SpeechRecognitionEventLike,
  SpeechRecognitionLike,
} from './speech'

const RECOGNITION_LANG = 'ja-JP' as const

/**
 * Web Speech API のサポート状況
 */
export const SPEECH_SUPPORT = {
  Unknown: 'unknown',
  Supported: 'supported',
  Unsupported: 'unsupported',
} as const

export type SpeechSupport = (typeof SPEECH_SUPPORT)[keyof typeof SPEECH_SUPPORT]

/**
 * ブラウザから SpeechRecognition コンストラクタを取り出す
 */
const resolveConstructor = (): SpeechRecognitionConstructor | null => {
  if (typeof window === 'undefined') return null
  return window.SpeechRecognition ?? window.webkitSpeechRecognition ?? null
}

type UseSpeechOptions = {
  /** 最終結果が確定するたびに呼ばれる。累計テキストが渡る */
  onFinal?: (transcript: string) => void
  /** 認識中に呼ばれる。暫定テキストと確定テキストの結合が渡る */
  onInterim?: (transcript: string) => void
  /** エラー発生時に呼ばれる */
  onError?: (message: string) => void
}

type UseSpeechReturn = {
  support: ReturnType<typeof ref<SpeechSupport>>
  isListening: ReturnType<typeof ref<boolean>>
  interim: ReturnType<typeof ref<string>>
  finalText: ReturnType<typeof ref<string>>
  start: () => void
  stop: () => void
  abort: () => void
  reset: () => void
}

/**
 * Web Speech API を Vue composable として扱いやすくラップする
 * 将来 Amazon Transcribe Streaming に差し替えるための境界にもなる
 */
export const useSpeech = (options: UseSpeechOptions = {}): UseSpeechReturn => {
  const support = ref<SpeechSupport>(SPEECH_SUPPORT.Unknown)
  const isListening = ref(false)
  const interim = ref('')
  const finalText = ref('')
  const recognition = shallowRef<SpeechRecognitionLike | null>(null)

  const ensureRecognition = (): SpeechRecognitionLike | null => {
    if (recognition.value) return recognition.value
    const Constructor = resolveConstructor()
    if (!Constructor) {
      support.value = SPEECH_SUPPORT.Unsupported
      return null
    }
    support.value = SPEECH_SUPPORT.Supported

    const instance = new Constructor()
    instance.lang = RECOGNITION_LANG
    instance.continuous = true
    instance.interimResults = true
    instance.maxAlternatives = 1

    instance.onstart = () => {
      isListening.value = true
    }
    instance.onend = () => {
      isListening.value = false
    }
    instance.onerror = (event) => {
      isListening.value = false
      options.onError?.(event.message ?? event.error)
    }
    instance.onresult = (event: SpeechRecognitionEventLike) => {
      let pendingFinal = ''
      let pendingInterim = ''
      for (
        let index = event.resultIndex;
        index < event.results.length;
        index++
      ) {
        const result = event.results[index]
        const alt = result[0]
        if (!alt) continue
        if (result.isFinal) {
          pendingFinal += alt.transcript
        } else {
          pendingInterim += alt.transcript
        }
      }
      if (pendingFinal) {
        finalText.value = `${finalText.value}${pendingFinal}`.trim()
        options.onFinal?.(finalText.value)
      }
      interim.value = pendingInterim
      const combined =
        `${finalText.value}${pendingInterim ? ` ${pendingInterim}` : ''}`.trim()
      options.onInterim?.(combined)
    }

    recognition.value = instance
    return instance
  }

  const reset = (): void => {
    interim.value = ''
    finalText.value = ''
  }

  const start = (): void => {
    const instance = ensureRecognition()
    if (!instance) return
    if (isListening.value) return
    reset()
    try {
      instance.start()
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      options.onError?.(message)
    }
  }

  const stop = (): void => {
    const instance = recognition.value
    if (!instance) return
    if (!isListening.value) return
    try {
      instance.stop()
    } catch {
      /* stop 中の重複コールは無視 */
    }
  }

  const abort = (): void => {
    const instance = recognition.value
    if (!instance) return
    try {
      instance.abort()
    } catch {
      /* abort 中の重複コールは無視 */
    }
    isListening.value = false
    reset()
  }

  return {
    support,
    isListening,
    interim,
    finalText,
    start,
    stop,
    abort,
    reset,
  }
}
