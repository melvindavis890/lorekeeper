import { spellKey } from "./text"

/**
 * ranks.json. Wiki facts are CC BY-SA 4.0, credit EverQuest Legends Wiki.
 * Derived durations are unverified. Observed rows are a seed, not a substitute
 * for the player's own log.
 */

const ROMAN: Record<string, number> = {
  I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6, VII: 7, VIII: 8, IX: 9, X: 10, XI: 11
}

export interface DerivedSpell {
  category: string
  type: string
  /** Compounding duration in seconds, keyed by rank 0–11. */
  compound: Map<number, number>
}

export interface SeedDuration {
  spell: string
  rank: number | null
  count: number
  median: number
  /** True when the timing is a buff someone else cast on the player. */
  received?: boolean
}

export interface RankProc {
  buff: string
  proc: string
  sameName: boolean
  inferred: boolean
  observed: boolean
  note: string
}

export interface RankFade {
  lines: string[]
  spells: string[]
}

export interface RoguePoison {
  poison: string
  strikes: string[]
}

export interface RankIndex {
  maxRank: number
  derived: Map<string, DerivedSpell>
  seed: Map<string, SeedDuration>
  procs: RankProc[]
  fades: RankFade[]
  roguePoisons: RoguePoison[]
}

export function durationKey(base: string, rank: number | null): string {
  return `${spellKey(base)}|${rank === null ? "?" : rank}`
}

export function romanRank(label: string | number | null | undefined): number | null {
  if (label === null || label === undefined) return null
  if (typeof label === "number" && Number.isFinite(label)) return label
  const text = String(label).trim()
  if (!text || text.toLowerCase() === "unknown") return null
  if (text === "0") return 0
  return ROMAN[text.toUpperCase()] ?? null
}

/** Buffs and duration heals do not fit the published percentages. DoTs do. */
export function formulaIsWeak(row: DerivedSpell | undefined): boolean {
  if (!row) return false
  if (row.category === "buff" || row.category === "combat_innate") return true
  return /heal/i.test(row.type)
}

export function rankIndexFromJson(data: unknown): RankIndex {
  const root = (data && typeof data === "object" ? data : {}) as Record<string, unknown>
  const mechanics = (root.mechanics && typeof root.mechanics === "object" ? root.mechanics : {}) as Record<string, unknown>
  const index: RankIndex = {
    maxRank: typeof mechanics.max_rank === "number" ? mechanics.max_rank : 11,
    derived: new Map(),
    seed: new Map(),
    procs: [],
    fades: [],
    roguePoisons: []
  }

  const derived = Array.isArray(root.derived_per_rank) ? root.derived_per_rank : []
  for (const row of derived) {
    if (!row || typeof row !== "object") continue
    const spell = stringOf(row, "spell")
    if (!spell) continue
    const byRank = (row as Record<string, unknown>).derived_duration_s_by_rank
    const compound = new Map<number, number>()
    if (byRank && typeof byRank === "object") {
      for (const [label, value] of Object.entries(byRank as Record<string, unknown>)) {
        const rank = romanRank(label)
        const seconds = value && typeof value === "object" ? numberOf(value as Record<string, unknown>, "compound") : null
        if (rank !== null && seconds !== null) compound.set(rank, seconds)
      }
    }
    const next = {
      category: stringOf(row, "upgrade_category"),
      type: stringOf(row, "type"),
      compound
    }
    const prev = index.derived.get(spellKey(spell))
    if (!prev || next.compound.size > prev.compound.size) index.derived.set(spellKey(spell), next)
  }

  const observed = root.observed_durations && typeof root.observed_durations === "object"
    ? (root.observed_durations as Record<string, unknown>).table
    : null
  if (Array.isArray(observed)) {
    for (const row of observed) {
      if (!row || typeof row !== "object") continue
      const spell = stringOf(row, "spell")
      const count = numberOf(row as Record<string, unknown>, "count") ?? 0
      const median = numberOf(row as Record<string, unknown>, "median_s")
      if (!spell || count < 1 || median === null) continue
      const rank = romanRank((row as Record<string, unknown>).rank as string | null)
      putSeed(index, { spell, rank, count, median })
    }
  }

  const received = root.observed_durations_received && typeof root.observed_durations_received === "object"
    ? (root.observed_durations_received as Record<string, unknown>).table
    : null
  if (Array.isArray(received)) {
    for (const row of received) {
      if (!row || typeof row !== "object") continue
      const spell = stringOf(row, "spell")
      const count = numberOf(row as Record<string, unknown>, "count") ?? 0
      const median = numberOf(row as Record<string, unknown>, "median_s")
      if (!spell || count < 1 || median === null) continue
      const rank = romanRank((row as Record<string, unknown>).rank as string | null)
      putSeed(index, { spell, rank, count, median, received: true })
    }
  }

  const poisons = Array.isArray(root.buff_grants_proc_rogue_poisons) ? root.buff_grants_proc_rogue_poisons : []
  for (const row of poisons) {
    if (!row || typeof row !== "object") continue
    const poison = stringOf(row, "buff")
    const raw = (row as Record<string, unknown>).buff_grants_proc
    const strikes = Array.isArray(raw) ? raw.filter((n): n is string => typeof n === "string") : []
    if (poison && strikes.length) index.roguePoisons.push({ poison, strikes })
  }

  const procs = Array.isArray(root.buff_grants_proc) ? root.buff_grants_proc : []
  for (const row of procs) {
    if (!row || typeof row !== "object") continue
    const buff = stringOf(row, "buff")
    const rawProc = stringOf(row, "buff_grants_proc")
    if (!buff || !rawProc) continue
    const sameName = /\(same name\)/i.test(rawProc) || spellKey(rawProc) === spellKey(buff)
    const proc = sameName ? buff : rawProc
    const note = stringOf(row, "note")
    const evidence = (row as Record<string, unknown>).log_evidence
    const observedProc = romanRank((row as Record<string, unknown>).proc_rank_observed as string | null) !== null
    index.procs.push({
      buff,
      proc,
      sameName,
      inferred: sameName || /inferred/i.test(note),
      observed: observedProc,
      note: note || (sameName
        ? "Inferred. The proc uses the buff's name at floor(buff rank / 2)."
        : "Combat buff procs fire at floor(buff rank / 2).")
    })
    void evidence
  }

  const fades = Array.isArray(root.fade_messages) ? root.fade_messages : []
  for (const row of fades) {
    if (!row || typeof row !== "object") continue
    const spell = stringOf(row, "spell")
    if (!spell) continue
    const lines = [stringOf(row, "custom_fade_on_you_wiki"), stringOf(row, "custom_fade_on_you_observed")].filter(Boolean)
    if (!lines.length) continue
    const shared = Array.isArray((row as Record<string, unknown>).shared_with)
      ? ((row as Record<string, unknown>).shared_with as unknown[]).filter((n): n is string => typeof n === "string")
      : []
    const spells = [...new Set([spell, ...shared])]
    index.fades.push({ lines, spells })
  }

  return index
}

function putSeed(index: RankIndex, row: SeedDuration) {
  const key = durationKey(row.spell, row.rank)
  const prev = index.seed.get(key)
  if (!prev || row.count > prev.count) index.seed.set(key, row)
}

function stringOf(row: object, key: string): string {
  const value = (row as Record<string, unknown>)[key]
  return typeof value === "string" ? value.trim() : ""
}

function numberOf(row: Record<string, unknown>, key: string): number | null {
  const value = row[key]
  return typeof value === "number" && Number.isFinite(value) ? value : null
}
