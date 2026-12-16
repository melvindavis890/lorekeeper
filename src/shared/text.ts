/** Shared string helpers. No I/O. */

const ROMAN_VALUE: Record<string, number> = {
  I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6, VII: 7, VIII: 8, IX: 9, X: 10
}

/** Longer numerals first so "VIII" is not read as "V". */
const RANK_SUFFIX = /^(.*\S)\s+(X|IX|VIII|VII|VI|IV|V|III|II|I)$/i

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
 * EverQuest Legends spells carry a Roman rank suffix from I to X.
 * The wiki lists the base spell once. The rank stays attached everywhere else.
 */
export function splitRank(name: string): RankedSpell {
  const raw = name.trim()
  const m = raw.match(RANK_SUFFIX)
  if (!m) return { base: raw, rank: null, rankLabel: null, raw }
  const rankLabel = m[2].toUpperCase()
  const rank = ROMAN_VALUE[rankLabel]
  if (!rank) return { base: raw, rank: null, rankLabel: null, raw }
  return { base: m[1].trim(), rank, rankLabel, raw }
}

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
  return spellBase(name)
    .toLowerCase()
    .replace(/[`’']/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
}

export function normalizeItemName(name: string): string {
  let s = name.trim()
  for (let i = 0; i < 4; i++) {
    const next = s.replace(/\s+\+\d+$/i, "").replace(/\s+\(Exaltation\)$/i, "").trim()
    if (next === s) break
    s = next
  }
  return s
    .toLowerCase()
    .replace(/[`’']/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
}

const MONTHS: Record<string, number> = {
  Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5,
  Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11
}

/** EQ log stamps look like `Sun Dec 13 18:34:11 2026`. Returned as UTC epoch ms. */
export function parseTimestamp(stamp: string): number {
  const m = stamp.match(/^[A-Za-z]{3} ([A-Za-z]{3})\s+(\d{1,2}) (\d{2}):(\d{2}):(\d{2}) (\d{4})$/)
  if (!m) return 0
  const month = MONTHS[m[1]]
  if (month === undefined) return 0
  return Date.UTC(+m[6], month, +m[2], +m[3], +m[4], +m[5])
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
  const abs = Math.abs(n)
  if (abs >= 100000) return `${(n / 1000).toFixed(1)}k`
  return Math.round(n).toLocaleString("en-US")
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}
