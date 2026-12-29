/** Shared string helpers. No I/O. */

const ROMAN_VALUE: Record<string, number> = {
  I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6, VII: 7, VIII: 8, IX: 9, X: 10, XI: 11
}

/** Longer numerals first so "VIII" is not read as "V", and XI is not read as X. */
const RANK_TOKEN = "XI|X|IX|VIII|VII|VI|IV|V|III|II|I"
const ONE_RANK = new RegExp(`^(.*\\S)\\s+(${RANK_TOKEN})$`, "i")
const TWO_RANKS = new RegExp(`^(.*\\S)\\s+(${RANK_TOKEN})\\s+(${RANK_TOKEN})$`, "i")

/**
 * These names end in a Roman numeral. That numeral is the spell, not a rank.
 * "Cannibalize III IV" is Cannibalize III at rank IV, handled separately.
 */
const NAME_IS_THE_SPELL = new Set(["harm touch x", "frenzied spirit x"])

let knownSpellKeys = new Set<string>()

/** Spell names from the dataset, including ones that already end in a numeral. */
export function configureSpellNames(names: Iterable<string>) {
  knownSpellKeys = new Set([...names].map((name) => looseKey(name)))
}

export interface RankedSpell {
  /** Name with the trailing rank removed. "Augment Death V" → "Augment Death". */
  base: string
  /** 1–10, or null when the log or spellbook has no rank suffix. */
  rank: number | null
  /** Uppercase numeral, or null. */
  rankLabel: string | null
  raw: string
}

/**
 * Ranks run from 0 (no suffix) through XI. The wiki still says 10. The 8 Dec 2026
 * Kunark notes added rank 11. Worn-off lines never carry a rank; do not call this on them.
 */
export function splitRank(name: string): RankedSpell {
  const raw = name.trim()
  const whole = looseKey(raw)
  if (NAME_IS_THE_SPELL.has(whole) || knownSpellKeys.has(whole)) {
    return { base: raw, rank: null, rankLabel: null, raw }
  }
  const two = raw.match(TWO_RANKS)
  if (two) {
    const rankLabel = two[3].toUpperCase()
    const base = `${two[1]} ${two[2].toUpperCase()}`.replace(/\s+/g, " ").trim()
    return { base, rank: ROMAN_VALUE[rankLabel], rankLabel, raw }
  }
  const m = raw.match(ONE_RANK)
  if (!m) return { base: raw, rank: null, rankLabel: null, raw }
  const rankLabel = m[2].toUpperCase()
  return { base: m[1].trim(), rank: ROMAN_VALUE[rankLabel], rankLabel, raw }
}

export function looseKey(name: string): string {
  return name.toLowerCase().replace(/[`’']/g, "").replace(/[^a-z0-9]+/g, " ").trim()
}

export const MAX_SPELL_RANK = 11

export function spellBase(name: string): string {
  return splitRank(name).base
}

export function formatRanked(base: string, rank: number | null): string {
  if (!rank) return base
  const label = Object.entries(ROMAN_VALUE).find(([, n]) => n === rank)?.[0]
  return label ? `${base} ${label}` : base
}

/** Match key: case and apostrophes ignored, rank removed. */
export function spellKey(name: string): string {
  return looseKey(spellBase(name))
}

export function normalizeItemName(name: string): string {
  let s = name.trim()
  for (let i = 0; i < 4; i++) {
    const next = s.replace(/\s+\+\d+$/i, "").replace(/\s+\(Exaltation\)$/i, "").trim()
    if (next === s) break
    s = next
  }
  s = s
    .toLowerCase()
    .replace(/[`’']/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
  return s.replace(/^(?:a|an|the)\s+/, "")
}

const MONTHS: Record<string, number> = {
  Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5,
  Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11
}

let lastStamp = ""
let lastTime = 0

/**
 * EQ log stamps look like `Sun Dec 13 18:34:11 2026`. That clock is the player's
 * local time, not UTC. It is placed by this machine's zone on that day, so a line from
 * summer keeps its time in winter. offsetMinutes overrides that, with the same sign as
 * Date.getTimezoneOffset (minutes to add to local time to reach UTC).
 */
export function parseTimestamp(stamp: string, offsetMinutes?: number): number {
  // Several lines share each second, and a local time costs more to work out than a UTC one.
  if (offsetMinutes === undefined && stamp === lastStamp) return lastTime
  const m = stamp.match(/^[A-Za-z]{3} ([A-Za-z]{3})\s+(\d{1,2}) (\d{2}):(\d{2}):(\d{2}) (\d{4})$/)
  if (!m) return 0
  const month = MONTHS[m[1]]
  if (month === undefined) return 0
  if (offsetMinutes !== undefined) return Date.UTC(+m[6], month, +m[2], +m[3], +m[4], +m[5]) + offsetMinutes * 60 * 1000
  lastStamp = stamp
  lastTime = new Date(+m[6], month, +m[2], +m[3], +m[4], +m[5]).getTime()
  return lastTime
}

export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  const m = Math.floor(s / 60)
  const r = s % 60
  if (m <= 0) return `${r}s`
  return `${m}:${String(r).padStart(2, "0")}`
}

export function formatNumber(n: number): string {
  if (!Number.isFinite(n)) return "0"
  const sign = n < 0 ? "-" : ""
  const abs = Math.abs(n)
  if (abs >= 1_000_000) {
    const m = abs / 1_000_000
    const text = m >= 10 ? m.toFixed(1) : m.toFixed(2)
    return `${sign}${text.replace(/\.?0+$/, "")}M`
  }
  if (abs >= 100_000) return `${sign}${Math.round(abs / 1000)}k`
  if (abs >= 10_000) return `${sign}${(abs / 1000).toFixed(1)}k`
  return `${sign}${Math.round(abs).toLocaleString("en-US")}`
}

/** Experience lines are percents of one level. 1538.4 becomes "15 levels + 38%". */
export function formatXp(pct: number): string {
  if (!Number.isFinite(pct) || pct <= 0) return "0%"
  const levels = Math.floor(pct / 100)
  const rest = pct - levels * 100
  if (levels <= 0) return `${rest.toFixed(rest >= 10 ? 0 : 1)}% of a level`
  const extra = rest >= 0.5 ? ` + ${rest.toFixed(0)}%` : ""
  return `${levels} level${levels === 1 ? "" : "s"}${extra}`
}

export function formatExportStamp(ms: number): string {
  const d = new Date(ms)
  if (Number.isNaN(d.getTime())) return ""
  const month = d.getMonth() + 1
  const day = d.getDate()
  let hour = d.getHours()
  const min = String(d.getMinutes()).padStart(2, "0")
  const ap = hour >= 12 ? "PM" : "AM"
  hour = hour % 12 || 12
  return `${month}/${day} ${hour}:${min} ${ap}`
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}
