import type { LogEvent, ProcSourceType } from "./parse"
import { spellKey, splitRank, type RankedSpell } from "./text"

/**
 * A buff can grant a different spell as a proc. Ranks are independent:
 * Spirit of the Puma VII grants Puma Maw III. "Name begins casting Puma Maw III"
 * is the proc firing, not a spell cast, so it must not start a buff timer.
 */
export interface BuffProcLink {
  buff: string
  proc: string
  /** When true, "begins casting <proc>" is a proc fire for every name in the log. */
  castIsProcFire: boolean
  source: "wiki" | "manual"
  fade: string | null
  note: string
}

export interface SpellLike {
  name: string
  effects?: string | null
  is_buff?: boolean
  buff?: {
    effect_summary?: string | null
    log_messages?: { wears_off?: string | null } | null
  } | null
}

/**
 * Confirmed in the owner's log and on the Spirit of the Puma wiki page.
 * Manual rows win over the wiki extract for the same proc name.
 */
export const MANUAL_BUFF_PROCS: BuffProcLink[] = [
  {
    buff: "Spirit of the Puma",
    proc: "Puma Maw",
    castIsProcFire: true,
    source: "manual",
    fade: "The spirit of the puma departs.",
    note: "The buff and the proc use different ranks (VII and III in the sample log). Begin-casting Puma Maw is the proc fire. The buff fades with its own line, not 'Your X spell has worn off'."
  }
]

export interface BuffProcIndex {
  /** spellKey(proc) → link */
  byProc: Map<string, BuffProcLink>
  /** spellKey(buff) → links */
  byBuff: Map<string, BuffProcLink[]>
  /** normalized fade line → buff base names */
  fades: Map<string, string[]>
  castable: Set<string>
}

export function buildBuffProcIndex(spells: SpellLike[], manual: BuffProcLink[] = MANUAL_BUFF_PROCS): BuffProcIndex {
  const castable = new Set(spells.map((s) => spellKey(s.name)))
  const byProc = new Map<string, BuffProcLink>()
  const byBuff = new Map<string, BuffProcLink[]>()
  const fades = new Map<string, string[]>()

  const add = (link: BuffProcLink) => {
    byProc.set(spellKey(link.proc), link)
    const list = byBuff.get(spellKey(link.buff)) || []
    list.push(link)
    byBuff.set(spellKey(link.buff), list)
    if (link.fade) rememberFade(fades, link.fade, link.buff)
  }

  for (const spell of spells) {
    if (!spell.is_buff) continue
    const text = `${spell.effects || ""} ; ${spell.buff?.effect_summary || ""}`
    for (const proc of procsMentioned(text)) {
      if (spellKey(proc) === spellKey(spell.name)) continue
      const castableProc = castable.has(spellKey(proc))
      add({
        buff: spell.name,
        proc,
        castIsProcFire: !castableProc,
        source: "wiki",
        fade: cleanFade(spell.buff?.log_messages?.wears_off),
        note: "The wiki spell effect says this buff procs that spell."
      })
    }
    const fade = cleanFade(spell.buff?.log_messages?.wears_off)
    if (fade) rememberFade(fades, fade, spell.name)
  }

  for (const link of manual) {
    add(link)
  }

  return { byProc, byBuff, fades, castable }
}

export function procsMentioned(text: string): string[] {
  const found: string[] = []
  const re = /Procs\s+([^;(]+)/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    const name = m[1].replace(/\{\{[^}]*$/g, "").replace(/\[\[/g, "").trim()
    if (name && !found.some((n) => spellKey(n) === spellKey(name))) found.push(name)
  }
  return found
}

function cleanFade(line: string | null | undefined): string | null {
  if (!line) return null
  const text = line.trim()
  if (text.length < 8) return null
  return text
}

function rememberFade(map: Map<string, string[]>, line: string, buff: string) {
  const key = normalizeFade(line)
  const list = map.get(key) || []
  if (!list.some((b) => spellKey(b) === spellKey(buff))) list.push(buff)
  map.set(key, list)
}

export function normalizeFade(line: string): string {
  return line.toLowerCase().replace(/[.!\s]+$/g, "").replace(/\s+/g, " ").trim()
}

export function linkForProc(index: BuffProcIndex, spellName: string): BuffProcLink | null {
  return index.byProc.get(spellKey(spellName)) ?? null
}

export function isProcFireCast(index: BuffProcIndex, spellName: string): boolean {
  const link = linkForProc(index, spellName)
  return Boolean(link?.castIsProcFire)
}

/** Rewrite a cast of a granted proc into a proc-fire. Other events pass through. */
export function interpretEvent(ev: LogEvent, index: BuffProcIndex): LogEvent {
  if (ev.kind !== "cast") return ev
  const link = linkForProc(index, ev.base)
  if (!link?.castIsProcFire) return ev
  return {
    t: ev.t,
    stamp: ev.stamp,
    raw: ev.raw,
    kind: "proc-fire",
    source: ev.source,
    spell: ev.spell,
    base: ev.base,
    rank: ev.rank,
    rankLabel: ev.rankLabel,
    buff: link.buff
  }
}

export interface RankDuration {
  rank: number
  durationSec: number
  note?: string
}

/** Shape of the coming ranks.json. Missing file means no rank-specific durations yet. */
export interface RanksFile {
  source?: string
  note?: string
  spells: { name: string; ranks: RankDuration[] }[]
}

export type DurationSource = "observed" | "ranks" | "estimated" | "wiki"

export interface DurationAnswer {
  seconds: number | null
  source: DurationSource | "none"
  samples: number
  detail: string
}

export interface ObservedDuration {
  base: string
  rank: number | null
  samples: number[]
}

const OBSERVED_MIN = 3

export class DurationBook {
  private rows = new Map<string, ObservedDuration>()

  load(rows: ObservedDuration[]) {
    this.rows.clear()
    for (const row of rows) {
      const clean = row.samples.filter((n) => n >= 8 && n <= 4 * 3600)
      if (!clean.length) continue
      this.rows.set(durationKey(row.base, row.rank), { base: spellBaseOf(row.base), rank: row.rank, samples: clean })
    }
  }

  add(base: string, rank: number | null, seconds: number) {
    if (seconds < 8 || seconds > 4 * 3600) return
    const key = durationKey(base, rank)
    const row = this.rows.get(key) || { base: spellBaseOf(base), rank, samples: [] }
    row.samples.push(Math.round(seconds))
    if (row.samples.length > 24) row.samples.splice(0, row.samples.length - 24)
    this.rows.set(key, row)
  }

  get(base: string, rank: number | null): ObservedDuration | null {
    return this.rows.get(durationKey(base, rank)) ?? null
  }

  all(): ObservedDuration[] {
    return [...this.rows.values()]
  }

  resolve(base: string, rank: number | null, wikiSec: number | null, ranks: RanksFile | null): DurationAnswer {
    const observed = this.get(base, rank)
    const count = observed?.samples.length ?? 0
    const median = observed ? medianOf(observed.samples) : null
    if (count >= OBSERVED_MIN && median !== null) {
      return {
        seconds: median,
        source: "observed",
        samples: count,
        detail: `Median of ${count} log timings for ${label(base, rank)}.`
      }
    }
    const fromRanks = lookupRank(ranks, base, rank)
    if (fromRanks) {
      return {
        seconds: fromRanks.durationSec,
        source: "ranks",
        samples: count,
        detail: fromRanks.note || `Rank duration for ${label(base, rank)}.`
      }
    }
    if (count > 0 && median !== null) {
      return {
        seconds: median,
        source: "estimated",
        samples: count,
        detail: `${count} log timing${count === 1 ? "" : "s"} for ${label(base, rank)}. A few more fades will switch this to observed.`
      }
    }
    if (wikiSec !== null) {
      return {
        seconds: wikiSec,
        source: "wiki",
        samples: 0,
        detail: rank
          ? `Wiki duration of the base spell ${spellBaseOf(base)}. The rank-specific duration is not in yet.`
          : `Wiki duration of ${spellBaseOf(base)}.`
      }
    }
    return { seconds: null, source: "none", samples: 0, detail: "No duration yet." }
  }
}

export function emptyRanksFile(): RanksFile {
  return {
    note: "Per-rank durations are not in this build yet. The Spell Upgrade System page on the EverQuest Legends Wiki explains ranks. Observed log timings are used when a buff fades.",
    spells: []
  }
}

function lookupRank(file: RanksFile | null, base: string, rank: number | null): RankDuration | null {
  if (!file || rank === null) return null
  const row = file.spells.find((s) => spellKey(s.name) === spellKey(base))
  return row?.ranks.find((r) => r.rank === rank) ?? null
}

function durationKey(base: string, rank: number | null): string {
  return `${spellKey(base)}|${rank ?? 0}`
}

function spellBaseOf(name: string): string {
  return splitRank(name).base
}

function label(base: string, rank: number | null): string {
  const ranked = splitRank(base)
  const n = rank ?? ranked.rank
  return n ? `${ranked.base} ${["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"][n]}` : ranked.base
}

function medianOf(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  if (sorted.length % 2) return sorted[mid]
  return Math.round((sorted[mid - 1] + sorted[mid]) / 2)
}

export interface OpenBuff {
  base: string
  rank: number | null
  rankLabel: string | null
  targetKey: string | null
  target: string | null
  started: number
}

export interface LearnedDuration {
  base: string
  rank: number | null
  target: string | null
  seconds: number
}

/**
 * Pairs a real buff cast (or a land that resets it) with the fade.
 * "Your X spell has worn off of Y" names the target. The rank usually lives on the cast,
 * because the worn-off line often drops it. A custom fade line with no target closes the
 * oldest open cast of that buff and is only learned when that cast is the only one open.
 */
export class BuffTimerBook {
  readonly open: OpenBuff[] = []
  readonly book: DurationBook
  private fades: Map<string, string[]>
  private buffKeys: Set<string>

  constructor(book: DurationBook, index: BuffProcIndex, buffNames: string[]) {
    this.book = book
    this.fades = index.fades
    this.buffKeys = new Set(buffNames.map((n) => spellKey(n)))
  }

  addObservedFade(buff: string, line: string) {
    rememberFade(this.fades, line, buff)
  }

  /** Highest rank seen cast or scribed, per base spell. */
  seenRanks = new Map<string, number>()

  noteOwnedRank(name: string) {
    const ranked = splitRank(name)
    if (ranked.rank === null) return
    const key = spellKey(ranked.base)
    const prev = this.seenRanks.get(key) ?? 0
    if (ranked.rank > prev) this.seenRanks.set(key, ranked.rank)
  }

  onCast(ranked: RankedSpell, t: number) {
    if (!this.buffKeys.has(spellKey(ranked.base))) return
    this.noteOwnedRank(ranked.raw)
    this.open.push({
      base: ranked.base,
      rank: ranked.rank,
      rankLabel: ranked.rankLabel,
      targetKey: null,
      target: null,
      started: t
    })
  }

  /** A land message restarts the timer of the newest open cast of that buff. */
  onLand(buffBase: string, t: number, target?: string) {
    const rows = this.matching(buffBase, null, target)
    const row = rows[rows.length - 1]
    if (!row) return
    row.started = t
    if (target) {
      row.target = target
      row.targetKey = spellKey(target)
    }
  }

  onWorn(spell: string, target: string | undefined, t: number): LearnedDuration | null {
    const ranked = splitRank(spell)
    const rows = this.matching(ranked.base, ranked.rank, target)
    const row = rows[0]
    if (!row) return null
    return this.close(row, t, target || row.target)
  }

  onBlockedOrOverwritten(spell: string, target?: string) {
    const ranked = splitRank(spell)
    const rows = this.matching(ranked.base, ranked.rank, target)
    const row = rows[0]
    if (!row) return
    this.open.splice(this.open.indexOf(row), 1)
  }

  /** Custom fade text from the wiki or from observed lines. Returns a sample only when unambiguous. */
  onFadeLine(line: string, t: number): LearnedDuration | null {
    const buffs = this.fades.get(normalizeFade(line))
    if (!buffs) return null
    for (const buff of buffs) {
      const rows = this.open.filter((r) => spellKey(r.base) === spellKey(buff))
      if (rows.length === 1) return this.close(rows[0], t, rows[0].target)
      if (rows.length > 1) {
        const oldest = rows[0]
        this.open.splice(this.open.indexOf(oldest), 1)
        return null
      }
    }
    return null
  }

  private matching(base: string, rank: number | null, target?: string | null): OpenBuff[] {
    const key = spellKey(base)
    const targetKey = target ? spellKey(target) : null
    return this.open.filter((row) => {
      if (spellKey(row.base) !== key) return false
      if (rank !== null && row.rank !== null && row.rank !== rank) return false
      if (targetKey && row.targetKey && row.targetKey !== targetKey) return false
      return true
    })
  }

  private close(row: OpenBuff, t: number, target: string | null): LearnedDuration | null {
    this.open.splice(this.open.indexOf(row), 1)
    const seconds = Math.round((t - row.started) / 1000)
    this.book.add(row.base, row.rank, seconds)
    return { base: row.base, rank: row.rank, target, seconds }
  }
}

export function procAttribution(link: BuffProcLink | null, buffRank: number | null, procRank: number | null): {
  sourceType: ProcSourceType
  trigger: string | null
  note: string
} {
  if (!link) {
    return { sourceType: "unclassified", trigger: null, note: "No cast of this name was seen." }
  }
  const buffLabel = buffRank ? label(link.buff, buffRank) : link.buff
  const procLabel = procRank ? label(link.proc, procRank) : link.proc
  return {
    sourceType: "buff",
    trigger: buffLabel,
    note: `${procLabel} is granted by the buff ${buffLabel}. ${link.note}`
  }
}
