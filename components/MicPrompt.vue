<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { useSpeech } from '../composables/useSpeech'
import {
  PTT_MIN_HOLD_MS,
  PTT_MIN_TRANSCRIPT_LENGTH,
} from '../templates/constants'

const props = defineProps<{
  /** true の間だけ Shift PTT を受け付ける */
  active: boolean
  /** 生成中は録音を止め、ホットキーも無視する */
  disabled?: boolean
}>()

const emit = defineEmits<{
  /** Shift 押下開始（PTT 開始） */
  (event: 'start'): void
  /** 発話中の interim テキスト（final を含む累積） */
  (event: 'interim', text: string): void
  /** Shift 離しで確定した最終 transcript */
  (event: 'transcript', text: string): void
  /** PTT 保持が短すぎたなど、無効な離しでキャンセルされた */
  (event: 'cancel'): void
}>()

const holdingSince = ref<number | null>(null)
const lastTranscript = ref('')

const { isListening, interim, finalText, start, stop, abort } = useSpeech({
  onFinal: (text) => {
    lastTranscript.value = text
  },
  onInterim: (text) => {
    emit('interim', text)
  },
})

const beginHold = (): void => {
  if (props.disabled) return
  if (!props.active) return
  if (holdingSince.value !== null) return
  holdingSince.value = Date.now()
  lastTranscript.value = ''
  emit('start')
  start()
}

const endHold = (): void => {
  if (holdingSince.value === null) return
  const heldMs = Date.now() - holdingSince.value
  holdingSince.value = null
  stop()

  if (heldMs < PTT_MIN_HOLD_MS) {
    abort()
    emit('cancel')
    return
  }

  globalThis.setTimeout(() => {
    const interimText = interim.value.trim()
    const combined = interimText
      ? `${finalText.value} ${interimText}`.trim()
      : finalText.value
    const text = lastTranscript.value.trim() || combined
    if (text.length < PTT_MIN_TRANSCRIPT_LENGTH) {
      emit('cancel')
      return
    }
    emit('transcript', text)
  }, 160)
}

const onKeyDown = (event: KeyboardEvent): void => {
  if (event.key !== 'Shift') return
  if (event.repeat) return
  if (!props.active) return
  if (props.disabled) return
  const target = event.target as HTMLElement | null
  if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
    return
  }
  event.preventDefault()
  beginHold()
}

const onKeyUp = (event: KeyboardEvent): void => {
  if (event.key !== 'Shift') return
  endHold()
}

onMounted(() => {
  window.addEventListener('keydown', onKeyDown, true)
  window.addEventListener('keyup', onKeyUp, true)
})

onUnmounted(() => {
  window.removeEventListener('keydown', onKeyDown, true)
  window.removeEventListener('keyup', onKeyUp, true)
  abort()
})
</script>

<template>
  <div
    v-if="active"
    class="mic-marker"
    :class="{ 'is-recording': isListening, 'is-disabled': disabled }"
    :aria-label="isListening ? '音声入力中' : '音声入力待機'"
    role="status"
  />
</template>

<style scoped>
.mic-marker {
  position: absolute;
  left: 1rem;
  bottom: 1rem;
  width: 0.7rem;
  height: 0.7rem;
  border-radius: 999px;
  background: #ef4444;
  z-index: 20;
  pointer-events: none;
  transition: background 0.15s ease, box-shadow 0.15s ease;
  box-shadow: 0 0 0 0.12rem rgba(239, 68, 68, 0.25);
}

.mic-marker.is-recording {
  background: #22c55e;
  box-shadow: 0 0 0 0.18rem rgba(34, 197, 94, 0.3);
  animation: micPulse 1.1s ease-in-out infinite;
}

.mic-marker.is-disabled {
  opacity: 0.45;
}

@keyframes micPulse {
  0%,
  100% {
    box-shadow: 0 0 0 0.18rem rgba(34, 197, 94, 0.3);
  }
  50% {
    box-shadow: 0 0 0 0.35rem rgba(34, 197, 94, 0.12);
  }
}
</style>
