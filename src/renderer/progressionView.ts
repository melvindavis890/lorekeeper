import type { GearPick, GearSlotRow, MoteRow, ProgressRow, ProgressSortKey, ProgressSummary, SkillRow } from "../shared/progression"
import { matchesQuery, perHour, sortProgressRows, tradeskillBoard } from "../shared/progression"
import { formatDuration, formatXp } from "../shared/text"
import type { Command, Snapshot } from "../shared/view"
import { wikiLink } from "./wikiLink"

type Pane = "xp" | "motes" | "skills" | "gear"
type Group = "day" | "zone"

/** The intro shows until the log has a progress note of its own. */
const HEADS: Record<Pane, [kicker: string, title: string, intro: string]> = {
  xp: ["Progress", "XP and AA", "Experience and AA from the log."],
  motes: ["Progress", "Motes and fragments", "Motes and fragments from the log and the inventory export."],
  skills: ["Progress", "Tradeskills", "Tradeskill gains from the log."],
  gear: ["Gear", "Worn and looted gear", "Worn, bagged, and looted gear from the log and the inventory export."]
}

let group: Group = "day"
let sortKey: ProgressSortKey = "label"
let sortDir: 1 | -1 = -1
let moteSort: "name" | "owned" | "session" | "today" | "total" = "owned"
let moteDir: 1 | -1 = -1
const filters: Record<Pane, string> = { xp: "", motes: "", skills: "", gear: "" }
const openMotes = new Set<string>()
let viewNode: HTMLElement | null = null
let viewKey = ""
let boundCharacter = ""

/** Drop filters and expanded mote rows when the log's character changes. */
export function noteProgressCharacter(character: string, logPath: string | null) {
  const next = `${character}\0${logPath || ""}`
  if (next === boundCharacter) return
  boundCharacter = next
  filters.xp = ""
  filters.motes = ""
  filters.skills = ""
  filters.gear = ""
  openMotes.clear()
  viewNode = null
  viewKey = ""
}

export function progressChrome(): { filters: Record<Pane, string>; openMotes: string[] } {
  return { filters: { ...filters }, openMotes: [...openMotes] }
}

export function setProgressChromeForTest(filter: string, mote: string) {
  filters.motes = filter
  openMotes.add(mote)
}

export function progressControlId(group: string, name: string): string {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
  return `progress-${group}-${slug || "item"}`
}

/** One pane at a time. The sub-tabs under Progress and Gear pick it. */
export function progressionView(s: Snapshot, pane: Pane, redraw: () => void, send: (cmd: Command) => void = () => undefined): HTMLElement {
  noteProgressCharacter(s.character, s.logPath)
  const key = [
    s.character,
    s.logPath || "",
    s.progression.stamp,
    pane,
    group,
    sortKey,
    sortDir,
    moteSort,
    moteDir,
    filters.xp,
    filters.motes,
    filters.skills,
    filters.gear,
    [...openMotes].sort().join("\n")
  ].join("\u0001")
  if (viewNode && viewKey === key) return viewNode
  viewKey = key
  viewNode = renderProgress(s, pane, redraw, send)
  return viewNode
}

function renderProgress(s: Snapshot, pane: Pane, redraw: () => void, send: (cmd: Command) => void): HTMLElement {
  const data = s.progression
  const wrap = el("div", "stack")
  const head = el("section", "card stack")
  const [kicker, title, intro] = HEADS[pane]
  head.append(el("p", "kicker", kicker))
  head.append(el("h2", "", title))
  head.append(el("p", "faint", data.note || intro))
  wrap.append(head)
  if (pane === "xp") wrap.append(xpPane(data, redraw))
  else if (pane === "motes") wrap.append(motePane(data, redraw))
  else if (pane === "skills") wrap.append(skillPane(data, redraw))
  else wrap.append(gearPane(data, redraw, send))
  return wrap
}

function xpPane(data: Snapshot["progression"], redraw: () => void): HTMLElement {
  const stack = el("div", "stack")
  const cards = el("div", "progress-cards")
  cards.append(summaryCard("Today", data.today))
  cards.append(summaryCard("Current session", data.session))
  cards.append(summaryCard("All loaded", data.all))
  stack.append(cards)
  const bar = el("div", "row")
  bar.append(choices([["day", "By day"], ["zone", "By zone"]], group, (next) => {
    group = next
    redraw()
  }, "group"))
  bar.append(filterField("xp", "Filter days or zones", redraw))
  stack.append(bar)
  const rows = sortProgressRows(
    (group === "day" ? data.days : data.zones).filter((row) => matchesQuery(row.label, filters.xp)),
    sortKey,
    sortDir
  )
  const card = el("section", "card")
  card.append(el("p", "kicker", group === "day" ? "Days" : "Zones"))
  if (!data.days.length && !data.zones.length) {
    card.append(el("p", "muted", "No experience, AA, or level lines in the loaded log yet."))
    stack.append(card)
    return stack
  }
  if (!rows.length) {
    card.append(el("p", "muted", "Nothing matches that filter."))
    stack.append(card)
    return stack
  }
  card.append(progressTable(rows, redraw))
  stack.append(card)
  return stack
}

function summaryCard(title: string, row: ProgressSummary): HTMLElement {
  const card = el("section", "card progress-card")
  card.append(el("p", "kicker", title))
  card.append(el("p", "progress-stat", `${formatCount(row.xpEvents)} XP`))
  const bits = [row.xpPct > 0 ? formatXp(row.xpPct) : "No percent on these lines", `${formatCount(row.aa)} AA`]
  card.append(el("p", "", bits.join(" · ")))
  const levels = [`${formatCount(row.levelUps)} up`, `${formatCount(row.levelDowns)} down`]
  if (row.xpLosses) levels.push(`${formatCount(row.xpLosses)} XP lost`)
  card.append(el("p", "muted", levels.join(" · ")))
  card.append(el("p", "faint", `${formatDuration(row.activeMs)} active · ${formatRate(row.xpEvents, row.activeMs)} XP/hr · ${formatRate(row.aa, row.activeMs)} AA/hr`))
  return card
}

function progressTable(rows: ProgressRow[], redraw: () => void): HTMLElement {
  const scroll = el("div", "table-scroll")
  const table = el("table")
  const head = document.createElement("thead")
  const tr = document.createElement("tr")
  tr.append(
    sortHeader("label", group === "day" ? "Day" : "Zone", redraw),
    sortHeader("xp", "XP", redraw),
    sortHeader("pct", "Percent", redraw),
    sortHeader("aa", "AA", redraw),
    sortHeader("levels", "Levels", redraw),
    sortHeader("losses", "XP lost", redraw),
    sortHeader("active", "Active", redraw)
  )
  head.append(tr)
  const body = document.createElement("tbody")
  for (const row of rows) {
    const line = document.createElement("tr")
    line.append(
      cell(row.label),
      num(formatCount(row.xpEvents)),
      num(row.xpPct > 0 ? formatXp(row.xpPct) : "—"),
      num(formatCount(row.aa)),
      num(`${row.levelUps} up · ${row.levelDowns} down`),
      num(formatCount(row.xpLosses)),
      num(`${formatDuration(row.activeMs)} · ${formatRate(row.xpEvents, row.activeMs)}/hr`)
    )
    body.append(line)
  }
  table.append(head, body)
  scroll.append(table)
  return scroll
}

function sortHeader(key: ProgressSortKey, label: string, redraw: () => void): HTMLTableCellElement {
  const th = document.createElement("th")
  th.scope = "col"
  if (sortKey === key) th.setAttribute("aria-sort", sortDir < 0 ? "descending" : "ascending")
  const button = el("button", "ghost th-btn", `${label}${sortKey === key ? (sortDir < 0 ? " ↓" : " ↑") : ""}`) as HTMLButtonElement
  bindPress(button, progressControlId("sort", key), () => {
    if (sortKey === key) sortDir = sortDir === 1 ? -1 : 1
    else {
      sortKey = key
      sortDir = key === "label" ? 1 : -1
    }
    redraw()
  })
  th.append(button)
  return th
}

function motePane(data: Snapshot["progression"], redraw: () => void): HTMLElement {
  const stack = el("div", "stack")
  const ownedMotes = data.motes.filter((row) => row.kind === "mote").reduce((sum, row) => sum + row.owned, 0)
  const ownedFragments = data.motes.filter((row) => row.kind === "fragment").reduce((sum, row) => sum + row.owned, 0)
  const sessionDrops = data.motes.reduce((sum, row) => sum + row.session, 0)
  const cards = el("div", "progress-cards")
  cards.append(statCard("Motes owned", String(ownedMotes), "Worn, bags, and bank"))
  cards.append(statCard("Fragments owned", String(ownedFragments), "Worn, bags, and bank"))
  cards.append(statCard("Drops this session", String(sessionDrops), "Loot lines, by exact name"))
  stack.append(cards)
  const bar = el("div", "row")
  bar.append(choices(
    [["name", "Name"], ["owned", "Owned"], ["session", "Session"], ["today", "Today"], ["total", "All drops"]] as ["name" | "owned" | "session" | "today" | "total", string][],
    moteSort,
    (next) => {
      if (moteSort === next) moteDir = moteDir === 1 ? -1 : 1
      else {
        moteSort = next
        moteDir = next === "name" ? 1 : -1
      }
      redraw()
    },
    "mote-sort"
  ))
  bar.append(filterField("motes", "Filter motes and fragments", redraw))
  stack.append(bar)
  const rows = data.motes
    .filter((row) => matchesQuery(row.name, filters.motes))
    .sort((a, b) => moteCompare(a, b) * moteDir || a.name.localeCompare(b.name))
  const card = el("section", "card")
  card.append(el("p", "kicker", "Motes and fragments"))
  if (!data.motes.length) {
    card.append(el("p", "muted", "No mote or fragment names in the log loot lines or the inventory export yet."))
    stack.append(card)
    return stack
  }
  if (!rows.length) card.append(el("p", "muted", "Nothing matches that filter."))
  else card.append(moteTable(rows, redraw))
  stack.append(card)
  return stack
}

function moteCompare(a: MoteRow, b: MoteRow): number {
  if (moteSort === "name") return a.name.localeCompare(b.name)
  return a[moteSort] - b[moteSort]
}

function moteTable(rows: MoteRow[], redraw: () => void): HTMLElement {
  const scroll = el("div", "table-scroll")
  const table = el("table")
  const head = document.createElement("thead")
  const tr = document.createElement("tr")
  for (const label of ["Item", "Kind", "Worn", "Bags", "Bank", "Owned", "Session", "Today", "All drops", ""]) {
    const th = document.createElement("th")
    th.scope = "col"
    th.textContent = label
    tr.append(th)
  }
  head.append(tr)
  const body = document.createElement("tbody")
  for (const row of rows) {
    const line = document.createElement("tr")
    line.append(
      cell(row.name),
      cell(row.kind === "mote" ? "Mote" : "Fragment"),
      num(String(row.worn)),
      num(String(row.bags)),
      num(String(row.bank)),
      num(String(row.owned)),
      num(String(row.session)),
      num(String(row.today)),
      num(String(row.total))
    )
    const action = document.createElement("td")
    if (row.zones.length) {
      const button = el("button", "ghost", openMotes.has(row.name) ? "Hide zones" : "Zones") as HTMLButtonElement
      bindPress(button, progressControlId("zones", row.name), () => {
        if (openMotes.has(row.name)) openMotes.delete(row.name)
        else openMotes.add(row.name)
        redraw()
      })
      action.append(button)
    }
    line.append(action)
    body.append(line)
    if (openMotes.has(row.name) && row.zones.length) {
      const extra = document.createElement("tr")
      const td = document.createElement("td")
      td.colSpan = 10
      td.append(el("p", "faint", row.zones.map((zone) => `${zone.zone}: ${zone.count}`).join(" · ")))
      extra.append(td)
      body.append(extra)
    }
  }
  table.append(head, body)
  scroll.append(table)
  return scroll
}

function skillPane(data: Snapshot["progression"], redraw: () => void): HTMLElement {
  const stack = el("div", "stack")
  stack.append(filterField("skills", "Filter tradeskills", redraw))
  const board = tradeskillBoard(data.skills, filters.skills)
  if (board.state === "empty") {
    stack.append(el("p", "muted", "No tradeskill lines yet."))
    return stack
  }
  if (board.state === "filtered") {
    stack.append(el("p", "muted", "Nothing matches that filter."))
    return stack
  }
  const grid = el("div", "skill-grid")
  for (const row of board.rows) grid.append(skillCard(row))
  stack.append(grid)
  return stack
}

function skillCard(row: SkillRow): HTMLElement {
  const card = el("section", "card skill-card")
  card.append(el("p", "kicker", "Tradeskill"))
  card.append(el("h3", "", row.name))
  card.append(el("p", "progress-stat", row.highest == null ? "—" : String(row.highest)))
  card.append(el("p", "faint", "Highest observed. Cap is not in the bundled wiki data."))
  card.append(el("p", "muted", `${row.session} this session · ${row.today} today`))
  if (row.recent.length) {
    for (const gain of row.recent) {
      const when = gain.stamp.replace(/^[A-Za-z]{3} [A-Za-z]{3}\s+\d{1,2} /, "").replace(/ \d{4}$/, "")
      card.append(el("p", "faint", `${gain.level} at ${when}${gain.zone ? ` · ${gain.zone}` : ""}`))
    }
  }
  return card
}

function gearPane(data: Snapshot["progression"], redraw: () => void, send: (cmd: Command) => void): HTMLElement {
  const board = data.gear
  const stack = el("div", "stack")
  if (board.note) stack.append(el("p", "banner", board.note))
  stack.append(filterField("gear", "Filter slots and items", redraw))
  const query = filters.gear
  const slots = board.slots.filter((slot) => matchesQuery(`${slot.label} ${slot.name || "empty"}`, query))
  const slotCard = el("section", "card stack")
  slotCard.append(el("p", "kicker", "Equipped"))
  slotCard.append(el("h2", "", "Worn slots"))
  if (!board.slots.length) slotCard.append(el("p", "muted", "No inventory export is loaded, so worn slots are unknown."))
  else {
    const grid = el("div", "progress-slots")
    for (const slot of slots) grid.append(slotTile(slot, send))
    if (!slots.length) slotCard.append(el("p", "muted", "Nothing matches that filter."))
    else slotCard.append(grid)
  }
  stack.append(slotCard)
  stack.append(pickCard("In bags and bank", "Items the exaltation catalog says these classes can wear.", board.bagged.filter((row) => matchesQuery(row.name, query))))
  stack.append(pickCard("Looted equippable items", "Kept or stored drops whose slot is listed in the catalog. An open slot is one of your empty worn slots.", board.fresh.filter((row) => matchesQuery(row.name, query))))
  return stack
}

function slotTile(slot: GearSlotRow, send: (cmd: Command) => void): HTMLElement {
  const tile = el("div", slot.empty ? "progress-slot empty" : "progress-slot")
  tile.append(el("p", "kicker", slot.label))
  tile.append(el("p", "", slot.empty ? "Empty" : slot.name || "Empty"))
  if (!slot.empty && slot.slots.length) tile.append(el("p", "faint", slot.slots.join(", ")))
  if (slot.wiki && slot.name) tile.append(wikiLink("Wiki", slot.wiki, send, "faint"))
  return tile
}

function pickCard(title: string, detail: string, rows: GearPick[]): HTMLElement {
  const card = el("section", "card stack")
  card.append(el("p", "kicker", title))
  card.append(el("p", "faint", detail))
  if (!rows.length) {
    card.append(el("p", "muted", "Nothing listed for the current classes."))
    return card
  }
  const scroll = el("div", "table-scroll")
  const table = el("table")
  const body = document.createElement("tbody")
  for (const row of rows) {
    const line = document.createElement("tr")
    const name = document.createElement("td")
    name.append(el("strong", "", row.name))
    if (row.openSlot) name.append(el("span", "tag good", "Open slot"))
    if (row.inSession) name.append(el("span", "tag", "This session"))
    line.append(name, cell(row.slots.join(", ") || "—"), cell(row.zone || row.where), num(String(row.count)))
    body.append(line)
  }
  table.append(body)
  scroll.append(table)
  card.append(scroll)
  return card
}

function statCard(title: string, value: string, detail: string): HTMLElement {
  const card = el("section", "card progress-card")
  card.append(el("p", "kicker", title))
  card.append(el("p", "progress-stat", value))
  card.append(el("p", "faint", detail))
  return card
}

function filterField(id: Pane, placeholder: string, redraw: () => void): HTMLInputElement {
  const field = document.createElement("input")
  field.type = "search"
  field.id = `progress-filter-${id}`
  field.placeholder = placeholder
  field.value = filters[id]
  field.setAttribute("aria-label", placeholder)
  field.addEventListener("input", () => {
    filters[id] = field.value
    redraw()
  })
  return field
}

function choices<T extends string>(items: [T, string][], current: T, pick: (next: T) => void, groupName: string): HTMLElement {
  const row = el("div", "row filters")
  for (const [id, label] of items) {
    const button = el("button", "ghost", label) as HTMLButtonElement
    button.setAttribute("aria-pressed", current === id ? "true" : "false")
    bindPress(button, progressControlId(groupName, id), () => pick(id))
    row.append(button)
  }
  return row
}

/**
 * Act on pointerdown so a snapshot redraw between mousedown and mouseup cannot drop the press.
 * Keyboard activation still arrives as a click, and that click is ignored when the pointer already ran.
 */
function bindPress(button: HTMLButtonElement, id: string, run: () => void) {
  button.id = id
  button.type = "button"
  let fromPointer = false
  button.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return
    fromPointer = true
    run()
  })
  button.addEventListener("click", () => {
    if (fromPointer) {
      fromPointer = false
      return
    }
    run()
  })
}

function formatCount(value: number): string {
  return Number.isFinite(value) ? String(value) : "0"
}

function formatRate(count: number, activeMs: number): string {
  const rate = perHour(count, activeMs)
  if (rate == null) return "—"
  if (rate >= 100) return String(Math.round(rate))
  return rate.toFixed(1)
}

function cell(text: string): HTMLTableCellElement {
  const td = document.createElement("td")
  td.textContent = text
  return td
}

function num(text: string): HTMLTableCellElement {
  const td = cell(text)
  td.className = "num"
  return td
}

function el(tagName: string, className?: string, text?: string): HTMLElement {
  const node = document.createElement(tagName)
  if (className) node.className = className
  if (text) node.textContent = text
  return node
}
