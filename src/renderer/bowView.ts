import { BOW_PROC_NOTE, DOUBLED_NOTE, VOLLEY_NOTE, bowStats, type BowStats } from "../shared/archery"
import { bowRows } from "../shared/compare"
import type { Detail } from "../shared/fold"
import { formatNumber } from "../shared/text"
import type { Command, Snapshot } from "../shared/view"
import { compareTable, comparePicker, coverageNote, type Pair } from "./compareView"

const PAIR: Pair = { id: "bows", command: "set-bows", names: { a: "", b: "" }, namesFor: "" }

/** Kept here, since a live fight redraws the page. */
let moreOpen = false

const percent = (n: number) => `${(n * 100).toFixed(1)}%`
const one = (n: number) => (n >= 1000 ? formatNumber(Math.round(n)) : n.toFixed(1))

/** Combat > Bows. Its picks and labels are its own, apart from Combat > Compare. */
export function bowView(s: Snapshot, send: (cmd: Command) => void, redraw: () => void): HTMLElement {
  const wrap = el("div", "stack compare")
  const { options, sideA, sideB } = s.bows
  if (!options.length && !sideA?.bow && !sideB?.bow) {
    const card = el("section", "card")
    card.append(el("p", "kicker", "Bows"), el("h2", "", "Two bows side by side"), el("p", "muted", "No arrows in this log yet. Shoot a target dummy with each bow, about a minute or more each, and leave 15 seconds between them so each gets its own fight."))
    wrap.append(card)
    return wrap
  }
  wrap.append(comparePicker(PAIR, { ...s.bows, options: options.map((row) => ({ ...row, label: `${row.label}, ${formatNumber(row.arrows || 0)} ${row.arrows === 1 ? "arrow" : "arrows"}` })) }, s.logPath || "", send, redraw, "Bows", "Two bows side by side"))
  if (!sideA || !sideB) {
    wrap.append(el("p", "muted", "Pick a parse for each bow. Name each side after the bow, since the log never says which one you had equipped."))
    return wrap
  }
  for (const [stats, side] of [[sideA, "A"], [sideB, "B"]] as const) {
    const gap = stats.bow ? coverageNote(stats, side) : `Side ${side} has no arrows.`
    if (gap) wrap.append(el("p", "faint", gap))
  }
  const rows = bowRows(sideA.bow, sideB.bow)
  wrap.append(compareTable(PAIR, "Bow", rows.filter((row) => row.section === "bow")))
  const procs = rows.filter((row) => row.section === "bowProcs")
  if (procs.length) wrap.append(compareTable(PAIR, "Bow procs", procs))
  wrap.append(notes([sideA.bow, sideB.bow]))
  wrap.append(el("p", "faint", "Use the same arrows, buffs, and stance for both. Changes read as side B against side A."))
  return wrap
}

/** The archery part of one fight. Null when you shot nothing in it. */
export function bowCard(detail: Detail): HTMLElement | null {
  const bow = bowStats(detail.bow, detail.coverage.duration)
  if (!bow) return null
  const card = el("section", "card")
  card.id = "bow-card"
  card.append(el("p", "kicker", "Archery"))
  const stats = el("dl", "proc-stats")
  const stat = (label: string, value: string) => {
    const cell = el("div", "")
    cell.append(el("dt", "", label), el("dd", "", value))
    stats.append(cell)
  }
  stat("Bow DPS", `${one(bow.dps)}${bow.procDps ? ` (${one(bow.procDps)} from procs)` : ""}`)
  stat("Arrow damage", formatNumber(bow.damage))
  stat("Average arrow", bow.hits ? `${one(bow.average)} (${formatNumber(bow.min)}–${formatNumber(bow.max)})` : "—")
  stat("Arrows hit", formatNumber(bow.hits))
  stat("Arrows missed", bow.misses ? `${formatNumber(bow.misses)} (${percent(1 - (bow.hitRate ?? 1))})` : "None logged")
  stat("Crits", bow.crits ? `${formatNumber(bow.crits)} (${percent(bow.crits / Math.max(1, bow.hits))})` : "0")
  stat("Doubled arrows", `${formatNumber(bow.doubled)} of ${formatNumber(bow.hits)} (${percent(bow.doubledShare)})`)
  stat("Arrows in one second (estimate)", `${formatNumber(bow.pairs)} × two, ${formatNumber(bow.triples)} × three or more`)
  stat("Bow procs per minute", bow.ppm.toFixed(2))
  card.append(stats)
  if (bow.procs.length) {
    const scroll = el("div", "table-scroll")
    const table = el("table", "")
    const add = (kind: "th" | "td", cells: string[]) => {
      const tr = el("tr", "")
      cells.forEach((cell, i) => tr.append(el(kind, i ? "num" : "", cell)))
      table.append(tr)
    }
    add("th", ["Bow proc", "Procced", "Per minute", "Resisted", "Damage"])
    const minutes = Math.max(1000, detail.coverage.duration) / 60000
    for (const proc of bow.procs) add("td", [proc.name, formatNumber(proc.fires), (proc.fires / minutes).toFixed(2), formatNumber(proc.resists), formatNumber(proc.damage)])
    scroll.append(table)
    card.append(scroll)
  }
  card.append(notes([bow]))
  return card
}

function notes(sides: readonly (BowStats | null)[]): HTMLElement {
  const wrap = el("div", "stack")
  const bows = sides.filter((bow) => bow !== null)
  const unclear = bows.reduce((sum, bow) => sum + bow.unclear, 0)
  if (unclear) wrap.append(el("p", "faint", `${formatNumber(unclear)} ${unclear === 1 ? "proc" : "procs"} came in the same second as an arrow and a melee swing, so the log cannot say which weapon fired. They are not counted for the bow.`))
  if (bows.some((bow) => !bow.misses)) wrap.append(el("p", "faint", "No missed arrow in the log does not mean none missed. The game's chat filters can leave misses out."))
  wrap.append(el("p", "faint", "Arrows in one second are an estimate of double and triple attacks. The log does not tag those for bows, so this only counts arrows that share a second."))
  const more = document.createElement("details")
  more.open = moreOpen
  more.addEventListener("toggle", () => {
    moreOpen = more.open
  })
  more.append(el("summary", "", "What the log can and cannot show"), el("p", "faint", DOUBLED_NOTE), el("p", "faint", VOLLEY_NOTE), el("p", "faint", BOW_PROC_NOTE))
  wrap.append(el("p", "faint", "Doubled arrows carry the (Double Bow Shot) tag, which Innate Called Shot gives on targets that are not moving. The log does not say whether a target was moving or rooted."), more)
  return wrap
}

function el(tagName: string, className?: string, text?: string): HTMLElement {
  const node = document.createElement(tagName)
  if (className) node.className = className
  if (text) node.textContent = text
  return node
}
