import { UNKNOWN_CASTER, type LogEvent } from "./parse"
import { charmBreakFromWorn } from "./charm"
import type { FightEdits } from "./fightEdits"
import type { FightSummary } from "./fold"

/**
 * Saved fight edits name a fight by its start and opener. Version 1.1.11 and older drew some fights
 * longer than Session does now, so one saved key can cover several fights. This finds where those old
 * fights ran, so the edits can move to the fights that replaced them.
 *
 * It only runs while a character still has edits saved by an old version. FIGHT_RULES marks a
 * settings file whose edits are already named, or being renamed, by the current rules.
 */
export const FIGHT_RULES = 2

/** One fight as the old version drew it. */
export interface OldFight {
  key: string
  start: number
  end: number
}

const QUIET_MS = 12000
const LOOKBACK_MS = 5000
const keyOf = (name: string) => name.trim().toLowerCase()
const isYou = (name: string) => /^(you|your|yourself)$/i.test(name.trim())

/** The only miss lines the old version read. It skipped `but misses!` and any swing with a tag such as `(Flurry)`. */
const OLD_MISS = /^You try to [a-z]+ .+?, but |^.+? tries to [a-z]+ .+?, but .+? (?:dodges|parries|ripostes|blocks|misses|dodge|parry|riposte|block|miss)!$/

interface Open extends OldFight {
  opener: string
  /** Name to dead. */
  targets: Map<string, boolean>
}

type Damage = Extract<LogEvent, { kind: "damage" }>

/** The fight boundaries of 1.1.11, replayed. Every rule here is the old one on purpose, mistakes included. */
export class OldFights {
  readonly fights: OldFight[] = []
  private open: Open | null = null
  /** Any mob that ever called you Master stayed your pet for good. */
  private pets = new Set<string>()
  private charmed = new Set<string>()
  private recent: { ev: Damage; inFight: boolean }[] = []

  constructor(
    /** You, your character's name, or a pet Session knows is yours. */
    private readonly yours: (name: string) => boolean,
    private readonly self: (name: string) => boolean,
    private readonly older: boolean
  ) {}

  note(ev: LogEvent) {
    if (ev.kind === "login" || ev.kind === "zone") {
      this.open = null
      this.charmed.clear()
    } else if (ev.kind === "damage") this.damage(ev)
    else if (ev.kind === "miss") {
      if (!OLD_MISS.test(ev.raw)) return
      const fight = this.reach(ev.t, ev.target, this.friendly(ev.source))
      if (fight) fight.end = ev.t
    } else if (ev.kind === "resist") {
      const yours = this.you(ev.target)
      if (yours) this.reach(ev.t, ev.source, true)
      if (this.open && ev.t - this.open.end <= QUIET_MS) this.open.end = ev.t
    } else if (ev.kind === "death") {
      const k = keyOf(ev.victim)
      if (this.open?.targets.has(k)) this.open.targets.set(k, true)
      if (this.you(ev.victim)) {
        this.open = null
        this.charmed.clear()
      } else this.charmed.delete(k)
    } else if (ev.kind === "pet") {
      if (ev.via === "tell" || this.you(ev.owner || "")) this.claim(keyOf(ev.name), ev.t)
    } else if (ev.kind === "charm") {
      const k = keyOf(ev.name)
      this.charmed.add(k)
      this.open?.targets.delete(k)
      const fight = this.older ? null : this.reach(ev.t, null, true)
      if (fight) fight.end = ev.t
    } else if (ev.kind === "charmBreak") this.breakCharm(ev.name)
    else if (ev.kind === "worn") {
      const broken = charmBreakFromWorn(ev.spell, ev.target)
      if (broken) this.breakCharm(broken.name)
    }
  }

  private you(name: string): boolean {
    return isYou(name) || this.self(name)
  }

  private pet(name: string): boolean {
    const k = keyOf(name)
    return this.pets.has(k) || this.charmed.has(k) || (!this.you(name) && this.yours(name))
  }

  private friendly(name: string): boolean {
    // A tick with no caster used to count as yours.
    return name === UNKNOWN_CASTER || this.you(name) || this.pet(name)
  }

  private breakCharm(name: string | null) {
    if (name) this.charmed.delete(keyOf(name))
    else this.charmed.clear()
  }

  private damage(ev: Damage) {
    if (this.you(ev.source) && this.you(ev.target)) return
    // `frenzies on a rat` used to name the target "on a rat".
    const target = / frenzies on /.test(ev.raw) ? `on ${ev.target}` : ev.target
    const friendly = this.friendly(ev.source)
    const incoming = this.you(target) || this.pet(target)
    const fight = this.reach(ev.t, incoming ? null : target, friendly !== incoming)
    if (fight) this.hit(fight, ev.t, friendly ? target : null)
    this.recent = this.recent.filter((row) => row.ev.t >= ev.t - LOOKBACK_MS)
    this.recent.push({ ev, inFight: fight !== null })
  }

  private hit(fight: Open, t: number, target: string | null) {
    fight.end = t
    if (target === null) return
    const k = keyOf(target)
    if (!this.charmed.has(k) && !fight.targets.has(k)) fight.targets.set(k, false)
  }

  /** A new pet took credit for its last few seconds, which could start a fight. */
  private claim(k: string, t: number) {
    this.pets.add(k)
    for (const row of this.recent) {
      if (row.inFight || row.ev.t < t - LOOKBACK_MS || keyOf(row.ev.source) !== k) continue
      const fight = this.reach(row.ev.t, row.ev.target, true)
      if (fight) this.hit(fight, row.ev.t, row.ev.target)
      row.inFight = true
    }
  }

  private reach(t: number, target: string | null, opens: boolean): Open | null {
    if (this.open && t - this.open.end > QUIET_MS) this.open = null
    if (opens && this.open && this.open.targets.size && [...this.open.targets.values()].every(Boolean)) this.open = null
    if (!opens) return this.open && target && this.open.targets.has(keyOf(target)) ? this.open : null
    if (!this.open) {
      const opener = target ? keyOf(target) : ""
      this.open = { key: `${t}|${opener}`, start: t, end: t, opener, targets: new Map() }
      this.fights.push(this.open)
    }
    return this.open
  }
}

/** The old fight each current fight mostly ran in. Both lists are oldest first. */
function replacedBy(old: readonly OldFight[], fights: readonly FightSummary[]): Map<OldFight, string[]> {
  const out = new Map<OldFight, string[]>()
  let from = 0
  for (const fight of fights) {
    while (from < old.length && old[from].end < fight.start) from++
    let best: OldFight | null = null
    let most = -1
    for (let i = from; i < old.length && old[i].start <= fight.end; i++) {
      const shared = Math.min(old[i].end, fight.end) - Math.max(old[i].start, fight.start)
      if (shared > most || (shared === most && (old[i].key === fight.key || fight.key.startsWith(`${old[i].key}|`)))) {
        best = old[i]
        most = shared
      }
    }
    if (!best) continue
    const keys = out.get(best)
    if (keys) keys.push(fight.key)
    else out.set(best, [fight.key])
  }
  return out
}

/**
 * Move edits saved by an old version onto the fights that replaced theirs. A key whose fight is not in
 * this part of the log stays marked, so it can still move when older history loads.
 */
export function moveOldEdits(edits: FightEdits, old: readonly OldFight[], fights: readonly FightSummary[]): FightEdits {
  if (!edits.old?.length) return edits
  const byKey = new Map(old.map((fight) => [fight.key, fight]))
  const byStart = new Map(old.map((fight) => [fight.start, fight]))
  const replaced = replacedBy(old, fights)
  const moved = new Map<string, string[]>()
  for (const key of edits.old) {
    const fight = byKey.get(key) ?? byStart.get(Number(key.split("|")[0]))
    if (fight) moved.set(key, replaced.get(fight) ?? [key])
  }
  if (!moved.size) return edits
  const move = (keys: readonly string[]) => [...new Set(keys.flatMap((key) => moved.get(key) ?? [key]))]
  return {
    hidden: move(edits.hidden),
    merged: edits.merged.map((group) => ({ n: group.n, keys: move(group.keys) })),
    old: edits.old.filter((key) => !moved.has(key))
  }
}

type Row = Record<string, unknown>
const row = (value: unknown): Row => value && typeof value === "object" && !Array.isArray(value) ? value as Row : {}
const list = (value: unknown): unknown[] => Array.isArray(value) ? value : []

/** Mark every saved edit in an old settings file as still named by the old rules. Edits `raw` in place. */
export function markOldEdits(raw: Row) {
  if (raw.fightRules === FIGHT_RULES) return
  raw.fightRules = FIGHT_RULES
  for (const owner of [raw, ...Object.values(row(raw.characters)).map(row)]) {
    const edits = row(owner.fightEdits)
    const keys = [...list(edits.hidden), ...list(edits.merged).flatMap((group) => list(row(group).keys))]
    if (keys.length) edits.old = keys
  }
}
