import type { LogEvent, ProcSourceType } from "./parse"
import { durationKey, formulaIsWeak, type RankIndex } from "./ranks"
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
  /**
   * The proc spell is the buff spell. Only floor(buff rank / 2), and only when that
   * is lower than the buff rank, is a proc fire. A cast at the buff's own rank stays a cast.
   */
  sameName?: boolean
  /** True when the same-name reading is inferred rather than stated. */
  inferred?: boolean
  /** The heal line uses the buff's own name, so a cast of the buff does not hide it. */
  strikeHeal?: boolean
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
export function interpretEvent(ev: LogEvent, index: BuffProcIndex, buffRanks?: Map<string, number>): LogEvent {
  if (ev.kind !== "cast") return ev
  const link = linkForProc(index, ev.base)
  if (!link) return ev
  if (link.sameName) {
    const buffRank = buffRanks?.get(spellKey(link.buff)) ?? null
    if (ev.rank == null || buffRank == null) return ev
    if (!(ev.rank < buffRank && ev.rank === Math.floor(buffRank / 2))) return ev
  } else if (!link.castIsProcFire) {
    return ev
  }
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

/** The proc dataset replaces an earlier extract for the same proc name. */
export function applyCatalogLinks(index: BuffProcIndex, links: BuffProcLink[]) {
  for (const link of links) {
    const key = spellKey(link.proc)
    const buffKey = spellKey(link.buff)
    const list = (index.byBuff.get(buffKey) || []).filter((item) => spellKey(item.proc) !== key)
    list.push(link)
    index.byBuff.set(buffKey, list)
    index.byProc.set(key, link)
    if (link.fade) rememberFade(index.fades, link.fade, link.buff)
  }
}

/** Merge ranks.json proc grants and fade lines. A manual link for the same proc is kept. */
export function applyRankData(index: BuffProcIndex, ranks: RankIndex) {
  for (const row of ranks.procs) {
    const key = spellKey(row.proc)
    const existing = index.byProc.get(key)
    if (existing && !row.sameName) {
      if (row.inferred) existing.inferred = true
      continue
    }
    const link: BuffProcLink = {
      buff: row.buff,
      proc: row.proc,
      castIsProcFire: !row.sameName,
      sameName: row.sameName,
      inferred: row.inferred,
      source: row.observed ? "manual" : "wiki",
      fade: null,
      note: row.note
    }
    const list = index.byBuff.get(spellKey(link.buff)) || []
    if (!list.some((item) => spellKey(item.proc) === key && Boolean(item.sameName) === Boolean(link.sameName))) {
      list.push(link)
    }
    index.byBuff.set(spellKey(link.buff), list)
    index.byProc.set(key, link)
  }
  for (const fade of ranks.fades) {
    for (const line of fade.lines) {
      for (const spell of fade.spells) rememberFade(index.fades, line, spell)
    }
  }
}

export type DurationSource = "observed" | "estimated" | "wiki"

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
  /** Fade identity for each sample. Missing on saves from before identities were stored. */
  ids?: (string | null)[]
}

/** One fade of one open buff. Re-reading the same lines must reuse this, not add another sample. */
export function durationSampleId(started: number, faded: number, target: string | null | undefined): string {
  return `${started}:${faded}:${target ? spellKey(target) : ""}`
}

const OBSERVED_MIN = 3

export class DurationBook {
  private rows = new Map<string, ObservedDuration>()
  /** Bumps when a sample is stored so loadout caches can invalidate. */
  revision = 0
  /**
   * During a replay of lines already learned, a saved sample with no identity can
   * take the identity of the matching fade instead of growing a second copy.
   */
  claimLegacy = false

  load(rows: ObservedDuration[]) {
    this.revision += 1
    this.rows.clear()
    for (const row of rows) {
      const samples: number[] = []
      const ids: (string | null)[] = []
      const rawIds = Array.isArray(row.ids) ? row.ids : []
      for (let i = 0; i < (row.samples || []).length; i++) {
        const n = row.samples[i]
        if (!(n >= 8 && n <= 4 * 3600)) continue
        samples.push(n)
        const id = rawIds[i]
        ids.push(typeof id === "string" && id ? id : null)
      }
      if (!samples.length) continue
      this.rows.set(durationKey(row.base, row.rank), { base: spellBaseOf(row.base), rank: row.rank, samples, ids })
    }
  }

  add(base: string, rank: number | null, seconds: number, id?: string | null) {
    if (seconds < 8 || seconds > 4 * 3600) return
    const key = durationKey(base, rank)
    const row = this.rows.get(key) || { base: spellBaseOf(base), rank, samples: [], ids: [] }
    if (!row.ids || row.ids.length !== row.samples.length) row.ids = row.samples.map((_, i) => row.ids?.[i] ?? null)
    const rounded = Math.round(seconds)
    if (id) {
      if (row.ids.includes(id)) return
      if (this.claimLegacy) {
        const legacy = row.samples.findIndex((n, i) => n === rounded && !row.ids![i])
        if (legacy >= 0) {
          this.revision += 1
          row.ids[legacy] = id
          this.rows.set(key, row)
          return
        }
      }
    }
    this.revision += 1
    row.samples.push(rounded)
    row.ids.push(id || null)
    if (row.samples.length > 24) {
      const drop = row.samples.length - 24
      row.samples.splice(0, drop)
      row.ids.splice(0, drop)
    }
    this.rows.set(key, row)
  }

  get(base: string, rank: number | null): ObservedDuration | null {
    return this.rows.get(durationKey(base, rank)) ?? null
  }

  all(): ObservedDuration[] {
    return [...this.rows.values()]
  }

  resolve(base: string, rank: number | null, wikiSec: number | null, ranks: RankIndex | null): DurationAnswer {
    const named = label(base, rank)
    const observed = this.get(base, rank)
    const count = observed?.samples.length ?? 0
    const median = observed ? medianOf(observed.samples) : null
    const derived = ranks?.derived.get(spellKey(base))
    const weak = formulaIsWeak(derived)
    const seed = rank === null ? ranks?.seed.get(durationKey(base, null)) : ranks?.seed.get(durationKey(base, rank))
    const formula = rank === null ? null : derived?.compound.get(rank) ?? null

    if (count >= OBSERVED_MIN && median !== null) {
      return {
        seconds: median,
        source: "observed",
        samples: count,
        detail: `Median of ${count} timings from your log for ${named}.`
      }
    }
    if (seed && seed.count >= OBSERVED_MIN && !(weak && count > 0)) {
      const where = seed.received ? " cast on you" : ""
      return {
        seconds: Math.round(seed.median),
        source: "observed",
        samples: seed.count,
        detail: `Sample log, median of ${seed.count} timings for ${named}${where}. Your own fades replace this.`
      }
    }
    if (weak && count > 0 && median !== null) {
      return {
        seconds: median,
        source: "estimated",
        samples: count,
        detail: `${count} timing${count === 1 ? "" : "s"} from your log for ${named}. A buff's own timing is used instead of the rank formula.`
      }
    }
    if (formula !== null) {
      return {
        seconds: Math.round(formula),
        source: "estimated",
        samples: count,
        detail: `Estimated from rank formula for ${named}. Compounding, unverified.`
      }
    }
    if (count > 0 && median !== null) {
      return {
        seconds: median,
        source: "estimated",
        samples: count,
        detail: `${count} timing${count === 1 ? "" : "s"} from your log for ${named}. A few more fades will switch this to observed.`
      }
    }
    if (seed && seed.count > 0) {
      return {
        seconds: Math.round(seed.median),
        source: "estimated",
        samples: seed.count,
        detail: `Sample log, ${seed.count} timing${seed.count === 1 ? "" : "s"} for ${named}. Thin. Your own fades replace this.`
      }
    }
    if (wikiSec !== null) {
      return {
        seconds: wikiSec,
        source: "wiki",
        samples: 0,
        detail: rank
          ? `Wiki duration of the base spell ${spellBaseOf(base)}, not this rank.`
          : `Wiki duration of ${spellBaseOf(base)}.`
      }
    }
    return { seconds: null, source: "none", samples: 0, detail: "No duration yet." }
  }
}

function spellBaseOf(name: string): string {
  return splitRank(name).base
}

function label(base: string, rank: number | null): string {
  const ranked = splitRank(base)
  const n = rank ?? ranked.rank
  const roman = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI"]
  return n ? `${ranked.base} ${roman[n] || n}` : ranked.base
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
  /** Pet buffs never log an expiry. Count them down and do not learn a duration. */
  timerOnly: boolean
}

export interface LiveBuff {
  name: string
  base: string
  rank: number | null
  started: number
  remaining: number | null
  source: DurationSource | "none"
  detail: string
  timerOnly: boolean
  overdue: boolean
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
  /** Normalized land line → spell names. Shared lines stay ambiguous. */
  readonly lands = new Map<string, string[]>()
  /** Spell keys that never log an expiry. */
  readonly timerOnly = new Set<string>()
  private quickUntil = 0

  constructor(book: DurationBook, index: BuffProcIndex, buffNames: string[], timerOnlyNames: string[] = []) {
    this.book = book
    this.fades = index.fades
    this.buffKeys = new Set(buffNames.map((n) => spellKey(n)))
    for (const name of timerOnlyNames) this.timerOnly.add(spellKey(name))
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

  onQuickBuff(t: number) {
    this.quickUntil = t + 8_000
  }

  onCast(ranked: RankedSpell, t: number) {
    if (!this.buffKeys.has(spellKey(ranked.base))) return
    this.noteOwnedRank(ranked.raw)
    if (this.blockedByHigher(ranked)) return
    const same = this.open.filter((row) => spellKey(row.base) === spellKey(ranked.base) && row.rank === ranked.rank && !row.targetKey)
    if (same.length) {
      same[same.length - 1].started = t
      return
    }
    this.open.push(this.row(ranked.base, ranked.rank, ranked.rankLabel, t))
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
    // Worn-off lines never carry a rank. The open cast keeps it.
    const rows = this.matching(spell, null, target)
    const row = rows[0]
    if (!row) return null
    return this.close(row, t, target || row.target, true)
  }

  onBlockedOrOverwritten(spell: string, target?: string) {
    const ranked = splitRank(spell)
    const rows = this.matching(ranked.base, ranked.rank, target)
    const row = rows[0]
    if (!row) return
    this.open.splice(this.open.indexOf(row), 1)
  }

  /**
   * Custom fade text. A line shared by several open spells is left alone.
   * Several open copies of one spell drop the oldest and do not learn a duration.
   */
  onFadeLine(line: string, t: number): LearnedDuration | null {
    const buffs = this.fades.get(normalizeFade(line))
    if (!buffs) return null
    const rows = this.open.filter((row) => buffs.some((buff) => spellKey(buff) === spellKey(row.base)))
    const keys = new Set(rows.map((row) => spellKey(row.base)))
    if (keys.size === 0) return null
    if (keys.size > 1) return null
    if (rows.length > 1) {
      this.open.splice(this.open.indexOf(rows[0]), 1)
      return null
    }
    return this.close(rows[0], t, rows[0].target, true)
  }

  /** A landing line. Quick Buff has no rank, so a new timer uses the last known rank. */
  onLandLine(line: string, t: number): boolean {
    const names = this.lands.get(normalizeFade(line))
    if (!names?.length) return false
    const openNames = [...new Set(names.filter((name) => this.open.some((row) => spellKey(row.base) === spellKey(name))).map((name) => spellKey(name)))]
    if (openNames.length > 1) return false
    if (openNames.length === 1) {
      const rows = this.open.filter((row) => spellKey(row.base) === openNames[0])
      const row = rows[rows.length - 1]
      row.started = t
      return true
    }
    if (t > this.quickUntil) return false
    const unique = [...new Set(names.map((name) => spellKey(name)))]
    if (unique.length !== 1) return false
    const base = names[0]
    if (!this.buffKeys.has(spellKey(base))) return false
    const rank = this.seenRanks.get(spellKey(base)) ?? null
    this.open.push(this.row(base, rank, null, t))
    return true
  }

  active(now: number, secondsFor: (base: string, rank: number | null) => DurationAnswer): LiveBuff[] {
    const live: LiveBuff[] = []
    const keep: OpenBuff[] = []
    for (const row of this.open) {
      const answer = secondsFor(row.base, row.rank)
      const elapsed = (now - row.started) / 1000
      if (row.timerOnly && answer.seconds !== null && elapsed >= answer.seconds) continue
      keep.push(row)
      live.push({
        name: label(row.base, row.rank),
        base: row.base,
        rank: row.rank,
        started: row.started,
        remaining: answer.seconds === null ? null : Math.max(0, Math.round(answer.seconds - elapsed)),
        source: answer.source,
        detail: row.timerOnly ? `${answer.detail} Timer only. Pet buffs do not log an expiry.` : answer.detail,
        timerOnly: row.timerOnly,
        overdue: answer.seconds !== null && elapsed > answer.seconds
      })
    }
    this.open.splice(0, this.open.length, ...keep)
    return live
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

  private row(base: string, rank: number | null, rankLabel: string | null, t: number): OpenBuff {
    return {
      base,
      rank,
      rankLabel,
      targetKey: null,
      target: null,
      started: t,
      timerOnly: this.timerOnly.has(spellKey(base))
    }
  }

  /** A lower rank does not replace a higher rank that is already up. */
  private blockedByHigher(ranked: RankedSpell): boolean {
    if (ranked.rank === null) return false
    return this.open.some((row) => spellKey(row.base) === spellKey(ranked.base) && row.rank !== null && row.rank > ranked.rank!)
  }

  private close(row: OpenBuff, t: number, target: string | null, learn: boolean): LearnedDuration | null {
    this.open.splice(this.open.indexOf(row), 1)
    const seconds = Math.round((t - row.started) / 1000)
    if (learn && !row.timerOnly) this.book.add(row.base, row.rank, seconds, durationSampleId(row.started, t, target || row.target))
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
  const expected = buffRank != null && procRank != null && procRank === Math.floor(buffRank / 2)
    ? ` Proc rank is floor(${buffRank} / 2).`
    : ""
  const inferred = link.inferred ? " Inferred." : ""
  return {
    sourceType: "buff",
    trigger: buffLabel,
    note: `${procLabel} is granted by the buff ${buffLabel}.${expected}${inferred} ${link.note}`
  }
}
