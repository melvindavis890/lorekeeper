import { isDebuffScope } from "./debuffs"
import { deflateSync, inflateSync } from "node:zlib"
import {
  applyRuleImport,
  clampVolume,
  coerceRule,
  coerceRulesStrict,
  defaultLook,
  isCommonCode,
  sanitizeLook,
  type AlertRule,
  type AlertTrigger,
  type OverlayLook,
  type RulePreview,
  type SetupPreview,
  type ViewPrefs,
  ruleBlurb
} from "./alerts"
import { clampSpeechRate, defaultSpeech, sanitizeSpeech, sanitizeVoiceName, type SpeechPrefs } from "./speech"

/**
 * Paste-safe share strings. Version 1 is `LK1.` plus deflate + base64url.
 * The payload uses short keys so a rule fits in guild chat.
 * Paths, window positions, and progress are never written.
 */

const PREFIX = "LK1."
const MAX_INPUT = 20_000
const MAX_OUTPUT = 100_000

export interface SetupState {
  rules: AlertRule[]
  masterVolume: number
  overlayLook: OverlayLook
  theme: "dark" | "light"
  view: ViewPrefs
  speech: SpeechPrefs
}

export interface SetupInput extends SetupState {
  logPath?: string | null
  logDir?: string | null
  window?: { x?: number; y?: number; width?: number; height?: number } | null
  progress?: number | null
  historyProgress?: number | null
  epicDone?: unknown
  lastSeenPatchEpoch?: number | null
}

export type ShareFailure = { ok: false; error: string }

const FORBIDDEN: Record<string, string> = {
  logPath: "log path",
  logDir: "log folder",
  path: "file path",
  file: "file path",
  inventoryPath: "file path",
  window: "window position",
  bounds: "window position",
  x: "window position",
  y: "window position",
  progress: "progress",
  historyProgress: "progress",
  reading: "progress",
  epicDone: "progress",
  lastSeenPatchEpoch: "progress",
  offset: "progress",
  observed: "progress"
}

export function encodeRules(rules: AlertRule[]): string {
  return pack({ v: 1, k: "rules", r: rules.map(compactRule) })
}

export function encodeRule(rule: AlertRule): string {
  return pack({ v: 1, k: "rule", r: compactRule(rule) })
}

export function encodeSetup(input: SetupInput): string {
  const body: Record<string, unknown> = {
    v: 1,
    k: "setup",
    theme: input.theme === "light" ? "light" : "dark",
    vol: clampVolume(input.masterVolume),
    look: { o: sanitizeLook(input.overlayLook).opacity, c: input.overlayLook.compact ? 1 : 0 },
    view: {
      w: clampWarn(input.view.buffWarnSec),
      m: input.view.loadoutMode === "group" ? "group" : "single",
      h: historyOf(input.view.history)
    }
  }
  if (input.rules.length) body.r = input.rules.map(compactRule)
  const speech = sanitizeSpeech(input.speech)
  if (speech.voice || speech.rate !== 1 || speech.pitch !== 1) {
    body.say = { v: speech.voice, r: speech.rate, p: speech.pitch }
  }
  return pack(body)
}

export function decodeRules(text: string): { ok: true; rules: AlertRule[] } | ShareFailure {
  const raw = openShare(text)
  if (!raw.ok) return raw
  if (raw.value.k === "setup") return { ok: false, error: "That string is a setup share. Import it from Settings." }
  const rules = rulesOf(raw.value)
  if (!rules) return { ok: false, error: "One rule in this string is not valid." }
  return { ok: true, rules }
}

export function decodeSetup(text: string): { ok: true; state: SetupPatch; ignored: string[] } | ShareFailure {
  const raw = openShare(text)
  if (!raw.ok) return raw
  if (raw.value.k !== "setup") return { ok: false, error: "That string is an alert share. Import it on the Alerts tab." }
  const ignored = forbiddenIn(raw.value)
  const rules = raw.value.r == null ? [] : rulesOf(raw.value)
  if (rules == null) return { ok: false, error: "One rule in this setup is not valid." }
  const theme = raw.value.theme === "light" || raw.value.theme === "dark" ? raw.value.theme : null
  const volume = raw.value.vol == null ? null : clampVolume(raw.value.vol, -1)
  if (volume === -1) return { ok: false, error: "The volume in this setup is not valid." }
  const look = lookOf(raw.value.look)
  const view = viewOf(raw.value.view)
  return {
    ok: true,
    ignored,
    state: {
      rules,
      theme,
      masterVolume: volume,
      overlayLook: look,
      view,
      speech: speechOf(raw.value.say)
    }
  }
}

export interface SetupPatch {
  rules: AlertRule[]
  theme: "dark" | "light" | null
  masterVolume: number | null
  overlayLook: OverlayLook | null
  view: Partial<ViewPrefs> | null
  speech: SpeechPrefs | null
}

export function applySetup(current: SetupState, patch: SetupPatch): SetupState {
  return {
    theme: patch.theme ?? current.theme,
    masterVolume: patch.masterVolume ?? current.masterVolume,
    overlayLook: patch.overlayLook ?? current.overlayLook,
    view: {
      buffWarnSec: patch.view?.buffWarnSec ?? current.view.buffWarnSec,
      loadoutMode: patch.view?.loadoutMode ?? current.view.loadoutMode,
      history: patch.view?.history ?? current.view.history
    },
    speech: patch.speech ?? current.speech,
    rules: applyRuleImport(current.rules, patch.rules)
  }
}

export function previewRules(existing: AlertRule[], text: string): RulePreview | ShareFailure {
  const decoded = decodeRules(text)
  if (!decoded.ok) return decoded
  const { add, skip } = split(existing, decoded.rules)
  return {
    ok: true,
    source: text.trim(),
    add: add.map(brief),
    skip: skip.map((rule) => ({ id: rule.id, name: rule.name }))
  }
}

export function previewSetup(current: SetupState, text: string): SetupPreview | ShareFailure {
  const decoded = decodeSetup(text)
  if (!decoded.ok) return decoded
  const next = applySetup(current, decoded.state)
  const { add, skip } = split(current.rules, decoded.state.rules)
  const changes: string[] = []
  if (decoded.state.theme && decoded.state.theme !== current.theme) changes.push(`Theme becomes ${decoded.state.theme}.`)
  if (decoded.state.masterVolume != null && decoded.state.masterVolume !== current.masterVolume) {
    changes.push(`Master volume becomes ${decoded.state.masterVolume}%.`)
  }
  if (decoded.state.overlayLook && !sameLook(decoded.state.overlayLook, current.overlayLook)) {
    const look = decoded.state.overlayLook
    changes.push(`Overlay look becomes ${Math.round(look.opacity * 100)}% opacity${look.compact ? ", compact" : ""}.`)
  }
  if (next.view.buffWarnSec !== current.view.buffWarnSec) changes.push(`Buff warning becomes ${next.view.buffWarnSec} seconds.`)
  if (next.view.loadoutMode !== current.view.loadoutMode) {
    changes.push(`Leveling view becomes ${next.view.loadoutMode === "group" ? "group" : "single"}.`)
  }
  if (next.view.history !== current.view.history) changes.push(`History to load becomes ${historyLabel(next.view.history)}. The log is read again.`)
  if (next.speech.voice !== current.speech.voice || next.speech.rate !== current.speech.rate || next.speech.pitch !== current.speech.pitch) {
    const who = next.speech.voice || "the system voice"
    changes.push(`Speech becomes ${who} at ${next.speech.rate}×, pitch ${next.speech.pitch}.`)
  }
  if (!changes.length && !add.length) changes.push("No settings change.")
  return {
    ok: true,
    source: text.trim(),
    changes,
    add: add.map(brief),
    skip: skip.map((rule) => ({ id: rule.id, name: rule.name })),
    ignored: decoded.ignored
  }
}

/** Inflate a share string to the raw JSON. Tests use this to prove paths were never stored. */
export function peekShare(text: string): string | null {
  const packed = envelope(text)
  if (!packed) return null
  try {
    return inflateSync(Buffer.from(packed, "base64url"), { maxOutputLength: MAX_OUTPUT }).toString("utf8")
  } catch {
    return null
  }
}

/** Low-level envelope, used to build a deliberately bad string in tests. */
export function packShare(value: unknown): string {
  return pack(value)
}

function split(existing: AlertRule[], incoming: AlertRule[]): { add: AlertRule[]; skip: AlertRule[] } {
  const ids = new Set(existing.map((rule) => rule.id))
  const add: AlertRule[] = []
  const skip: AlertRule[] = []
  for (const rule of incoming) {
    if (ids.has(rule.id)) skip.push(rule)
    else {
      add.push(rule)
      ids.add(rule.id)
    }
  }
  return { add, skip }
}

function brief(rule: AlertRule): { id: string; name: string; detail: string } {
  return { id: rule.id, name: rule.name, detail: ruleBlurb(rule) }
}

function sameLook(a: OverlayLook, b: OverlayLook): boolean {
  return a.opacity === b.opacity && a.compact === b.compact
}

function historyLabel(mode: ViewPrefs["history"]): string {
  if (mode === "7d") return "the last 7 days"
  if (mode === "30d") return "the last 30 days"
  if (mode === "40mb") return "the last 40 MB"
  return "the whole log"
}

function openShare(text: string): { ok: true; value: Record<string, unknown> } | ShareFailure {
  const json = peekShare(text)
  if (json == null) return { ok: false, error: shareError(text) }
  let value: unknown
  try {
    value = JSON.parse(json)
  } catch {
    return { ok: false, error: "That share string is damaged or incomplete." }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return { ok: false, error: "That share string is damaged or incomplete." }
  const row = value as Record<string, unknown>
  if (row.v !== 1) return { ok: false, error: "This share string is from a newer Lorekeeper." }
  if (row.k !== "rules" && row.k !== "rule" && row.k !== "setup") return { ok: false, error: "That share string is damaged or incomplete." }
  return { ok: true, value: row }
}

function shareError(text: string): string {
  const trimmed = text.trim()
  if (!trimmed) return "Paste a share string first."
  if (!trimmed.includes(PREFIX)) return "This is not a Lorekeeper share string."
  return "That share string is damaged or incomplete."
}

function rulesOf(raw: Record<string, unknown>): AlertRule[] | null {
  if (raw.k === "rule") {
    const one = coerceRule(expandRule(raw.r))
    return one ? [one] : null
  }
  if (!Array.isArray(raw.r)) return null
  return coerceRulesStrict(raw.r.map((row) => expandRule(row)))
}

function lookOf(input: unknown): OverlayLook | null {
  if (input == null) return null
  if (!input || typeof input !== "object") return null
  const row = input as Record<string, unknown>
  return sanitizeLook({
    opacity: typeof row.o === "number" ? row.o : row.opacity,
    compact: row.c === 1 || row.c === true || row.compact === true
  })
}

function viewOf(input: unknown): Partial<ViewPrefs> | null {
  if (input == null) return null
  if (!input || typeof input !== "object") return null
  const row = input as Record<string, unknown>
  const view: Partial<ViewPrefs> = {}
  if (typeof row.w === "number" && Number.isFinite(row.w)) view.buffWarnSec = clampWarn(row.w)
  if (row.m === "group" || row.m === "single") view.loadoutMode = row.m
  if (row.h === "all" || row.h === "7d" || row.h === "30d" || row.h === "40mb") view.history = row.h
  return view
}

function forbiddenIn(raw: Record<string, unknown>): string[] {
  const found = new Set<string>()
  for (const key of Object.keys(raw)) {
    if (FORBIDDEN[key]) found.add(FORBIDDEN[key])
  }
  for (const nest of ["window", "bounds"]) {
    const child = raw[nest]
    if (child && typeof child === "object") found.add("window position")
  }
  return [...found]
}

function expandRule(input: unknown): unknown {
  if (!input || typeof input !== "object") return input
  const row = input as Record<string, unknown>
  if (typeof row.id === "string" && row.trigger) return row
  if (typeof row.i !== "string") return row
  const trigger = expandTrigger(row.t)
  if (!trigger) return row
  const action = row.a === "s" ? "sound" : row.a === "b" ? "both" : row.a === "v" || row.a === "speech" ? "speech" : row.a
  return {
    id: row.i,
    name: row.n,
    enabled: row.e === 1 || row.e === true,
    trigger,
    action,
    sound: row.s,
    speech: typeof row.say === "string" ? row.say : "",
    volume: row.u,
    cooldownSec: row.c,
    voice: sanitizeVoiceName(row.vc),
    rate: typeof row.rt === "number" && Number.isFinite(row.rt) ? clampSpeechRate(row.rt) : null
  }
}

function expandTrigger(input: unknown): AlertTrigger | null {
  if (!input || typeof input !== "object") return null
  const row = input as Record<string, unknown>
  if (typeof row.type === "string") return row as AlertTrigger
  const spell = typeof row.w === "string" ? row.w : ""
  switch (row.y) {
    case "charm":
      return { type: "charmBreak" }
    case "buff":
      return { type: "buffFaded", spell }
    case "named":
      return { type: "namedSlain" }
    case "tell":
      return { type: "tell" }
    case "died":
      return { type: "youDied" }
    case "line":
      if (!isCommonCode(spell)) return null
      return { type: "common", code: spell }
    case "re":
      return { type: "regex", pattern: spell }
    case "dbreak":
    case "dwarn":
      if (!isDebuffScope(row.w)) return null
      return { type: row.y === "dbreak" ? "debuffBreak" : "debuffWarn", scope: row.w }
    case "spawn":
      return { type: "spawnSoon" }
    default:
      return null
  }
}

function compactRule(rule: AlertRule): Record<string, unknown> {
  const out: Record<string, unknown> = {
    i: rule.id,
    n: rule.name,
    e: rule.enabled ? 1 : 0,
    t: compactTrigger(rule.trigger),
    a: rule.action === "sound" ? "s" : rule.action === "both" ? "b" : "v",
    s: rule.sound,
    say: rule.speech,
    u: rule.volume,
    c: rule.cooldownSec
  }
  const voice = sanitizeVoiceName(rule.voice)
  if (voice) out.vc = voice
  if (typeof rule.rate === "number" && Number.isFinite(rule.rate)) out.rt = clampSpeechRate(rule.rate)
  return out
}

function compactTrigger(trigger: AlertTrigger): Record<string, unknown> {
  switch (trigger.type) {
    case "charmBreak":
      return { y: "charm" }
    case "buffFaded":
      return { y: "buff", w: trigger.spell }
    case "namedSlain":
      return { y: "named" }
    case "tell":
      return { y: "tell" }
    case "youDied":
      return { y: "died" }
    case "common":
      return { y: "line", w: trigger.code }
    case "regex":
      return { y: "re", w: trigger.pattern }
    case "debuffBreak":
      return { y: "dbreak", w: trigger.scope }
    case "debuffWarn":
      return { y: "dwarn", w: trigger.scope }
    case "spawnSoon":
      return { y: "spawn" }
  }
}

function pack(value: unknown): string {
  const json = JSON.stringify(value)
  const zipped = deflateSync(Buffer.from(json, "utf8"))
  return PREFIX + zipped.toString("base64url")
}

function envelope(text: string): string | null {
  const start = text.indexOf(PREFIX)
  if (start < 0) return null
  const token = text.slice(start + PREFIX.length).split(/\s/)[0]?.trim()
  if (!token || token.length > MAX_INPUT || !/^[A-Za-z0-9_-]+$/.test(token)) return null
  return token
}

function clampWarn(value: number): number {
  if (!Number.isFinite(value)) return 20
  return Math.max(5, Math.min(120, Math.round(value)))
}

function historyOf(value: string): ViewPrefs["history"] {
  if (value === "7d" || value === "30d" || value === "40mb") return value
  return "all"
}

function speechOf(input: unknown): SpeechPrefs | null {
  if (input == null) return null
  if (!input || typeof input !== "object" || Array.isArray(input)) return null
  const row = input as Record<string, unknown>
  return sanitizeSpeech({
    voice: row.v ?? row.voice,
    rate: row.r ?? row.rate,
    pitch: row.p ?? row.pitch
  })
}

export function emptySetup(partial?: Partial<SetupState>): SetupState {
  return {
    rules: partial?.rules ?? [],
    masterVolume: partial?.masterVolume ?? 80,
    overlayLook: partial?.overlayLook ?? defaultLook(),
    theme: partial?.theme ?? "dark",
    view: partial?.view ?? { buffWarnSec: 20, loadoutMode: "single", history: "all" },
    speech: partial?.speech ?? defaultSpeech()
  }
}
