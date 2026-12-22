import { amountText, beforeText, deathText, entryText, killerName, RECAP_MS, type DeathEntry, type DeathRecap } from "../shared/deaths"
import type { Command, Snapshot } from "../shared/view"
import { copyButton } from "./clipboard"

const SECONDS = RECAP_MS / 1000

export function deathView(s: Snapshot, send: (cmd: Command) => void): HTMLElement {
  const wrap = el("div", "stack")
  const { list, selected } = s.deaths
  if (!selected) {
    const card = el("section", "card")
    card.append(el("p", "kicker", "Deaths"), el("h2", "", "No deaths in this log"), el("p", "muted", `When you die, the last ${SECONDS} seconds are kept here: hits, spells, heals, and buffs that wore off.`))
    wrap.append(card)
    return wrap
  }
  wrap.append(recapCard(selected))
  if (list.length > 1) {
    const card = el("section", "card")
    card.append(el("p", "kicker", `Last ${list.length} deaths`))
    const rows = el("div", "death-list")
    for (const [i, row] of list.entries()) {
      const node = document.createElement("button")
      node.type = "button"
      node.id = `death-${row.id}`
      node.className = "ghost death-pick"
      node.setAttribute("aria-pressed", row.id === selected.id ? "true" : "false")
      node.append(el("b", "", killerName(row)), el("span", "faint", [when(row.t), row.zone].filter(Boolean).join(" · ")), el("span", "", `${row.damage.toLocaleString("en-US")} damage`))
      // The newest row follows the next death too.
      node.addEventListener("click", () => send({ type: "select-death", id: i === 0 ? null : row.id }))
      rows.append(node)
    }
    card.append(rows)
    wrap.append(card)
  }
  return wrap
}

function recapCard(death: DeathRecap): HTMLElement {
  const card = el("section", "card")
  const head = el("div", "spread")
  const title = el("div")
  title.append(el("p", "kicker", "Death recap"), el("h2", "", `Killed by ${killerName(death)}`), el("p", "faint", [when(death.t), death.zone].filter(Boolean).join(" · ")))
  head.append(title, copyButton("death-copy", "Copy for Discord", () => deathText(death)))
  card.append(head)
  const totals = [`${death.damage.toLocaleString("en-US")} damage taken`, `${death.healing.toLocaleString("en-US")} healed`]
  if (death.avoided) totals.push(`${death.avoided} ${death.avoided === 1 ? "swing" : "swings"} missed or avoided`)
  card.append(el("p", "", `Last ${SECONDS} seconds: ${totals.join(", ")}.`))
  if (death.sources.length > 1) {
    card.append(el("p", "muted", `Damage by source: ${death.sources.slice(0, 6).map((row) => `${row.name} ${row.damage.toLocaleString("en-US")}`).join(", ")}${death.sources.length > 6 ? `, and ${death.sources.length - 6} more` : ""}.`))
  }
  if (!death.entries.length) {
    card.append(el("p", "muted", "The log has no hits, heals, or buff changes in that time."))
    return card
  }
  const table = el("table", "death-table")
  const top = el("tr")
  for (const label of ["Before", "Time", "Source", "What", "Amount"]) top.append(el("th", "", label))
  const thead = el("thead")
  thead.append(top)
  const body = el("tbody")
  for (const row of death.entries) body.append(entryRow(row, death))
  table.append(thead, body)
  const scroll = el("div", "table-scroll")
  scroll.append(table)
  card.append(scroll)
  if (!death.entries.some((row) => row.fatal)) card.append(el("p", "faint", "No hit in the log explains this death."))
  card.append(el("p", "faint", "The log does not show your health, so only amounts are listed. Lines in the same second keep the log's order."))
  return card
}

function entryRow(row: DeathEntry, death: DeathRecap): HTMLElement {
  const tr = el("tr", `death-${row.kind}${row.fatal ? " death-fatal" : ""}`)
  const what = el("td", "", entryText(row))
  if (row.fatal) what.append(el("span", "tag warn", "Fatal hit"))
  const amount = el("td", "death-amount", amountText(row))
  if (row.overheal) amount.append(el("span", "faint", ` (${row.overheal.toLocaleString("en-US")} over)`))
  tr.append(el("td", "faint", beforeText(row, death)), el("td", "faint", clock(row.t)), el("td", "", row.source || (row.kind === "damage" ? "Unknown" : "")), what, amount)
  return tr
}

const clock = (t: number) => new Date(t).toLocaleTimeString("en-GB")
const when = (t: number) => new Date(t).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "medium" })

function el(tagName: string, className?: string, text?: string): HTMLElement {
  const node = document.createElement(tagName)
  if (className) node.className = className
  if (text) node.textContent = text
  return node
}
