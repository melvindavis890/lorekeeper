/** Saved speech preferences. An empty voice means the system default. */

export interface SpeechPrefs {
  voice: string
  rate: number
  pitch: number
}

export const SPEECH_MIN = 0.5
export const SPEECH_MAX = 2

export function defaultSpeech(): SpeechPrefs {
  return { voice: "", rate: 1, pitch: 1 }
}

export function clampSpeechRate(value: unknown, fallback = 1): number {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN
  if (!Number.isFinite(n)) return fallback
  const clamped = Math.max(SPEECH_MIN, Math.min(SPEECH_MAX, n))
  return Math.round(clamped * 10) / 10
}

export function clampPitch(value: unknown, fallback = 1): number {
  return clampSpeechRate(value, fallback)
}

/** A voice name we are willing to store. Null means "use the default". */
export function sanitizeVoiceName(value: unknown): string | null {
  if (typeof value !== "string") return null
  const name = value.trim()
  if (!name || name.length > 80) return null
  if (/[\u0000-\u001f]/.test(name)) return null
  return name
}

export function sanitizeSpeech(input: unknown): SpeechPrefs {
  const row = input && typeof input === "object" ? (input as Record<string, unknown>) : {}
  return {
    voice: sanitizeVoiceName(row.voice) ?? "",
    rate: clampSpeechRate(row.rate, 1),
    pitch: clampPitch(row.pitch, 1)
  }
}

export interface ResolvedVoice {
  /** Null speaks with the system default voice. */
  voice: string | null
  missing: boolean
}

/**
 * `wanted` is a rule override. `fallback` is the saved default ("" = system).
 * An empty installed list means the catalog has not arrived yet, unless
 * `catalogReady` says the computer has finished reporting its voices.
 */
export type SpeechPlan = "speak" | "wait" | "unavailable"

/**
 * `getVoices()` is often empty until `voiceschanged`. Waiting avoids a silent first alert.
 * After the catalog has arrived with nothing in it, speech is unavailable.
 */
export function speechPlan(hasSynth: boolean, voiceCount: number, catalogReady: boolean): SpeechPlan {
  if (!hasSynth) return "unavailable"
  if (voiceCount > 0) return "speak"
  if (!catalogReady) return "wait"
  return "unavailable"
}

export function resolveVoice(wanted: string | null, fallback: string, installed: readonly string[], catalogReady = false): ResolvedVoice {
  const name = (wanted && wanted.trim()) || fallback.trim()
  if (!name) return { voice: null, missing: false }
  if (installed.some((row) => row === name)) return { voice: name, missing: false }
  if (installed.length === 0 && !catalogReady) return { voice: name, missing: false }
  return { voice: null, missing: true }
}
