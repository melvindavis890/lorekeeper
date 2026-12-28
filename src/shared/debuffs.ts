import { durationSeconds } from "./loadout"
import type { LogEvent } from "./parse"
import { formatRanked, spellKey, splitRank } from "./text"

/**
 * Timers for the debuffs you put on mobs, from log lines alone.
 *
 * "You begin casting X." never names a target. The target comes from the line
 * that says the spell landed, matched against the spells you have in the air,
 * or from your own damage line. A cast that never lands never starts a timer.
 *
 * The log has no mob ids, so two mobs of the same name share a row.
 */

export type DebuffKind = "mez" | "root" | "slow" | "snare" | "resist" | "dot"
/** What an alert rule listens for. `cc` is mez and root together. */
export type DebuffScope = DebuffKind | "cc" | "any"

export const DEBUFF_SCOPES: readonly { id: DebuffScope; label: string }[] = [
  { id: "any", label: "Any debuff" },
  { id: "cc", label: "Mez or root" },
  { id: "mez", label: "Mez" },
  { id: "root", label: "Root" },
  { id: "slow", label: "Slow" },
  { id: "snare", label: "Snare" },
  { id: "resist", label: "Tash, malo, and other resist debuffs" },
  { id: "dot", label: "DoT" }
]

const KIND_LABEL: Record<DebuffKind, string> = {
  mez: "Mez",
  root: "Root",
  slow: "Slow",
  snare: "Snare",
  resist: "Resist",
  dot: "DoT"
}

export interface DebuffSpell {
  key: string
  name: string
  kind: DebuffKind
  /** Wiki duration at rank 0. */
  seconds: number
  /** Can land on several mobs with one cast. */
  area: boolean
  castSec: number
  lands: RegExp | null
}

export type DebuffCatalog = Map<string, DebuffSpell>

interface SpellRow {
  name: string
  type?: string | null
  target?: string | null
  effects?: string | null
  duration?: string | null
  spell_type?: string | null
  is_buff?: boolean
}

export interface DebuffDuration {
  seconds: number
  /** True when the number is a formula or a base value, not timed from a log. */
  estimated: boolean
}

export interface DebuffNotice {
  phase: "break" | "warn"
  kind: DebuffKind
  spell: string
  target: string
  /** Seconds left when it fired. */
  seconds: number
  /** Who woke the mob, when the log says. */
  by?: string
}

export interface DebuffTimerView {
  name: string
  kind: DebuffKind
  /** Mez, Root, Slow, Snare, Tash, Malo, Resist, or DoT. */
  label: string
  remaining: number
  /** Same-named mobs under this spell from one area cast. */
  count: number
  warn: boolean
  overdue: boolean
  estimated: boolean
}

export interface DebuffTargetView {
  target: string
  timers: DebuffTimerView[]
}

/** One application on one mob. */
interface Mark {
  start: number
  cast: number
  /** Start of the application this one replaced. A wear-off on that schedule belongs to a second mob. */
  prior: number | null
  /** The landing was not seen, so the start is a guess. */
  guessed: boolean
}

interface Row {
  target: string
  targetKey: string
  spell: DebuffSpell
  rank: number | null
  marks: Mark[]
  /** Cast whose warning has already been given. */
  warned: number
}

interface Pending {
  id: number
  spell: DebuffSpell
  rank: number | null
  from: number
  /** Full cast time, before any focus. */
  done: number
  until: number
  via: "line" | "hit" | null
}

interface Ended {
  t: number
  start: number
  died: boolean
}

const DEFAULT_CAST_SEC = 3.5
/** Log lag, on top of the cast time. */
const LAND_SLACK_MS = 4000
/** An area spell writes all of its landing lines at once. */
const AREA_SPREAD_MS = 2000
const TICK_MS = 6000
/** How long a timer that ran out stays on screen waiting for its wear-off line. */
const OVERDUE_MS = 30_000
/** A row this many times past its duration is not coming back. */
const STALE_RATIO = 2.5

const INTERRUPTED = /^your (?:(.+?) )?(?:spell|casting|song) (?:fizzles|(?:is|was|has been) interrupted)[.!]?$/i
/** UNVERIFIED on Legends. The sample logs have no mez. A break also shows as an early "worn off" line. */
const AWAKENED = /^(.+?) has been awakened by (.+?)[.!]?$/
/** UNVERIFIED on Legends. "You have slain" and "has been slain by" are the confirmed death lines. */
const DIED = /^(.+?) (?:has )?died[.!]?$/

export function isCrowdControl(kind: DebuffKind): boolean {
  return kind === "mez" || kind === "root"
}

export function scopeHas(scope: DebuffScope, kind: DebuffKind): boolean {
  return scope === "any" || scope === kind || (scope === "cc" && isCrowdControl(kind))
}

export function isDebuffScope(value: unknown): value is DebuffScope {
  return DEBUFF_SCOPES.some((row) => row.id === value)
}

export function debuffKindLabel(kind: DebuffKind): string {
  return KIND_LABEL[kind]
}

export function debuffKind(spell: SpellRow): DebuffKind | null {
  if (spell.is_buff || /heal|buff|haste/i.test(spell.spell_type || "")) return null
  const type = spell.type || ""
  const effects = spell.effects || ""
  if (type === "Charm") return null
  if (type === "Enthrall") return "mez"
  if (type === "Root") return "root"
  if (type === "Slow") return "slow"
  if (/^Snare/.test(type)) return "snare"
  if (/DoT$|^Duration Tap$/.test(type)) return "dot"
  if (/Decrease \w+ Resist/.test(effects) && type === "Resist Debuffs") return "resist"
  if (/Decrease Hitpoints by [^;]*per tick/.test(effects)) return "dot"
  if (/Decrease Attack Speed/.test(effects)) return "slow"
  return null
}

/** spells.json says what a spell is and how long it lasts. debuffs.json says how it looks when it lands. */
export function debuffCatalog(spells: readonly SpellRow[], landings: unknown): DebuffCatalog {
  const lines = new Map<string, { lands: RegExp | null; castSec: number }>()
  const rows = landings && typeof landings === "object" ? (landings as { spells?: unknown }).spells : null
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row || typeof row.spell !== "string") continue
    lines.set(spellKey(row.spell), {
      lands: typeof row.lands_on_other === "string" ? landingPattern(row.lands_on_other) : null,
      castSec: typeof row.cast_time_s === "number" ? row.cast_time_s : DEFAULT_CAST_SEC
    })
  }
  const catalog: DebuffCatalog = new Map()
  for (const spell of spells) {
    const key = spellKey(spell.name)
    if (catalog.has(key)) continue
    const kind = debuffKind(spell)
    const seconds = durationSeconds(spell.duration || undefined)
    if (!kind || !seconds || seconds > 4 * 3600) continue
    const line = lines.get(key)
    catalog.set(key, {
      key,
      name: spell.name,
      kind,
      seconds,
      area: /\bAE\b/.test(spell.target || ""),
      castSec: line?.castSec ?? DEFAULT_CAST_SEC,
      lands: line?.lands ?? null
    })
  }
  return catalog
}

/** The wiki writes "their chest". The game picks a pronoun. */
function landingPattern(tail: string): RegExp {
  const text = tail
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    .replace(/^'s/, "['`]s")
    .replace(/\btheir\b/g, "(?:their|his|her|its)")
    .replace(/\bthem\b/g, "(?:them|him|her|it)")
    .replace(/(?:\\\.|!)+$/, "")
  return new RegExp(`^([^"]{1,60}?)${text}[.!]?$`, "i")
}

/** Warn at the usual lead time, or a quarter of the timer when the debuff is short. */
export function debuffWarnAt(duration: number, warnSec: number): number {
  return Math.min(warnSec, Math.max(3, duration / 4))
}

export class DebuffTracker {
  private rows: Row[] = []
  private pending: Pending[] = []
  private ended = new Map<string, Ended>()
  private casts = 0

  constructor(
    private catalog: DebuffCatalog,
    private duration: (spell: DebuffSpell, rank: number | null) => DebuffDuration,
    private learn: (name: string, rank: number | null, seconds: number, id: string) => void = () => undefined
  ) {}

  /** A refreshed spell file. Timers that are running keep running. */
  setCatalog(catalog: DebuffCatalog) {
    this.catalog = catalog
  }

  clear() {
    this.rows = []
    this.pending = []
    this.ended.clear()
  }

  /** One log line. `ev` is null when the parser has no name for it. Returns a debuff that just broke. */
  note(ev: LogEvent | null, body: string, t: number): DebuffNotice | null {
    switch (ev?.kind) {
      case "zone":
      case "login":
        this.clear()
        return null
      case "cast":
        if (isYou(ev.source)) this.onCast(ev.spell, t)
        return null
      case "death":
        this.onDeath(ev.victim, t)
        return null
      case "resist":
        if (isYou(ev.target)) this.onRefused(ev.spell)
        return null
      case "buff-blocked":
        this.onRefused(ev.spell)
        return null
      case "buff-overwritten":
        this.onOverwritten(ev.spell, ev.target, t)
        return null
      case "worn":
        return ev.target ? this.onWorn(ev.spell, ev.target, t) : null
      case "damage":
        if (isYou(ev.source) && !isYou(ev.target)) this.onDamage(ev, t)
        return null
      case "tell":
      case "player-seen":
      case "pet":
        return null
    }
    if (this.onLandingLine(body, t)) return null
    if (ev) return null
    const cut = this.pending.length ? INTERRUPTED.exec(body) : null
    if (cut) {
      this.onInterrupted(cut[1])
      return null
    }
    if (!this.rows.length) return null
    const woke = AWAKENED.exec(body)
    if (woke) return this.onAwakened(woke[1], woke[2], t)
    const died = DIED.exec(body)
    if (died && !isYou(died[1])) this.onDeath(died[1], t)
    return null
  }

  /** Timers about to run out, once per landing. */
  due(now: number, warnSec: number): DebuffNotice[] {
    const out: DebuffNotice[] = []
    for (const row of this.rows) {
      const mark = oldest(row)
      if (row.warned === mark.cast) continue
      const { seconds } = this.duration(row.spell, row.rank)
      const left = seconds - (now - mark.start) / 1000
      if (left <= 0 || left > debuffWarnAt(seconds, warnSec)) continue
      row.warned = mark.cast
      out.push(notice("warn", row, left))
    }
    return out
  }

  /** Mobs with something running, the next to run out first. */
  view(now: number, warnSec: number): DebuffTargetView[] {
    const mobs = new Map<string, DebuffTargetView>()
    for (const row of this.rows) {
      const { seconds, estimated } = this.duration(row.spell, row.rank)
      const mark = oldest(row)
      const left = seconds - (now - mark.start) / 1000
      if (left * 1000 < -OVERDUE_MS) continue
      const mob = mobs.get(row.targetKey) || { target: row.target, timers: [] }
      mob.timers.push({
        name: formatRanked(row.spell.name, row.rank),
        kind: row.spell.kind,
        label: labelFor(row.spell),
        remaining: Math.max(0, Math.round(left)),
        count: row.marks.length,
        warn: left > 0 && left <= debuffWarnAt(seconds, warnSec),
        overdue: left <= 0,
        estimated: estimated || mark.guessed
      })
      mobs.set(row.targetKey, mob)
    }
    const list = [...mobs.values()]
    for (const mob of list) mob.timers.sort((a, b) => a.remaining - b.remaining)
    return list.sort((a, b) => a.timers[0].remaining - b.timers[0].remaining)
  }

  private onCast(name: string, t: number) {
    // A new cast means the last one finished or was cut off. Only its landing line can still be on the way.
    // A proc logs the same line in the middle of a cast, so the cast keeps its own full time either way.
    this.pending = this.pending.filter((row) => row.until >= t)
    for (const row of this.pending) row.until = Math.min(row.until, Math.max(t + AREA_SPREAD_MS, row.done + 1000))
    const ranked = splitRank(name)
    const spell = this.catalog.get(spellKey(ranked.base))
    if (!spell) return
    this.pending.push({
      id: ++this.casts,
      spell,
      rank: ranked.rank,
      // Focus effects and ranks shorten a cast. Nothing lands instantly from a long one.
      from: t + Math.max(0, spell.castSec * 0.4 - 1) * 1000,
      done: t + spell.castSec * 1000,
      until: t + spell.castSec * 1000 + LAND_SLACK_MS,
      via: null
    })
  }

  private onLandingLine(body: string, t: number): boolean {
    for (const cast of this.pending) {
      if (t < cast.from || t > cast.until) continue
      const found = cast.spell.lands?.exec(body)
      if (!found) continue
      this.land(cast, found[1].trim(), t, "line")
      return true
    }
    return false
  }

  private onDamage(ev: Extract<LogEvent, { kind: "damage" }>, t: number) {
    if (ev.lane !== "spell" && ev.lane !== "dot") return
    const ranked = splitRank(ev.ability)
    const key = spellKey(ranked.base)
    const spell = this.catalog.get(key)
    if (!spell) return
    const cast = this.pending.find((row) => row.spell.key === key && t >= row.from && t <= row.until)
    if (ev.lane === "spell") {
      if (cast) this.land(cast, ev.target, t, "hit")
      return
    }
    // "from your X" is a tick of your own DoT.
    if (!/ from your /i.test(ev.raw) || this.find(key, ev.target)) return
    if (cast) {
      this.land(cast, ev.target, t, "hit")
      return
    }
    const end = this.ended.get(endKey(key, ev.target))
    if (end && t - end.t < (end.died ? 1000 : TICK_MS)) return
    const resumed = end?.died && t - end.start < spell.seconds * 1000 * STALE_RATIO
    this.rows.push({
      target: tidyName(ev.target),
      targetKey: targetKey(ev.target),
      spell,
      rank: ranked.rank,
      marks: [{ start: resumed ? end.start : t, cast: ++this.casts, prior: null, guessed: true }],
      warned: 0
    })
  }

  private land(cast: Pending, target: string, t: number, via: "line" | "hit") {
    if (isYou(target)) return
    // An area spell can log a hit and a landing line for the same mob. Count one kind of line.
    if (cast.via && cast.via !== via) return
    if (!cast.via) {
      cast.via = via
      cast.until = Math.min(cast.until, t + AREA_SPREAD_MS)
    }
    if (!cast.spell.area) this.pending.splice(this.pending.indexOf(cast), 1)
    this.dropStale(t)
    const row = this.find(cast.spell.key, target)
    const mark: Mark = { start: t, cast: cast.id, prior: null, guessed: false }
    if (!row) {
      this.rows.push({
        target: tidyName(target),
        targetKey: targetKey(target),
        spell: cast.spell,
        rank: cast.rank,
        marks: [mark],
        warned: 0
      })
      return
    }
    row.rank = cast.rank
    const stale = row.marks.filter((old) => old.cast !== cast.id).sort((a, b) => a.start - b.start)[0]
    if (stale) {
      mark.prior = stale.start
      row.marks.splice(row.marks.indexOf(stale), 1)
    }
    row.marks.push(mark)
  }

  /** The spell in the air was resisted or blocked. An area spell can still land on the rest. */
  private onRefused(name: string) {
    const key = spellKey(name)
    const index = this.pending.findIndex((row) => row.spell.key === key)
    if (index >= 0 && !this.pending[index].spell.area) this.pending.splice(index, 1)
  }

  private onInterrupted(name: string | undefined) {
    const key = name ? spellKey(name) : null
    for (let i = this.pending.length - 1; i >= 0; i--) {
      if (this.pending[i].via) continue
      if (key && this.pending[i].spell.key !== key) continue
      this.pending.splice(i, 1)
      return
    }
  }

  private onOverwritten(name: string, target: string, t: number) {
    const row = this.find(spellKey(name), target)
    if (!row) return
    // Your own refresh can log this about the copy it just replaced.
    if (t - oldest(row).start <= AREA_SPREAD_MS) return
    this.dropMark(row, oldest(row), t, false)
  }

  private onWorn(name: string, target: string, t: number): DebuffNotice | null {
    const row = this.find(spellKey(name), target)
    if (!row) return null
    const mark = oldest(row)
    const { seconds } = this.duration(row.spell, row.rank)
    const elapsed = (t - mark.start) / 1000
    const left = seconds - elapsed
    // This is the copy a refresh just replaced, not the refresh.
    if (mark.prior !== null && elapsed <= 1) return null
    const cc = isCrowdControl(row.spell.kind)
    const slack = cc ? 2 : Math.max(TICK_MS / 1000, seconds * 0.15)
    const early = left > slack
    if (early && mark.prior !== null && Math.abs(seconds - (t - mark.prior) / 1000) <= Math.max(2, seconds * 0.1)) {
      // On schedule for the application this one replaced: that was a second mob of the same name.
      mark.prior = null
      return cc ? notice("break", row, 0) : null
    }
    const single = row.marks.length === 1
    this.dropMark(row, mark, t, false)
    // A rank only adds time, so anything past the rank 0 length ran its course. Mez and root break too often to assume that.
    const full = (cc ? seconds : row.spell.seconds) * 0.95
    if (single && !mark.guessed && elapsed >= full && elapsed <= seconds * 2.2) {
      this.learn(row.spell.name, row.rank, Math.round(elapsed), `${mark.start}:${t}:${row.targetKey}`)
    }
    return early ? notice("break", row, left) : null
  }

  private onAwakened(target: string, by: string, t: number): DebuffNotice | null {
    const key = targetKey(target)
    const row = this.rows.find((item) => item.targetKey === key && item.spell.kind === "mez")
    if (!row) return null
    const mark = oldest(row)
    const left = this.duration(row.spell, row.rank).seconds - (t - mark.start) / 1000
    this.dropMark(row, mark, t, false)
    return { ...notice("break", row, left), by }
  }

  /** One mob of that name is gone. Others hit by the same area spell keep their timer. */
  private onDeath(victim: string, t: number) {
    const key = targetKey(victim)
    for (const row of this.rows.filter((item) => item.targetKey === key)) this.dropMark(row, oldest(row), t, true)
  }

  private dropMark(row: Row, mark: Mark, t: number, died: boolean) {
    row.marks.splice(row.marks.indexOf(mark), 1)
    this.ended.set(`${row.spell.key}|${row.targetKey}`, { t, start: mark.start, died })
    if (!row.marks.length) this.rows.splice(this.rows.indexOf(row), 1)
  }

  private dropStale(t: number) {
    this.rows = this.rows.filter(
      (row) => t - oldest(row).start <= this.duration(row.spell, row.rank).seconds * 1000 * STALE_RATIO + OVERDUE_MS
    )
    for (const [key, end] of this.ended) {
      if (t - end.t > 30 * 60 * 1000) this.ended.delete(key)
    }
  }

  private find(key: string, target: string): Row | undefined {
    const mob = targetKey(target)
    return this.rows.find((row) => row.spell.key === key && row.targetKey === mob)
  }
}

function oldest(row: Row): Mark {
  return row.marks.reduce((a, b) => (b.start < a.start ? b : a))
}

function notice(phase: DebuffNotice["phase"], row: Row, left: number): DebuffNotice {
  return {
    phase,
    kind: row.spell.kind,
    spell: formatRanked(row.spell.name, row.rank),
    target: row.target,
    seconds: Math.max(0, Math.round(left))
  }
}

function labelFor(spell: DebuffSpell): string {
  if (spell.kind === "resist") {
    if (/\bTash/i.test(spell.name)) return "Tash"
    if (/^Mal[ao]/i.test(spell.name)) return "Malo"
  }
  return KIND_LABEL[spell.kind]
}

/** The log capitalizes a mob at the start of a line and not in the middle of one. */
function targetKey(name: string): string {
  return name.trim().toLowerCase().replace(/`/g, "'")
}

function tidyName(name: string): string {
  return name.trim().replace(/^(A|An|The) /, (article) => article.toLowerCase())
}

function endKey(key: string, target: string): string {
  return `${key}|${targetKey(target)}`
}

function isYou(name: string): boolean {
  return /^you(?:r|rself)?$/i.test(name.trim())
}
