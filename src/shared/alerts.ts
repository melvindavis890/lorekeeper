import { emitAlertFromLine } from "./alertLine"
import { DEBUFF_SCOPES, debuffKindLabel, isDebuffScope, scopeHas, type DebuffNotice, type DebuffScope } from "./debuffs"
import type { LogEvent } from "./parse"
import { clampSpeechRate, sanitizeVoiceName } from "./speech"
import type { SpawnNotice } from "./spawns"
import { spellKey } from "./text"
import { namedMatch } from "./zones"

/**
 * Alert rules listen to each log line after it is parsed.
 * A charm break is a `charmBreak` event. Lane A emits that event.
 * `createAlertFromLine` turns one raw line into a custom-regex draft.
 */

export const ALERT_FROM_LINE_CHANNEL = "lorekeeper:alert-from-line"

export const SOUND_LIST = [
  { id: "chime", label: "Chime" },
  { id: "bell", label: "Bell" },
  { id: "alarm", label: "Alarm" },
  { id: "click", label: "Click" }
] as const

export type AlertSoundId = (typeof SOUND_LIST)[number]["id"]
export type AlertAction = "sound" | "speech" | "both"

export const COMMON_LINES = [
  { code: "lowHealth", label: "Low health", example: "You are low on health!" },
  { code: "outOfMana", label: "Out of mana", example: "Insufficient Mana to cast this spell!" },
  { code: "fizzle", label: "Spell fizzle", example: "Your spell fizzles!" },
  { code: "stun", label: "Stunned", example: "You are stunned!" },
  { code: "fear", label: "Feared", example: "You flee in terror!" },
  { code: "interrupt", label: "Spell interrupted", example: "Your spell is interrupted." },
  { code: "tooFar", label: "Target too far", example: "Your target is too far away, get closer!" },
  { code: "cantSee", label: "Can't see target", example: "You cannot see your target." },
  { code: "rooted", label: "Rooted", example: "You are rooted." }
] as const

export type CommonCode = (typeof COMMON_LINES)[number]["code"]

export type AlertTrigger =
  | { type: "charmBreak" }
  | { type: "buffFaded"; spell: string }
  | { type: "namedSlain" }
  | { type: "tell" }
  | { type: "youDied" }
  | { type: "common"; code: CommonCode }
  | { type: "regex"; pattern: string }
  /** A debuff you put on a mob ended before its time. */
  | { type: "debuffBreak"; scope: DebuffScope }
  /** A debuff you put on a mob is about to run out. */
  | { type: "debuffWarn"; scope: DebuffScope }
  /** A spawn timer reached its warning time. */
  | { type: "spawnSoon" }

export interface AlertRule {
  id: string
  name: string
  enabled: boolean
  trigger: AlertTrigger
  action: AlertAction
  sound: AlertSoundId
  speech: string
  /** 0–100, multiplied by the master volume when the rule plays. */
  volume: number
  cooldownSec: number
  /** Null uses the default voice. A missing installed voice falls back at playback. */
  voice: string | null
  /** Null uses the default rate. Otherwise 0.5–2. */
  rate: number | null
}

export interface OverlayLook {
  /** 0.35–1. The overlay windows read this from the snapshot. */
  opacity: number
  compact: boolean
}

export interface ViewPrefs {
  buffWarnSec: number
  loadoutMode: "single" | "group"
  history: "all" | "7d" | "30d" | "40mb"
}

export interface AlertPlay {
  ruleId: string
  name: string
  action: AlertAction
  sound: AlertSoundId
  speech: string
  /** 0–1 after the rule volume and the master volume. */
  volume: number
  /** Null uses the default voice. */
  voice: string | null
  /** Null uses the default rate. */
  rate: number | null
}

export interface RulePreview {
  ok: true
  source: string
  add: { id: string; name: string; detail: string }[]
  skip: { id: string; name: string }[]
}

export interface SetupPreview {
  ok: true
  source: string
  changes: string[]
  add: { id: string; name: string; detail: string }[]
  skip: { id: string; name: string }[]
  ignored: string[]
}

export type RulePreviewState = RulePreview | { ok: false; error: string }
export type SetupPreviewState = SetupPreview | { ok: false; error: string }

export interface AlertContext {
  body: string
  event: LogEvent | null
  /** Buff names a custom fade line resolved to. */
  fadedBuffs: string[]
  /** spellKey values of buffs Lorekeeper knows. */
  knownBuffs: ReadonlySet<string>
  zoneKind: string | null
  now: number
  lastFired: ReadonlyMap<string, number>
  masterVolume: number
  /** A debuff timer that broke on this line, or that is about to run out. */
  debuff?: DebuffNotice | null
  /** A tracked mob that is about to respawn. */
  spawn?: SpawnNotice | null
  /** Skip tell-trigger alerts for pet tells and hidden senders. */
  suppressTell?: boolean
}

const COMMON_PATTERNS: Record<CommonCode, RegExp> = {
  lowHealth: /^(?:you are low on health|you feel low on health|your health is low|you are about to die|you feel faint)[.!]?$/i,
  outOfMana: /^(?:insufficient mana\b.*|you do not have enough mana\b.*|you don't have enough mana\b.*|not enough mana\b.*|you are low on mana[.!]?|out of mana[.!]?)$/i,
  fizzle: /^your spell fizzles[.!]?$/i,
  stun: /^(?:you are stunned|you have been stunned)[.!]?$/i,
  fear: /^(?:you flee in terror|you are feared|you feel afraid)[.!]?$/i,
  interrupt: /^(?:your (?:spell|casting|song) (?:is|was|has been) interrupted|your casting has been interrupted)[.!]?$/i,
  tooFar: /^(?:your target is too far away.*|your target is out of range.*|target is out of range[.!]?)$/i,
  cantSee: /^you (?:cannot|can't) see your target[.!]?$/i,
  rooted: /^(?:you are rooted|you have been rooted|you become rooted|your feet are rooted)[.!]?$/i
}

const YOU_DIED = /^you have been slain(?: by (.+?))?[.!]?$/i
/** Speaker names cannot contain a comma, matching parse.ts, so a quoted tell inside chat is not a tell. */
const TELL_LINE = /^([^,\n]+?) tells you, ['"](.*)['"]$/i

export function starterRules(): AlertRule[] {
  return [
    rule({
      id: "starter-charm-break",
      name: "Charm break",
      enabled: true,
      trigger: { type: "charmBreak" },
      action: "both",
      sound: "alarm",
      speech: "Charm broke.",
      volume: 100,
      cooldownSec: 3
    }),
    rule({
      id: "starter-you-died",
      name: "You died",
      enabled: true,
      trigger: { type: "youDied" },
      action: "both",
      sound: "bell",
      speech: "You died. {killer}",
      volume: 100,
      cooldownSec: 8
    }),
    rule({
      id: "starter-tell",
      name: "Tell received",
      enabled: false,
      trigger: { type: "tell" },
      action: "speech",
      sound: "chime",
      speech: "Tell from {from}. {message}",
      volume: 80,
      cooldownSec: 2
    }),
    rule({
      id: "starter-buff-fade",
      name: "Buff faded",
      enabled: false,
      trigger: { type: "buffFaded", spell: "" },
      action: "speech",
      sound: "click",
      speech: "{spell} faded.",
      volume: 70,
      cooldownSec: 4
    }),
    rule({
      id: "starter-named",
      name: "Named or raid target slain",
      enabled: false,
      trigger: { type: "namedSlain" },
      action: "both",
      sound: "chime",
      speech: "{victim} is down.",
      volume: 90,
      cooldownSec: 5
    }),
    rule({
      id: "starter-low-health",
      name: "Low health",
      enabled: false,
      trigger: { type: "common", code: "lowHealth" },
      action: "both",
      sound: "alarm",
      speech: "Health is low.",
      volume: 100,
      cooldownSec: 12
    }),
    rule({
      id: "starter-out-of-mana",
      name: "Out of mana",
      enabled: false,
      trigger: { type: "common", code: "outOfMana" },
      action: "speech",
      sound: "click",
      speech: "Out of mana.",
      volume: 60,
      cooldownSec: 8
    }),
    rule({
      id: "starter-fizzle",
      name: "Spell fizzle",
      enabled: false,
      trigger: { type: "common", code: "fizzle" },
      action: "sound",
      sound: "click",
      speech: "Spell fizzled.",
      volume: 50,
      cooldownSec: 3
    }),
    ...debuffStarterRules(),
    ...spawnStarterRules()
  ]
}

export function spawnStarterRules(): AlertRule[] {
  return [
    rule({
      id: "starter-spawn-soon",
      name: "Mob about to respawn",
      enabled: true,
      trigger: { type: "spawnSoon" },
      action: "both",
      sound: "bell",
      speech: "{mob} can respawn in {time}.",
      volume: 90,
      cooldownSec: 0
    })
  ]
}

/** No cooldown: two mobs waking in the same second are two alerts. */
export function debuffStarterRules(): AlertRule[] {
  return [
    rule({
      id: "starter-mez-break",
      name: "Mez broke",
      enabled: true,
      trigger: { type: "debuffBreak", scope: "mez" },
      action: "both",
      sound: "alarm",
      speech: "Mez broke on {target}.",
      volume: 100,
      cooldownSec: 0
    }),
    rule({
      id: "starter-mez-warn",
      name: "Mez wearing off",
      enabled: true,
      trigger: { type: "debuffWarn", scope: "mez" },
      action: "both",
      sound: "bell",
      speech: "{spell} on {target} ends in {seconds} seconds.",
      volume: 90,
      cooldownSec: 0
    }),
    rule({
      id: "starter-root-break",
      name: "Root broke",
      enabled: false,
      trigger: { type: "debuffBreak", scope: "root" },
      action: "both",
      sound: "alarm",
      speech: "Root broke on {target}.",
      volume: 90,
      cooldownSec: 0
    }),
    rule({
      id: "starter-slow-warn",
      name: "Slow wearing off",
      enabled: false,
      trigger: { type: "debuffWarn", scope: "slow" },
      action: "speech",
      sound: "click",
      speech: "Slow on {target} ends in {seconds} seconds.",
      volume: 80,
      cooldownSec: 0
    })
  ]
}

export function blankRule(): AlertRule {
  return rule({
    id: newId(),
    name: "New alert",
    enabled: false,
    trigger: { type: "regex", pattern: "" },
    action: "both",
    sound: "chime",
    speech: "Log match. {1}",
    volume: 80,
    cooldownSec: 5
  })
}

/** The event-log button and the `lorekeeper:alert-from-line` channel both use this. */
export function stageLineAlert(line: string): AlertRule {
  emitAlertFromLine(line)
  return createAlertFromLine(line)
}

/**
 * Draft a custom-regex rule from one log line.
 * The timestamp is dropped, regex characters are escaped, and numbers become capture groups.
 */
export function createAlertFromLine(line: string): AlertRule {
  const body = logBody(line)
  let groups = 0
  const pattern = !body.trim()
    ? ""
    : `^${escapeRegExp(body).replace(/\d{1,3}(?:,\d{3})+|\d+/g, () => {
        groups += 1
        return "([\\d,]+)"
      })}$`
  const speech = groups > 0 ? "Log match. {1}" : "Log match."
  const short = body.length > 42 ? `${body.slice(0, 42)}…` : body
  return rule({
    id: newId(),
    name: short ? `Line: ${short}` : "Custom line",
    enabled: true,
    trigger: { type: "regex", pattern },
    action: "both",
    sound: "chime",
    speech,
    volume: 80,
    cooldownSec: 5
  })
}

export function logBody(line: string): string {
  const trimmed = line.trim()
  const stamped = trimmed.match(/^\[[^\]]+\]\s*(.*)$/)
  return (stamped ? stamped[1] : trimmed).trim()
}

export function describeTrigger(rule: AlertRule): string {
  const trigger = rule.trigger
  switch (trigger.type) {
    case "charmBreak":
      return "Charm break"
    case "buffFaded":
      return trigger.spell ? `Buff faded: ${trigger.spell}` : "Any known buff faded"
    case "namedSlain":
      return "Raid target or named slain"
    case "tell":
      return "Tell received"
    case "youDied":
      return "You died"
    case "common":
      return COMMON_LINES.find((row) => row.code === trigger.code)?.label || "Common line"
    case "regex":
      return "Custom log line"
    case "debuffBreak":
      return `Debuff broke early: ${scopeLabel(trigger.scope)}`
    case "debuffWarn":
      return `Debuff wearing off: ${scopeLabel(trigger.scope)}`
    case "spawnSoon":
      return "Tracked mob about to respawn"
  }
}

function scopeLabel(scope: DebuffScope): string {
  return DEBUFF_SCOPES.find((row) => row.id === scope)?.label ?? scope
}

export function ruleBlurb(rule: AlertRule): string {
  const on = rule.enabled ? "on" : "off"
  const act = rule.action === "both" ? "sound and speech" : rule.action === "sound" ? "sound" : "speech"
  return `${describeTrigger(rule)} · ${on} · ${act} · ${rule.volume}% · ${rule.cooldownSec}s cooldown`
}

export function fillTemplate(template: string, caps: Record<string, string>): string {
  const text = template.replace(/\{([A-Za-z0-9_]+)\}/g, (_all, key: string) => caps[key] ?? "")
  return text.replace(/[ \t]{2,}/g, " ").replace(/\s+([,.!])/g, "$1").trim()
}

export function effectiveVolume(ruleVolume: number, masterVolume: number): number {
  const rule = clampVolume(ruleVolume) / 100
  const master = clampVolume(masterVolume) / 100
  return Math.round(rule * master * 1000) / 1000
}

export function evaluateAlerts(rules: AlertRule[], ctx: AlertContext): AlertPlay[] {
  const plays: AlertPlay[] = []
  for (const candidate of rules) {
    const rule = coerceRule(candidate)
    if (!rule || !rule.enabled) continue
    if (!cooldownOpen(ctx.lastFired.get(rule.id), rule.cooldownSec, ctx.now)) continue
    const caps = matchRule(rule, ctx)
    if (!caps) continue
    plays.push({
      ruleId: rule.id,
      name: rule.name,
      action: rule.action,
      sound: rule.sound,
      speech: fillTemplate(rule.speech, caps),
      volume: effectiveVolume(rule.volume, ctx.masterVolume),
      voice: rule.voice,
      rate: rule.rate
    })
  }
  return plays
}

export function previewRuleImport(existing: AlertRule[], incoming: AlertRule[]): { add: AlertRule[]; skip: AlertRule[] } {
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

/** Append rules whose ids are new. Existing rules are left untouched, and nothing is removed. */
export function applyRuleImport(existing: AlertRule[], incoming: AlertRule[]): AlertRule[] {
  const { add } = previewRuleImport(existing, incoming)
  return existing.concat(add)
}

export function coerceRule(input: unknown): AlertRule | null {
  if (!input || typeof input !== "object") return null
  const row = input as Record<string, unknown>
  const id = typeof row.id === "string" ? row.id : ""
  const name = typeof row.name === "string" ? row.name.trim() : ""
  const trigger = coerceTrigger(row.trigger)
  const action = row.action === "sound" || row.action === "speech" || row.action === "both" ? row.action : null
  const sound = SOUND_LIST.some((item) => item.id === row.sound) ? (row.sound as AlertSoundId) : null
  const speech = typeof row.speech === "string" ? row.speech : null
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)) return null
  if (!name || name.length > 80) return null
  if (!trigger || !action || !sound || speech == null || speech.length > 240) return null
  if (typeof row.enabled !== "boolean") return null
  if (!isUnit(row.volume) || !isCooldown(row.cooldownSec)) return null
  return rule({
    id,
    name,
    enabled: row.enabled,
    trigger,
    action,
    sound,
    speech,
    volume: Math.round(row.volume),
    cooldownSec: Math.round(row.cooldownSec),
    voice: sanitizeVoiceName(row.voice),
    rate: typeof row.rate === "number" && Number.isFinite(row.rate) ? clampSpeechRate(row.rate) : null
  })
}

export function coerceRulesStrict(input: unknown): AlertRule[] | null {
  if (!Array.isArray(input)) return null
  const out: AlertRule[] = []
  for (const row of input) {
    const rule = coerceRule(row)
    if (!rule) return null
    out.push(rule)
  }
  return out
}

export function sanitizeRules(input: unknown): AlertRule[] | null {
  if (!Array.isArray(input)) return null
  const out: AlertRule[] = []
  const ids = new Set<string>()
  let invalid = 0
  for (const row of input) {
    const rule = coerceRule(row)
    if (!rule || ids.has(rule.id)) {
      invalid += 1
      continue
    }
    ids.add(rule.id)
    out.push(rule)
  }
  if (!out.length && invalid > 0) return null
  return out
}

export function defaultLook(): OverlayLook {
  return { opacity: 1, compact: false }
}

export function sanitizeLook(input: unknown): OverlayLook {
  const row = input && typeof input === "object" ? (input as Record<string, unknown>) : {}
  const opacity = typeof row.opacity === "number" && Number.isFinite(row.opacity) ? row.opacity : 1
  return {
    opacity: Math.round(Math.max(0.35, Math.min(1, opacity)) * 100) / 100,
    compact: row.compact === true
  }
}

export function clampVolume(value: unknown, fallback = 80): number {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN
  if (!Number.isFinite(n)) return fallback
  return Math.max(0, Math.min(100, Math.round(n)))
}

export function isCommonCode(value: unknown): value is CommonCode {
  return COMMON_LINES.some((row) => row.code === value)
}

function matchRule(rule: AlertRule, ctx: AlertContext): Record<string, string> | null {
  const extra = triggerCaps(rule.trigger, ctx)
  if (!extra) return null
  return { "0": ctx.body, line: ctx.body, ...extra }
}

function triggerCaps(trigger: AlertTrigger, ctx: AlertContext): Record<string, string> | null {
  switch (trigger.type) {
    case "charmBreak": {
      if (ctx.event?.kind !== "charmBreak") return null
      return {
        pet: ctx.event.pet || "",
        spell: ctx.event.spell || "",
        target: ctx.event.pet || ""
      }
    }
    case "buffFaded": {
      const found = matchingBuff(trigger.spell, ctx)
      if (!found) return null
      return { spell: found, "1": found }
    }
    case "namedSlain": {
      if (ctx.event?.kind !== "death") return null
      if (isYou(ctx.event.victim)) return null
      if (!isRaidOrNamed(ctx.event.victim, ctx.zoneKind)) return null
      const named = namedMatch(ctx.event.victim)
      return {
        victim: ctx.event.victim,
        killer: ctx.event.killer,
        mob: named?.name || ctx.event.victim,
        role: named?.role || (ctx.zoneKind === "raid" ? "Raid" : "Named"),
        "1": ctx.event.victim
      }
    }
    case "tell": {
      if (ctx.suppressTell) return null
      if (ctx.event?.kind === "tell") {
        if (ctx.event.direction === "out") return null
        return { from: ctx.event.from, message: ctx.event.message, "1": ctx.event.from, "2": ctx.event.message }
      }
      if (ctx.event) return null
      const told = TELL_LINE.exec(ctx.body)
      if (!told) return null
      return { from: told[1], message: told[2], "1": told[1], "2": told[2] }
    }
    case "youDied": {
      if (ctx.event?.kind === "death" && isYou(ctx.event.victim)) {
        return { killer: ctx.event.killer, victim: "You", "1": ctx.event.killer }
      }
      if (ctx.event && ctx.event.kind !== "death") return null
      const died = YOU_DIED.exec(ctx.body)
      if (!died) return null
      const killer = (died[1] || "").replace(/[.!]+$/, "")
      return { killer, victim: "You", "1": killer }
    }
    case "common": {
      if (!COMMON_PATTERNS[trigger.code].test(ctx.body)) return null
      return { text: ctx.body }
    }
    case "regex": {
      if (!trigger.pattern.trim()) return null
      const re = compile(trigger.pattern)
      if (!re) return null
      const found = re.exec(ctx.body.slice(0, 500))
      if (!found) return null
      const caps: Record<string, string> = {}
      found.forEach((group, index) => {
        if (index > 0 && group != null) caps[String(index)] = group
      })
      if (found.groups) {
        for (const [key, value] of Object.entries(found.groups)) {
          if (value != null && /^[A-Za-z0-9_]+$/.test(key)) caps[key] = value
        }
      }
      return caps
    }
    case "debuffBreak":
    case "debuffWarn": {
      const debuff = ctx.debuff
      if (!debuff || debuff.phase !== (trigger.type === "debuffBreak" ? "break" : "warn")) return null
      if (!scopeHas(trigger.scope, debuff.kind)) return null
      return {
        target: debuff.target,
        spell: debuff.spell,
        kind: debuffKindLabel(debuff.kind),
        seconds: String(debuff.seconds),
        by: debuff.by || "",
        "1": debuff.target
      }
    }
    case "spawnSoon": {
      const { spawn } = ctx
      if (!spawn) return null
      return {
        mob: spawn.mob,
        target: spawn.mob,
        zone: spawn.zone,
        seconds: String(spawn.seconds),
        time: spokenTime(spawn.seconds),
        named: spawn.placeholderFor.join(" or "),
        "1": spawn.mob
      }
    }
  }
}

/** "45 seconds", "2 minutes". Rounded, because it is read aloud. */
export function spokenTime(seconds: number): string {
  if (seconds < 90) return `${seconds} ${seconds === 1 ? "second" : "seconds"}`
  return `${Math.round(seconds / 60)} minutes`
}

function matchingBuff(wanted: string, ctx: AlertContext): string | null {
  const names: string[] = []
  if (ctx.event?.kind === "worn") names.push(ctx.event.base || ctx.event.spell)
  for (const name of ctx.fadedBuffs) {
    if (!names.some((have) => spellKey(have) === spellKey(name))) names.push(name)
  }
  if (wanted.trim()) {
    return names.find((name) => spellKey(name) === spellKey(wanted)) ?? null
  }
  return (
    names.find((name) => ctx.fadedBuffs.some((fade) => spellKey(fade) === spellKey(name)) || ctx.knownBuffs.has(spellKey(name))) ??
    null
  )
}

function isRaidOrNamed(victim: string, zoneKind: string | null): boolean {
  if (namedMatch(victim)) return true
  if (zoneKind !== "raid") return false
  if (isYou(victim)) return false
  if (/^(a|an)\s/i.test(victim.trim())) return false
  return victim.trim().length > 2
}

function isYou(name: string): boolean {
  return /^you$/i.test(name.trim())
}

function cooldownOpen(lastAt: number | undefined, cooldownSec: number, now: number): boolean {
  if (lastAt == null) return true
  if (cooldownSec <= 0) return true
  return now - lastAt >= cooldownSec * 1000
}

function coerceTrigger(input: unknown): AlertTrigger | null {
  if (!input || typeof input !== "object") return null
  const row = input as Record<string, unknown>
  switch (row.type) {
    case "charmBreak":
    case "namedSlain":
    case "tell":
    case "youDied":
    case "spawnSoon":
      return { type: row.type }
    case "buffFaded": {
      if (typeof row.spell !== "string" || row.spell.length > 80) return null
      return { type: "buffFaded", spell: row.spell.trim() }
    }
    case "common":
      if (!isCommonCode(row.code)) return null
      return { type: "common", code: row.code }
    case "regex": {
      if (typeof row.pattern !== "string" || row.pattern.length > 240 || !row.pattern.trim()) return null
      if (!compile(row.pattern)) return null
      return { type: "regex", pattern: row.pattern }
    }
    case "debuffBreak":
    case "debuffWarn":
      if (!isDebuffScope(row.scope)) return null
      return { type: row.type, scope: row.scope }
    default:
      return null
  }
}

const compiledPatterns = new Map<string, RegExp | null>()
const COMPILED_CAP = 64

/** Compiled once per pattern. Alert checks run on every log line. */
export function compileAlertPattern(pattern: string): RegExp | null {
  if (compiledPatterns.has(pattern)) return compiledPatterns.get(pattern) ?? null
  let compiled: RegExp | null = null
  if (pattern && pattern.length <= 240) {
    try {
      compiled = new RegExp(pattern, "i")
    } catch {
      compiled = null
    }
  }
  if (compiledPatterns.size >= COMPILED_CAP) {
    const oldest = compiledPatterns.keys().next().value
    if (oldest !== undefined) compiledPatterns.delete(oldest)
  }
  compiledPatterns.set(pattern, compiled)
  return compiled
}

function compile(pattern: string): RegExp | null {
  return compileAlertPattern(pattern)
}

function rule(input: Omit<AlertRule, "voice" | "rate"> & { voice?: string | null; rate?: number | null }): AlertRule {
  return {
    ...input,
    voice: sanitizeVoiceName(input.voice),
    rate: typeof input.rate === "number" && Number.isFinite(input.rate) ? clampSpeechRate(input.rate) : null,
    trigger: { ...input.trigger }
  }
}

function newId(): string {
  return `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

function isUnit(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100
}

function isCooldown(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 600
}
