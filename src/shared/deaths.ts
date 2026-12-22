import { stamp } from "./compare"
import { normalizeFade } from "./buffprocs"
import type { LogEvent } from "./parse"

/**
 * The seconds before each of your deaths.
 *
 * A rolling buffer holds what happened to you: hits, spells, damage over time,
 * heals, absorbs, resists, and buffs that ended. The line that says you died
 * freezes it. The log never shows your health, so neither does this.
 */

export const RECAP_MS = 15_000
const BUFFER_CAP = 400
const DEATH_CAP = 50
/** One death can log two lines. */
const SAME_DEATH_MS = 3_000
/** How long before the death line a hit can still be the one that did it. */
const FATAL_MS = 5_000
const DISCORD_LIMIT = 2000

export interface DeathEntry {
  t: number
  kind: "damage" | "heal" | "absorb" | "resist" | "fade"
  /** Who did it. Empty when the log does not say. */
  source: string
  /** The hit, the spell, or the buff that ended. */
  what: string
  /** Melee, spell, damage over time, and so on, for damage. */
  lane: "melee" | "spell" | "dot" | "nonmelee" | "environment" | null
  amount: number
  overheal: number
  crit: boolean
  fatal: boolean
}

export interface DeathRecap {
  /** The time of death, so it stays the same when older deaths are added. */
  id: number
  t: number
  character: string
  zone: string
  /** Null when the death line names nobody. */
  killer: string | null
  entries: DeathEntry[]
  damage: number
  healing: number
  /** Swings that missed, or that you dodged, parried, blocked, or riposted. */
  avoided: number
  sources: { name: string; damage: number; hits: number }[]
}

export interface DeathSummary {
  id: number
  t: number
  zone: string
  killer: string | null
  damage: number
}

export interface DeathView {
  list: DeathSummary[]
  selected: DeathRecap | null
}

export const emptyDeathView = (): DeathView => ({ list: [], selected: null })

const SLAIN = /^You have been slain(?: by (.+?))?[.!]*$/i
/** Not seen in a Legends log. Kept in case a death with no killer is worded this way. */
const DIED = /^You (?:have )?died[.!]*$/i

export class DeathRecorder {
  private buffer: DeathEntry[] = []
  private swings: number[] = []
  private deaths: DeathRecap[] = []
  private readonly me: Set<string>

  constructor(private readonly character: string, private readonly fades: ReadonlyMap<string, readonly string[]> = new Map()) {
    this.me = new Set(["you", "your", "yourself", "himself", "herself", "itself", character.toLowerCase()])
  }

  /** Every log line, parsed or not. `zone` is the zone label at that moment. */
  note(ev: LogEvent | null, body: string, t: number, zone: string) {
    if (!t) return
    const slain = /^you /i.test(body) ? SLAIN.exec(body) : null
    if (slain || DIED.test(body)) return this.died(t, slain?.[1]?.trim() || null, zone)
    if (ev?.kind === "death" && ev.victim.toLowerCase() === this.character.toLowerCase()) return this.died(t, ev.killer, zone)
    if (!ev) {
      const buffs = this.fades.get(normalizeFade(body))
      if (buffs?.length) this.fade(t, buffs.join(" or "))
      return
    }
    if (ev.kind === "damage" && this.isMe(ev.target)) {
      const mine = this.isMe(ev.source)
      // "You have taken 9 damage by Poison." names no one, and the parser files it under you.
      const unknown = mine && ev.lane === "dot" && !/ from your /i.test(ev.raw)
      this.push({ t, kind: "damage", source: unknown || ev.lane === "environment" ? "" : mine ? "You" : ev.source, what: ev.ability, lane: ev.lane, amount: ev.amount, crit: ev.crit })
    } else if (ev.kind === "heal" && (this.isMe(ev.target) && (!SELF.test(ev.target) || this.isMe(ev.source)))) {
      this.push({ t, kind: "heal", source: this.isMe(ev.source) ? "You" : ev.source, what: ev.ability, amount: ev.amount, overheal: ev.overheal, crit: ev.crit })
    } else if (ev.kind === "absorb" && this.isMe(ev.owner)) {
      this.push({ t, kind: "absorb", source: ev.from, what: ev.element })
    } else if (ev.kind === "resist" && this.isMe(ev.source)) {
      this.push({ t, kind: "resist", source: ev.target, what: ev.spell })
    } else if (ev.kind === "worn" && (!ev.target || this.isMe(ev.target))) {
      this.fade(t, ev.spell)
    } else if (ev.kind === "miss" && this.isMe(ev.target)) {
      this.swings.push(t)
      if (this.swings.length > 512) this.trim(t)
    }
  }

  /** Deaths from an older part of the same log. */
  absorb(older: DeathRecorder) {
    this.deaths = [...older.deaths, ...this.deaths].slice(-DEATH_CAP)
  }

  /** The newest death when `selected` is null or gone. */
  view(selected: number | null): DeathView {
    const list = [...this.deaths].reverse()
    return {
      list: list.map(({ id, t, zone, killer, damage }) => ({ id, t, zone, killer, damage })),
      selected: list.find((row) => row.id === selected) ?? list[0] ?? null
    }
  }

  private isMe(name: string): boolean {
    return this.me.has(name.toLowerCase())
  }

  private fade(t: number, what: string) {
    // A buff can log its own line and "Your … spell has worn off."
    if (this.buffer.some((row) => row.kind === "fade" && t - row.t <= 1000 && row.what.toLowerCase() === what.toLowerCase())) return
    this.push({ t, kind: "fade", source: "", what })
  }

  private push(row: Pick<DeathEntry, "t" | "kind" | "source" | "what"> & Partial<DeathEntry>) {
    this.buffer.push({ lane: null, amount: 0, overheal: 0, crit: false, fatal: false, ...row })
    if (this.buffer.length > BUFFER_CAP * 2) this.trim(row.t)
  }

  private trim(t: number) {
    this.buffer = this.buffer.filter((row) => row.t >= t - RECAP_MS && row.t <= t).slice(-BUFFER_CAP)
    this.swings = this.swings.filter((at) => at >= t - RECAP_MS && at <= t)
  }

  private died(t: number, killer: string | null, zone: string) {
    const last = this.deaths[this.deaths.length - 1]
    if (last && t >= last.t && t - last.t <= SAME_DEATH_MS) return
    this.trim(t)
    const entries = this.buffer.map((row) => ({ ...row }))
    const hits = entries.filter((row) => row.kind === "damage" && t - row.t <= FATAL_MS)
    const by = killer ? hits.filter((row) => row.source.toLowerCase() === killer.toLowerCase()) : []
    const fatal = by[by.length - 1] ?? hits[hits.length - 1]
    if (fatal) fatal.fatal = true
    const sources = new Map<string, { name: string; damage: number; hits: number }>()
    for (const row of entries) {
      if (row.kind !== "damage") continue
      const name = row.source || "Unknown source"
      const have = sources.get(name.toLowerCase()) || { name, damage: 0, hits: 0 }
      have.damage += row.amount
      have.hits++
      sources.set(name.toLowerCase(), have)
    }
    const total = (kind: DeathEntry["kind"]) => entries.reduce((sum, row) => sum + (row.kind === kind ? row.amount : 0), 0)
    this.deaths.push({
      id: t, t, character: this.character, zone, killer, entries,
      damage: total("damage"), healing: total("heal"), avoided: this.swings.length,
      sources: [...sources.values()].sort((a, b) => b.damage - a.damage)
    })
    if (this.deaths.length > DEATH_CAP) this.deaths.shift()
    this.buffer = []
    this.swings = []
  }
}

/** "Itself" is you only when you did the healing. */
const SELF = /^(?:him|her|it)self$/i

export function killerName(death: Pick<DeathRecap, "killer">): string {
  return death.killer ?? "an unknown cause"
}

const LANES = { melee: "", spell: "spell", dot: "over time", nonmelee: "damage shield", environment: "environment" } as const

/** What happened, without the source or the amount. */
export function entryText(row: DeathEntry): string {
  if (row.kind === "fade") return `${row.what} wore off`
  if (row.kind === "absorb") return `${row.what.charAt(0).toUpperCase()}${row.what.slice(1)} absorbed`
  if (row.kind === "resist") return `Resisted ${row.what}`
  const notes = [row.lane ? LANES[row.lane] : "", row.crit ? "critical" : ""].filter(Boolean)
  return row.what + (notes.length ? ` (${notes.join(", ")})` : "")
}

export function amountText(row: DeathEntry): string {
  if (row.kind === "damage") return `-${row.amount.toLocaleString("en-US")}`
  if (row.kind === "heal") return `+${row.amount.toLocaleString("en-US")}`
  return ""
}

/** Seconds before the death: "-12s", and "0s" for the same second. */
export function beforeText(row: Pick<DeathEntry, "t">, death: Pick<DeathRecap, "t">): string {
  const seconds = Math.round((death.t - row.t) / 1000)
  return seconds > 0 ? `-${seconds}s` : "0s"
}

/** One Discord message. The oldest lines go first when it does not fit, so the fatal hit always stays. */
export function deathText(death: DeathRecap): string {
  const plain = (text: string) => text.replace(/```/g, "'''").replace(/[\r\n]+/g, " ").slice(0, 200)
  const head = [
    `${death.character} was killed by ${killerName(death)}`,
    [stamp(death.t), death.zone].filter(Boolean).join(" · "),
    `Last ${RECAP_MS / 1000}s: ${death.damage.toLocaleString("en-US")} damage taken, ${death.healing.toLocaleString("en-US")} healed`,
    ""
  ].map(plain)
  const width = Math.max(0, ...death.entries.map((row) => amountText(row).length))
  const lines = death.entries.map((row) =>
    plain(`${row.fatal ? ">" : " "} ${beforeText(row, death).padStart(4)}  ${amountText(row).padStart(width)}  ${row.source ? `${row.source}: ` : ""}${entryText(row)}${row.fatal ? "  << fatal" : ""}`))
  const wrap = (cut: number) => {
    const body = cut ? [`  … ${cut} earlier ${cut === 1 ? "line" : "lines"}`, ...lines.slice(cut)] : lines
    return `\`\`\`\n${[...head, ...(body.length ? body : ["  Nothing in the log before it."])].join("\n")}\n\`\`\``
  }
  let cut = 0
  while (cut < lines.length - 1 && wrap(cut).length > DISCORD_LIMIT) cut++
  return wrap(cut)
}
