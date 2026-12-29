import { bowStats, type BowStats } from "./archery"
import type { DamageLanes, Detail } from "./fold"
import { formatDuration } from "./text"

export interface CompareOption {
  id: string
  label: string
  group: "whole" | "play" | "fight"
  /** Arrows shot in it, misses included. Only the Bows list has it. */
  arrows?: number
}

export interface ParseStats {
  id: string
  label: string
  zone: string
  duration: number
  dps: number
  damage: number
  healing: number
  incoming: number
  kills: number
  lanes: DamageLanes
  procFires: number
  /** Null when no fight here still has its lines. */
  ppm: number | null
  spellLands: number
  spellResists: number
  resistRate: number | null
  coverage: Detail["coverage"]
  bow: BowStats | null
  procs: { name: string; owner: string; fires: number; ppm: number; damage: number }[]
}

export interface CompareState {
  a: string | null
  b: string | null
  options: CompareOption[]
  sideA: ParseStats | null
  sideB: ParseStats | null
}

export function parseStats(id: string, label: string, detail: Detail): ParseStats {
  const { coverage } = detail
  const minutes = coverage.duration / 60000
  const attempts = detail.spellLands + detail.spellResists
  return {
    id,
    label,
    zone: detail.zone,
    duration: detail.duration,
    dps: detail.dps,
    damage: detail.damage,
    healing: detail.healing,
    incoming: detail.incoming,
    kills: detail.kills,
    lanes: { ...detail.lanes },
    procFires: detail.procFires,
    ppm: minutes > 0 ? detail.procFires / minutes : null,
    spellLands: detail.spellLands,
    spellResists: detail.spellResists,
    resistRate: attempts > 0 ? detail.spellResists / attempts : null,
    coverage: { ...coverage },
    bow: bowStats(detail.bow, coverage.duration),
    procs: detail.procs
      .filter((proc) => proc.fires > 0)
      .map((proc) => ({ name: proc.name, owner: proc.ownerKind === "you" ? "" : proc.owner, fires: proc.fires, ppm: minutes > 0 ? proc.fires / minutes : 0, damage: proc.damage }))
      .sort((a, b) => b.damage - a.damage || b.fires - a.fires)
  }
}

export interface CompareRow {
  label: string
  a: string
  b: string
  /** B minus A, with its sign. Empty when either side has no number. */
  delta: string
  /** Whether the change from A to B helps you. */
  tone: "better" | "worse" | "same"
  section: "totals" | "damage" | "procs" | "resists" | "bow" | "bowProcs"
}

/** Every row reads as "B against A". */
export function compareRows(a: ParseStats, b: ParseStats): CompareRow[] {
  const rows: CompareRow[] = []
  const add = (section: CompareRow["section"], label: string, x: number | null, y: number | null, show: (n: number) => string, good: 1 | -1 | 0, pct = true) => {
    rows.push({ section, label, a: x == null ? "—" : show(x), b: y == null ? "—" : show(y), ...change(x, y, show, good, pct) })
  }
  add("totals", "DPS", a.dps, b.dps, oneDecimal, 1)
  add("totals", "Damage", a.damage, b.damage, whole, 0)
  add("totals", "Combat time", a.duration, b.duration, formatDuration, 0)
  add("totals", "Healing", a.healing, b.healing, whole, 0)
  add("totals", "Incoming", a.incoming, b.incoming, whole, 0)
  add("totals", "Kills", a.kills, b.kills, whole, 0)
  for (const [key, label] of LANES) {
    const x = laneDps(a, key)
    const y = laneDps(b, key)
    if (!a.lanes[key] && !b.lanes[key]) continue
    add("damage", `${label} DPS`, x, y, oneDecimal, 1)
    rows[rows.length - 1].a += laneShare(a, key)
    rows[rows.length - 1].b += laneShare(b, key)
  }
  add("procs", "Procs per minute", a.ppm, b.ppm, twoDecimals, 1)
  const names = new Map<string, string>()
  for (const proc of [...a.procs, ...b.procs]) names.set(procId(proc), proc.owner ? `${proc.name} (${proc.owner})` : proc.name)
  for (const [key, label] of [...names].slice(0, 12)) {
    const x = a.ppm == null ? null : a.procs.find((proc) => procId(proc) === key)?.ppm ?? 0
    const y = b.ppm == null ? null : b.procs.find((proc) => procId(proc) === key)?.ppm ?? 0
    add("procs", `${label} per minute`, x, y, twoDecimals, 1)
  }
  add("resists", "Spells resisted", a.resistRate, b.resistRate, percent, -1, false)
  return rows
}

/** The bow part of two parses, B against A. A side with no arrows shows a dash. */
export function bowRows(a: BowStats | null, b: BowStats | null): CompareRow[] {
  const rows: CompareRow[] = []
  const add = (label: string, read: (bow: BowStats) => number | null, show: (n: number) => string, good: 1 | -1 | 0 = 1, pct = true, section: CompareRow["section"] = "bow") => {
    const x = a && read(a)
    const y = b && read(b)
    rows.push({ section, label, a: x == null ? "—" : show(x), b: y == null ? "—" : show(y), ...change(x, y, show, good, pct) })
  }
  add("Bow DPS", (bow) => bow.dps, oneDecimal)
  add("DPS from arrows", (bow) => bow.arrowDps, oneDecimal)
  add("DPS from bow procs", (bow) => bow.procDps, oneDecimal)
  add("Average arrow", (bow) => (bow.hits ? bow.average : null), oneDecimal)
  add("Average arrow, doubling removed", (bow) => (bow.hits ? bow.baseAverage : null), oneDecimal)
  add("Biggest arrow", (bow) => (bow.hits ? bow.max : null), whole)
  add("Arrows per minute", (bow) => bow.perMinute, oneDecimal)
  add("Bow procs per minute", (bow) => bow.ppm, twoDecimals)
  add("Arrows that hit", (bow) => bow.hits, whole, 0)
  add("Hit rate", (bow) => bow.hitRate, percent, 1, false)
  add("Doubled arrows", (bow) => (bow.hits ? bow.doubledShare : null), percent, 0, false)
  add("Crits", (bow) => (bow.hits ? bow.crits / bow.hits : null), percent, 1, false)
  add("Seconds with two arrows (estimate)", (bow) => bow.pairs, whole, 0)
  add("Seconds with three or more (estimate)", (bow) => bow.triples, whole, 0)
  const names = new Set([...(a?.procs ?? []), ...(b?.procs ?? [])].map((proc) => proc.name))
  for (const name of [...names].slice(0, 12)) {
    const proc = (bow: BowStats) => bow.procs.find((row) => row.name === name)
    add(`${name} per minute`, (bow) => (bow.procFires ? ((proc(bow)?.fires ?? 0) / bow.procFires) * bow.ppm : 0), twoDecimals, 1, true, "bowProcs")
    add(`${name} damage`, (bow) => proc(bow)?.damage ?? 0, whole, 0, true, "bowProcs")
  }
  return rows
}

const LANES: [keyof DamageLanes, string][] = [
  ["melee", "Melee"],
  ["archery", "Archery"],
  ["spells", "Spell"],
  ["procs", "Proc"],
  ["shields", "Damage shield"],
  ["other", "Other"]
]

function procId(proc: { name: string; owner: string }): string {
  return `${proc.owner.toLowerCase()}|${proc.name.toLowerCase()}`
}

function laneTotal(stats: ParseStats): number {
  return LANES.reduce((sum, [key]) => sum + stats.lanes[key], 0)
}

function laneDps(stats: ParseStats, key: keyof DamageLanes): number | null {
  return stats.coverage.duration > 0 ? stats.lanes[key] / (stats.coverage.duration / 1000) : null
}

function laneShare(stats: ParseStats, key: keyof DamageLanes): string {
  const total = laneTotal(stats)
  return total > 0 ? ` (${Math.round((stats.lanes[key] / total) * 100)}%)` : ""
}

function change(x: number | null, y: number | null, show: (n: number) => string, good: 1 | -1 | 0, pct: boolean): { delta: string; tone: CompareRow["tone"] } {
  if (x == null || y == null) return { delta: "", tone: "same" }
  const diff = y - x
  const text = show(Math.abs(diff))
  if (text === show(0)) return { delta: "0", tone: "same" }
  const sign = diff > 0 ? "+" : "-"
  const share = pct && x > 0 ? ` (${sign}${Math.round((Math.abs(diff) / x) * 100)}%)` : ""
  return { delta: `${sign}${text}${share}`, tone: good === 0 ? "same" : diff * good > 0 ? "better" : "worse" }
}

const whole = (n: number) => Math.round(n).toLocaleString("en-US")
const oneDecimal = (n: number) => (n >= 1000 ? whole(n) : n.toFixed(1))
const twoDecimals = (n: number) => n.toFixed(2)
const percent = (n: number) => `${(n * 100).toFixed(1)}%`

/** Discord cuts a message at 2,000 characters. */
export const DISCORD_LIMIT = 2000

/** One parse as a code block. Names come from the log, so a fence inside one is broken up. */
export function discordParse(detail: Detail, character: string, when = 0): string {
  const players = detail.actors.filter((actor) => actor.role !== "npc" && actor.damage > 0)
  const total = players.reduce((sum, actor) => sum + actor.damage, 0)
  const seconds = Math.max(1, detail.duration / 1000)
  const head = [
    `${detail.label} | ${detail.zone}`,
    [when ? stamp(when) : "", formatDuration(detail.duration), detail.kills ? `${detail.kills} ${detail.kills === 1 ? "kill" : "kills"}` : ""].filter(Boolean).join(" | "),
    `${character}: ${oneDecimal(detail.dps)} DPS, ${whole(detail.damage)} damage${detail.healing ? `, ${whole(detail.healing)} healing` : ""}`
  ]
  const table = players.length > 1
    ? ["", ...columns([["Player", "Damage", "DPS", "%"], ...players.slice(0, 12).map((actor) => [
        actor.you ? character : actor.name, whole(actor.damage), oneDecimal(actor.damage / seconds), `${Math.round((actor.damage / total) * 100)}%`
      ])])]
    : []
  const stats = parseStats("", "", detail)
  const known = laneTotal(stats)
  const lanes = LANES.filter(([key]) => stats.lanes[key] > 0).map(([key, label]) => `${label} ${Math.round((stats.lanes[key] / known) * 100)}%`)
  const foot = [
    lanes.length ? lanes.join(" | ") : "",
    stats.ppm ? `${stats.ppm.toFixed(2)} procs per minute` : "",
    stats.resistRate != null ? `${percent(stats.resistRate)} of spells resisted` : ""
  ].filter(Boolean)
  return block([...head, ...table, ...(foot.length ? ["", ...foot] : [])])
}

export function discordCompare(a: ParseStats, b: ParseStats, nameA: string, nameB: string): string {
  const rows = compareRows(a, b)
  return block([
    `A: ${nameA || a.label}`,
    `B: ${nameB || b.label}`,
    "",
    ...columns([["", "A", "B", "B vs A"], ...rows.map((row) => [row.label, row.a, row.b, row.delta])])
  ])
}

/** First column left, the rest right. */
export function columns(rows: string[][]): string[] {
  const clipped = rows.map((row) => row.map((cell, i) => (i === 0 && cell.length > 28 ? `${cell.slice(0, 27)}…` : cell)))
  const widths = clipped[0].map((_, i) => Math.max(...clipped.map((row) => row[i].length)))
  return clipped.map((row) => row.map((cell, i) => (i === 0 ? cell.padEnd(widths[i]) : cell.padStart(widths[i]))).join("  ").trimEnd())
}

/** Whole lines are dropped from the end until the block fits in one message. */
export function block(lines: string[]): string {
  const clean = lines.map((line) => line.replace(/```/g, "'''").replace(/[\r\n]+/g, " ").slice(0, 300))
  const wrap = (body: string[]) => `\`\`\`\n${body.join("\n")}\n\`\`\``
  if (wrap(clean).length <= DISCORD_LIMIT) return wrap(clean)
  while (clean.length > 1 && wrap([...clean, "…"]).length > DISCORD_LIMIT) clean.pop()
  return wrap([...clean, "…"])
}

export function stamp(t: number): string {
  const d = new Date(t)
  const hour = d.getHours()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(hour).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`
}

