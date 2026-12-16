import type { DurationAnswer, DurationBook } from "./buffprocs"
import type { RankIndex } from "./ranks"
import { formatRanked, MAX_SPELL_RANK, spellKey } from "./text"

/** EverQuest Legends Wiki spell extract. Keyed by class so later batches can be appended. */
export interface SpellFile {
  level_cap: { value: number; sources?: string[]; note?: string }
  license_note?: string
  classes_included: string[]
  classes_pending: string[]
  classes: Record<string, ClassSpells>
}

export interface ClassSpells {
  class: string
  source_url: string
  spell_table_url?: string
  has_spell_list: boolean
  counts?: Record<string, number>
  spells: SpellRecord[]
  abilities?: unknown[]
  stances_and_invocations?: string[]
}

export interface SpellRecord {
  name: string
  level: number
  above_current_cap: boolean
  type?: string
  target?: string
  mana?: string
  effects?: string
  duration?: string
  is_buff: boolean
  source_url?: string
  verified?: boolean
  spell_id?: number
  spell_page_url?: string
  description?: string
  buff?: BuffRecord
}

export interface BuffRecord {
  name: string
  class?: string
  level: number
  duration: string
  target: string
  target_type?: string
  category: string
  effect_summary?: string
  stacking_groups: string[]
  stacking_listed_bonus?: Record<string, string>
  self_only_per_buff_lines?: boolean
  stacking_status?: string
  above_current_cap?: boolean
  log_messages?: { cast_on_you?: string | null; cast_on_other?: string | null; wears_off?: string | null }
  source_url?: string
  spell_page_url?: string
}

export interface LoadoutBuff {
  name: string
  class: string
  level: number
  duration: string
  target: string
  stacking_groups: string[]
  listed_bonus: Record<string, string>
  self_only: boolean
  yourRank: number | null
  yourRankLabel: string | null
  higherRanks: number[]
  durationInfo: DurationAnswer | null
}

export const LEVEL_CAP = 55
export const DEFAULT_TRIO = ["Shadow Knight", "Necromancer", "Shaman"]
export const LOADOUT_CREDIT =
  "Spell lists and buff stacking are from the EverQuest Legends Wiki (eqlwiki.com), CC BY-SA 4.0. Stacking groups come from the Buff Lines page. Buffs missing from that page are marked stacking unknown and are not guessed."

type Buff = BuffRecord & { class: string; above_current_cap: boolean }

function cmp(a: string, b: string): number {
  if (a < b) return -1
  if (a > b) return 1
  return 0
}

function bonusValue(raw: string | undefined): number | null {
  if (!raw) return null
  const m = raw.replace(/\(/g, "").trim().match(/^\+?(-?\d+(?:\.\d+)?)/)
  return m ? Number(m[1]) : null
}

export function durationSeconds(duration: string | undefined): number | null {
  if (!duration) return null
  if (duration.trim().toLowerCase().startsWith("permanent")) return 1_000_000_000
  let total = 0
  let found = false
  for (const match of duration.toLowerCase().matchAll(/(\d+)\s*(hour|hr|min|sec)/g)) {
    found = true
    const n = Number(match[1])
    const unit = match[2]
    total += n * (unit === "hour" || unit === "hr" ? 3600 : unit === "min" ? 60 : 1)
  }
  return found ? total : null
}

function isSelfOnly(b: Buff): boolean {
  return b.target === "Self" || b.target_type === "Self" || Boolean(b.self_only_per_buff_lines)
}

function score(b: Buff, group: string): [number, number] {
  const value = bonusValue(b.stacking_listed_bonus?.[group])
  return [value === null ? -1 : value, b.level]
}

function solve(cands: Buff[]): { chosen: Buff[]; overwritten: { buff: Buff; by: Buff; groups: string[] }[] } {
  const chosen: Buff[] = []
  const overwritten: { buff: Buff; by: Buff; groups: string[] }[] = []
  const remaining = [...cands].sort((a, b) => {
    const as = Math.max(...a.stacking_groups.map((g) => score(a, g)[0]), -1)
    const bs = Math.max(...b.stacking_groups.map((g) => score(b, g)[0]), -1)
    if (bs !== as) return bs - as
    if (b.level !== a.level) return b.level - a.level
    return a.name < b.name ? -1 : a.name > b.name ? 1 : 0
  })
  for (const buff of remaining) {
    let conflict: { by: Buff; groups: string[] } | null = null
    for (const other of chosen) {
      const shared = buff.stacking_groups.filter((g) => other.stacking_groups.includes(g)).sort()
      if (shared.length) {
        conflict = { by: other, groups: shared }
        break
      }
    }
    if (!conflict) chosen.push(buff)
    else overwritten.push({ buff, by: conflict.by, groups: conflict.groups })
  }
  return { chosen, overwritten }
}

export function allBuffs(file: SpellFile): Buff[] {
  const out: Buff[] = []
  for (const [className, data] of Object.entries(file.classes)) {
    for (const spell of data.spells || []) {
      if (!spell.is_buff || !spell.buff) continue
      out.push({ ...spell.buff, class: className, above_current_cap: spell.above_current_cap })
    }
  }
  return out
}

export interface RankContext {
  /** Highest rank the player has, from the log or the spellbook. Keyed by spellKey. */
  owned: Map<string, number>
  /** Rank table. Higher ranks run through its max (11), not a per-spell list. */
  catalog: RankIndex | null
  durations: DurationBook | null
}

function annotate(buff: Buff, ctx: RankContext | null): LoadoutBuff {
  const key = spellKey(buff.name)
  const yourRank = ctx?.owned.get(key) ?? null
  const cap = ctx?.catalog?.maxRank ?? MAX_SPELL_RANK
  const higher = yourRank != null && yourRank < cap
    ? Array.from({ length: cap - yourRank }, (_, i) => yourRank + 1 + i)
    : []
  const wiki = durationSeconds(buff.duration)
  const wikiSec = wiki !== null && wiki < 1_000_000_000 ? wiki : null
  return {
    name: buff.name,
    class: buff.class,
    level: buff.level,
    duration: buff.duration,
    target: buff.target,
    stacking_groups: buff.stacking_groups,
    listed_bonus: buff.stacking_listed_bonus || {},
    self_only: isSelfOnly(buff),
    yourRank,
    yourRankLabel: yourRank ? formatRanked(buff.name, yourRank) : null,
    higherRanks: higher,
    durationInfo: ctx?.durations ? ctx.durations.resolve(buff.name, yourRank, wikiSec, ctx.catalog) : null
  }
}

export interface RecipientLoadout {
  recommended: LoadoutBuff[]
  overwritten: { name: string; conflictsWith: string; sharedGroups: string[] }[]
  stackingUnknown: LoadoutBuff[]
  shortDuration: LoadoutBuff[]
  healOverTime: LoadoutBuff[]
  petBuffs: LoadoutBuff[]
}

/**
 * Same rules as the reference generator: one best buff per Buff Lines group,
 * unknown stacking kept separate, heals and sub-minute buffs kept separate.
 * `recipient` null means one character who has every class, so every self buff applies.
 */
export function recipientLoadout(
  buffs: Buff[],
  classes: string[],
  level: number,
  recipient: string | null,
  ctx: RankContext | null = null
): RecipientLoadout {
  const avail = buffs.filter((b) => classes.includes(b.class) && b.level <= level && !b.above_current_cap)
  const usableRaw: Buff[] = []
  for (const buff of avail) {
    if (buff.category === "pet buff") continue
    if (isSelfOnly(buff)) {
      if (recipient === null || buff.class === recipient) usableRaw.push(buff)
    } else usableRaw.push(buff)
  }
  const best = new Map<string, Buff>()
  for (const buff of usableRaw) {
    const prev = best.get(buff.name)
    if (!prev || buff.level < prev.level) best.set(buff.name, { ...buff })
  }
  const usable = [...best.values()]
  const hots = usable.filter((b) => b.category === "heal over time")
  const short = usable.filter((b) => b.category !== "heal over time" && (durationSeconds(b.duration) ?? 0) < 60)
  const shortIds = new Set(short)
  const main = usable.filter((b) => b.category !== "heal over time" && !shortIds.has(b))
  const known = main.filter((b) => b.stacking_groups.length > 0)
  const unknown = main.filter((b) => b.stacking_groups.length === 0)
  const { chosen, overwritten } = solve(known)
  const pets = new Map<string, Buff>()
  for (const buff of avail) {
    if (buff.category === "pet buff") pets.set(buff.name, buff)
  }
  const fmt = (b: Buff) => annotate(b, ctx)
  return {
    recommended: chosen.sort((a, b) => cmp(a.stacking_groups[0], b.stacking_groups[0]) || cmp(a.name, b.name)).map(fmt),
    overwritten: overwritten
      .sort((a, b) => cmp(a.buff.name, b.buff.name))
      .map((row) => ({ name: row.buff.name, conflictsWith: row.by.name, sharedGroups: row.groups })),
    stackingUnknown: unknown.sort((a, b) => cmp(a.name, b.name)).map(fmt),
    shortDuration: short.sort((a, b) => cmp(a.name, b.name)).map(fmt),
    healOverTime: hots.sort((a, b) => cmp(a.name, b.name)).map(fmt),
    petBuffs: [...pets.values()].sort((a, b) => cmp(a.name, b.name)).map(fmt)
  }
}

export function wikiSecondsFor(file: SpellFile, spellName: string): number | null {
  for (const data of Object.values(file.classes)) {
    for (const spell of data.spells) {
      if (spellKey(spell.name) !== spellKey(spellName)) continue
      const seconds = durationSeconds(spell.buff?.duration || spell.duration)
      if (seconds === null || seconds >= 1_000_000_000) return null
      return seconds
    }
  }
  return null
}
