import { FARM_UNKNOWN_ZONE, type FarmItem, type FarmView } from "../shared/farm"
import { formatActive, formatPerKill, formatPlatinum, formatRate } from "../shared/farmFormat"
import { formatTimelineClock } from "../shared/timeline"
import type { Command, Snapshot } from "../shared/view"

type Send = (cmd: Command) => void

const DROP_ROWS = 60

export function farmView(s: Snapshot, send: Send): HTMLElement {
  const farm = s.farm
  const wrap = el("div", "stack farm")
  wrap.append(header(farm, send))
  if (farm.state === "waiting") {
    wrap.append(el("p", "muted", s.logPath ? "Waiting for log lines. Rates start with the next kill, loot, or XP line." : "Choose a log in Settings to start the farm meter."))
    return wrap
  }
  wrap.append(rateCards(farm))
  if (farm.zones.length > 1 || (farm.zones[0] && farm.zones[0].zone !== FARM_UNKNOWN_ZONE)) wrap.append(zoneCard(farm))
  wrap.append(itemCard("Motes and fragments", farm.currency, farm.totals.kills, "No motes or fragments looted yet."))
  wrap.append(itemCard("Drops", farm.items, farm.totals.kills, "No other loot yet."))
  return wrap
}

function header(farm: FarmView, send: Send): HTMLElement {
  const card = el("section", "card")
  const top = el("div", "spread")
  const title = el("div", "")
  title.append(el("p", "kicker", "Farm"))
  title.append(el("h2", "", "Farming rates"))
  top.append(title)
  const controls = el("div", "row")
  // Ids let the redraw put keyboard focus back on the button.
  if (farm.state === "paused") controls.append(button("farm-resume", "Resume", () => send({ type: "farm", action: "resume" }), "primary"))
  else controls.append(button("farm-pause", "Pause", () => send({ type: "farm", action: "pause" }), "ghost", farm.state !== "running"))
  controls.append(button("farm-reset", "Reset", () => send({ type: "farm", action: "reset" }), "ghost", farm.state === "waiting"))
  top.append(controls)
  card.append(top)
  card.append(el("p", "", statusLine(farm)))
  card.append(el("p", "faint", `Rates use active time. A gap of more than ${Math.round(farm.afkGapMs / 60000)} minutes between log lines counts as AFK and is left out. A new play session starts the meter over.`))
  return card
}

export function statusLine(farm: FarmView): string {
  if (farm.state === "waiting") return "Not counting yet."
  const bits = [farm.state === "paused" ? `Paused at ${formatTimelineClock(farm.pausedAt)}` : `Counting since ${formatTimelineClock(farm.startedAt)}`]
  bits.push(`${formatActive(farm.totals.activeMs)} active`)
  if (farm.afkMs > 0) bits.push(`${formatActive(farm.afkMs)} AFK left out`)
  if (farm.zone !== FARM_UNKNOWN_ZONE) bits.push(farm.zone)
  return bits.join(" · ")
}

function rateCards(farm: FarmView): HTMLElement {
  const grid = el("div", "progress-cards farm-cards")
  const { totals, rates } = farm
  grid.append(stat("Kills / hr", formatRate(rates.kills), `${totals.kills} kills by you or your pet`))
  grid.append(stat("XP / hr", rates.xpPct == null ? "—" : `${formatRate(rates.xpPct, 2)}%`, `${totals.xpPct.toFixed(2)}% of a level`))
  grid.append(stat("AA / hr", formatRate(rates.aa, 2), `${totals.aa} ability ${totals.aa === 1 ? "point" : "points"}`))
  grid.append(stat("Motes / hr", formatRate(rates.motes), `${totals.motes} ${totals.motes === 1 ? "mote" : "motes"}`))
  grid.append(stat("Fragments / hr", formatRate(rates.fragments), `${totals.fragments} ${totals.fragments === 1 ? "fragment" : "fragments"}`))
  grid.append(stat("Platinum / hr", formatRate(rates.platinum, 2), `${formatPlatinum(totals.copper)} pp from corpses`))
  return grid
}

function zoneCard(farm: FarmView): HTMLElement {
  const card = el("section", "card")
  card.append(el("p", "kicker", "By zone"))
  const table = el("table", "")
  table.append(headRow(["Zone", "Active", "Kills / hr", "XP / hr", "AA / hr", "Motes / hr", "Plat / hr"]))
  const body = el("tbody", "")
  for (const zone of farm.zones) {
    const tr = el("tr", "")
    tr.append(td(zone.zone))
    tr.append(num(formatActive(zone.activeMs)))
    tr.append(num(formatRate(zone.rates.kills)))
    tr.append(num(zone.rates.xpPct == null ? "—" : `${formatRate(zone.rates.xpPct, 2)}%`))
    tr.append(num(formatRate(zone.rates.aa, 2)))
    tr.append(num(formatRate(zone.rates.motes)))
    tr.append(num(formatRate(zone.rates.platinum, 2)))
    body.append(tr)
  }
  table.append(body)
  card.append(scroll(table))
  return card
}

function itemCard(title: string, rows: FarmItem[], kills: number, empty: string): HTMLElement {
  const card = el("section", "card")
  card.append(el("p", "kicker", title))
  if (!rows.length) {
    card.append(el("p", "muted", empty))
    return card
  }
  const table = el("table", "")
  table.append(headRow(["Item", "Count", "Drops", "Per hour", kills > 0 ? "Per kill" : "Per kill (no kills yet)"]))
  const body = el("tbody", "")
  for (const row of rows.slice(0, DROP_ROWS)) {
    const tr = el("tr", "")
    tr.append(td(row.name))
    tr.append(num(row.count.toLocaleString("en-US")))
    tr.append(num(row.drops.toLocaleString("en-US")))
    tr.append(num(formatRate(row.perHour)))
    tr.append(num(formatPerKill(row.perKill)))
    body.append(tr)
  }
  table.append(body)
  card.append(scroll(table))
  if (rows.length > DROP_ROWS) card.append(el("p", "faint", `Showing ${DROP_ROWS} of ${rows.length}, most first.`))
  return card
}

function stat(title: string, value: string, detail: string): HTMLElement {
  const card = el("section", "card progress-card")
  card.append(el("p", "kicker", title))
  card.append(el("p", "progress-stat", value))
  card.append(el("p", "faint", detail))
  return card
}

function headRow(labels: string[]): HTMLElement {
  const thead = el("thead", "")
  const tr = el("tr", "")
  labels.forEach((label, i) => {
    const th = el("th", i === 0 ? "" : "num", label)
    tr.append(th)
  })
  thead.append(tr)
  return thead
}

function scroll(table: HTMLElement): HTMLElement {
  const wrap = el("div", "table-scroll")
  wrap.append(table)
  return wrap
}

function td(text: string): HTMLElement {
  return el("td", "", text)
}

function num(text: string): HTMLElement {
  return el("td", "num", text)
}

function button(id: string, text: string, onClick: () => void, kind: "primary" | "ghost", disabled = false): HTMLButtonElement {
  const node = el("button", kind === "primary" ? "btn primary" : "ghost", text) as HTMLButtonElement
  node.id = id
  node.type = "button"
  node.disabled = disabled
  node.addEventListener("click", onClick)
  return node
}

function el(tagName: string, className?: string, text?: string): HTMLElement {
  const node = document.createElement(tagName)
  if (className) node.className = className
  if (text) node.textContent = text
  return node
}
