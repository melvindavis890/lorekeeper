import { compareRows, discordCompare, type CompareOption, type CompareRow, type CompareState, type ParseStats } from "../shared/compare"
import type { Command, Snapshot } from "../shared/view"
import { copyButton } from "./clipboard"

type Send = (cmd: Command) => void

/** One pair of menus. Compare and Bows each keep their own picks, and their own names for the two sides. */
export interface Pair {
  /** Starts the ids on the page. */
  id: "compare" | "bows"
  command: "set-compare" | "set-bows"
  names: { a: string; b: string }
  namesFor: string
}

const PAIR: Pair = { id: "compare", command: "set-compare", names: { a: "", b: "" }, namesFor: "" }

const GROUPS: [CompareOption["group"], string][] = [["whole", "Whole log"], ["play", "Play sessions"], ["fight", "Fights"]]
const SECTIONS: [CompareRow["section"], string][] = [["totals", "Totals"], ["damage", "Damage by source"], ["procs", "Procs"], ["resists", "Resists"]]

export function compareView(s: Snapshot, send: Send, redraw: () => void): HTMLElement {
  const { options, sideA, sideB } = s.compare
  const wrap = el("div", "stack compare")
  wrap.append(comparePicker(PAIR, s.compare, s.logPath || "", send, redraw, "Compare", "Two parses side by side", true))
  if (!sideA || !sideB) {
    wrap.append(el("p", "muted", options.length > 1
      ? "Pick a parse for each side. To add several fights together first, use Select fights under Combat > Meter, then Combine."
      : "No fights in this log yet."))
    return wrap
  }
  for (const stats of [sideA, sideB]) {
    const gap = coverageNote(stats, stats === sideA ? "A" : "B")
    if (gap) wrap.append(el("p", "faint", gap))
  }
  const rows = compareRows(sideA, sideB)
  for (const [id, title] of SECTIONS) {
    const mine = rows.filter((row) => row.section === id)
    if (mine.length) wrap.append(compareTable(PAIR, title, mine))
  }
  wrap.append(el("p", "faint", "Changes read as side B against side A. Proc damage is taken out of the spell row. The resist rate counts your damage spells and procs only, because a slow or a mez that lands leaves no damage line."))
  return wrap
}

/** The card that picks both sides. */
export function comparePicker(pair: Pair, state: CompareState, log: string, send: Send, redraw: () => void, kicker: string, title: string, discord = false): HTMLElement {
  const { names, command: type } = pair
  if (pair.namesFor !== log) {
    pair.namesFor = log
    names.a = ""
    names.b = ""
  }
  const { a, b, options, sideA, sideB } = state
  const card = el("section", "card")
  card.append(el("p", "kicker", kicker), el("h2", "", title))
  const sides = el("div", "compare-sides")
  sides.append(
    side(pair, "a", "Side A", a, options, (next) => send({ type, a: next, b })),
    side(pair, "b", "Side B", b, options, (next) => send({ type, a, b: next }))
  )
  card.append(sides)
  const tools = el("div", "row")
  const swap = el("button", "ghost", "Swap sides") as HTMLButtonElement
  swap.type = "button"
  swap.id = `${pair.id}-swap`
  swap.disabled = !a && !b
  swap.addEventListener("click", () => {
    const { a: first } = names
    names.a = names.b
    names.b = first
    send({ type, a: b, b: a })
    redraw()
  })
  tools.append(swap)
  if (discord && sideA && sideB) tools.append(copyButton("copy-compare", "Copy for Discord", () => discordCompare(sideA, sideB, names.a.trim(), names.b.trim())))
  card.append(tools)
  return card
}

export function coverageNote(stats: ParseStats, side: string): string {
  const { fights, detailed } = stats.coverage
  if (detailed >= fights) return ""
  if (!detailed) return `Side ${side} is an older fight. Lorekeeper keeps its totals, but not its damage sources, procs, or resists.`
  return `Side ${side}: damage sources, procs, and resists cover ${detailed} of ${fights} fights. Older fights keep totals only.`
}

function side({ id, names }: Pair, key: "a" | "b", title: string, picked: string | null, options: CompareOption[], pick: (next: string | null) => void): HTMLElement {
  const box = el("div", "compare-side")
  const label = el("label", "", title) as HTMLLabelElement
  label.htmlFor = `${id}-${key}`
  const menu = document.createElement("select")
  menu.id = `${id}-${key}`
  menu.append(option("", "Choose a parse", !picked))
  for (const [group, name] of GROUPS) {
    const rows = options.filter((row) => row.group === group)
    if (!rows.length) continue
    const node = document.createElement("optgroup")
    node.label = name
    for (const row of rows) node.append(option(row.id, row.label, row.id === picked))
    menu.append(node)
  }
  menu.addEventListener("change", () => pick(menu.value || null))
  const field = document.createElement("input")
  field.id = `${id}-name-${key}`
  field.maxLength = 60
  field.placeholder = "Label, such as the weapon you used"
  field.setAttribute("aria-label", `${title} label`)
  field.value = names[key]
  field.addEventListener("input", () => {
    names[key] = field.value
  })
  box.append(label, menu, field)
  return box
}

function option(value: string, text: string, selected: boolean): HTMLOptionElement {
  const node = document.createElement("option")
  node.value = value
  node.textContent = text
  node.selected = selected
  return node
}

export function compareTable({ names }: Pair, title: string, rows: CompareRow[]): HTMLElement {
  const card = el("section", "card")
  card.append(el("p", "kicker", title))
  const scroll = el("div", "table-scroll")
  const node = el("table", "compare-table")
  const head = el("tr", "")
  for (const [i, text] of ["", names.a.trim() || "Side A", names.b.trim() || "Side B", "Change"].entries()) head.append(el("th", i ? "num" : "", text))
  const thead = el("thead", "")
  thead.append(head)
  const body = el("tbody", "")
  for (const row of rows) {
    const tr = el("tr", "")
    tr.append(el("td", "", row.label), el("td", "num", row.a), el("td", "num", row.b), el("td", `num change-${row.tone}`, row.delta || "—"))
    body.append(tr)
  }
  node.append(thead, body)
  scroll.append(node)
  card.append(scroll)
  return card
}

function el(tagName: string, className?: string, text?: string): HTMLElement {
  const node = document.createElement(tagName)
  if (className) node.className = className
  if (text) node.textContent = text
  return node
}
