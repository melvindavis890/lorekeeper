import { MAX_TARGET, type MaterialCount, type UpgradeRow, type UpgradeSetView, type UpgradeView } from "../shared/upgrades"
import type { Command, Snapshot } from "../shared/view"

type Send = (cmd: Command) => void

/** The name typed for a new set. */
let draft = ""

export function upgradeView(s: Snapshot, send: Send): HTMLElement {
  const { upgrades } = s
  const wrap = el("div", "stack upgrades")
  const set = upgrades.sets.find((row) => row.id === upgrades.selected)
  wrap.append(header(s, upgrades))
  if (!upgrades.ready || !set) return wrap
  wrap.append(setCard(upgrades, send))
  wrap.append(planCard(upgrades, set))
  wrap.append(slotCard(upgrades, set, send))
  wrap.append(el("p", "faint", "Upgrade costs: EverQuest Legends Wiki (eqlwiki.com), CC BY-SA 4.0."))
  return wrap
}

function header(s: Snapshot, upgrades: UpgradeView): HTMLElement {
  const card = el("section", "card")
  card.append(el("p", "kicker", "Upgrades"), el("h2", "", "Mote and +11 planner"))
  if (!upgrades.ready) {
    card.append(el("p", "muted", "Type /outputfile inventory in game. Lorekeeper reads your gear, motes, and fragments from that file."))
    return card
  }
  if (s.inventoryWhen) card.append(el("p", "faint", `From your inventory export of ${s.inventoryWhen}.${s.inventoryStale ? " It is old. Type /outputfile inventory for a fresh one." : ""}`))
  const chips = el("div", "upgrade-held")
  for (const row of upgrades.held) {
    const chip = el("span", "upgrade-chip", `${row.count.toLocaleString("en-US")} × ${row.name}`)
    chip.title = `${row.points} ${row.points === 1 ? "point" : "points"} each. Works on an item up to +${row.maxTier}.`
    chips.append(chip)
  }
  const special = [upgrades.advance, ...upgrades.beyond.filter((row) => row.name !== upgrades.advance.name)]
  for (const row of special) if (row.count) chips.append(el("span", "upgrade-chip", `${row.count} × ${row.name}`))
  card.append(chips.childElementCount ? chips : el("p", "muted", "No motes or fragments in this export."))
  if (upgrades.advance.count) card.append(el("p", "", `Each ${upgrades.advance.name} raises one item a full tier, up to +10. It saves the most on a +9 item, which needs 512 points. +10 to +11 also takes one, so the plan below keeps them for that.`))
  card.append(el("p", "faint", "The export does not show progress inside a tier. Costs are counted from the start of each tier, so you may need less."))
  return card
}

function setCard(upgrades: UpgradeView, send: Send): HTMLElement {
  const card = el("section", "card")
  card.append(el("p", "kicker", "Loadouts"))
  const table = el("table", "upgrade-table")
  table.append(head(["Loadout", "Average tier", "Target", "You can afford now", "Still missing", ""]))
  const body = el("tbody")
  for (const set of upgrades.sets) body.append(setRow(set, set.id === upgrades.selected, send))
  table.append(body)
  card.append(scroll(table))
  const form = document.createElement("form")
  form.className = "row upgrade-save"
  const field = document.createElement("input")
  field.id = "upgrade-name"
  field.maxLength = 40
  field.placeholder = "Name, such as Melee"
  field.setAttribute("aria-label", "Loadout name")
  field.value = draft
  field.addEventListener("input", () => {
    draft = field.value
  })
  const save = button("upgrade-save", "Save worn gear as a loadout", () => undefined)
  save.type = "submit"
  form.append(field, save)
  form.addEventListener("submit", (event) => {
    event.preventDefault()
    const name = field.value.trim()
    if (!name) return field.focus()
    draft = ""
    field.value = ""
    field.blur()
    send({ type: "upgrade-save", name })
  })
  card.append(form, el("p", "faint", "Each row spends all your motes on that loadout alone. Compare rows to see where they go furthest."))
  return card
}

function setRow(set: UpgradeSetView, current: boolean, send: Send): HTMLElement {
  const tr = el("tr", current ? "upgrade-current" : "")
  const name = el("td")
  const pick = button(`upgrade-view-${set.id}`, set.name, () => send({ type: "upgrade-view", id: set.id }))
  pick.setAttribute("aria-pressed", current ? "true" : "false")
  name.append(pick, el("p", "faint", `${set.items} ${set.items === 1 ? "item" : "items"}${set.notFound ? `, ${set.notFound} not in the export` : ""}`))
  const target = el("td")
  const menu = document.createElement("select")
  menu.id = `upgrade-target-${set.id}`
  menu.setAttribute("aria-label", `Target tier for ${set.name}`)
  for (let tier = 1; tier <= MAX_TARGET; tier++) {
    const option = document.createElement("option")
    option.value = String(tier)
    option.textContent = `+${tier}`
    option.selected = tier === set.target
    menu.append(option)
  }
  menu.addEventListener("change", () => send({ type: "upgrade-target", id: set.id, target: Number(menu.value) }))
  target.append(menu)
  const gains = el("td", "", set.gains ? `${set.gains} ${set.gains === 1 ? "tier" : "tiers"}` : "Nothing yet")
  gains.append(el("p", "faint", `${set.done} of ${set.items} at the target after that`))
  const actions = el("td")
  if (set.id !== "worn") actions.append(button(`upgrade-delete-${set.id}`, "Delete", () => send({ type: "upgrade-delete", id: set.id })))
  tr.append(name, el("td", "", `+${set.averageTier.toFixed(1)}`), target, gains, materials(set.missing, "Nothing"), actions)
  return tr
}

function planCard(upgrades: UpgradeView, set: UpgradeSetView): HTMLElement {
  const card = el("section", "card")
  card.append(el("p", "kicker", `Spend now: ${set.name}`))
  const rows = upgrades.rows.filter((row) => row.planTo > row.tier)
  if (!rows.length) {
    card.append(el("p", "muted", set.items && set.done === set.items ? `Every item is at +${set.target} or higher.` : "You do not hold enough for the next tier of any item here."))
    return card
  }
  card.append(el("p", "faint", "The cheapest tier goes first, so the same motes buy the most tiers. Merge in the order shown: a low mote stops working once the item passes its limit."))
  const table = el("table", "upgrade-table")
  table.append(head(["Item", "Upgrade", "Use"]))
  const body = el("tbody")
  for (const row of rows) {
    const tr = el("tr")
    tr.append(itemCell(row), el("td", "num-left", `+${row.tier} → +${row.planTo}`), materials(row.spend, ""))
    body.append(tr)
  }
  table.append(body)
  card.append(scroll(table))
  return card
}

function slotCard(upgrades: UpgradeView, set: UpgradeSetView, send: Send): HTMLElement {
  const card = el("section", "card")
  card.append(el("p", "kicker", "By slot"), el("p", "faint", `What each item needs on its own, if you spent everything on it. Target +${set.target}.`))
  const table = el("table", "upgrade-table")
  table.append(head(["Item", "Next tier", "Can reach", "Missing for next tier", `Missing for +${set.target}`, ""]))
  const body = el("tbody")
  upgrades.rows.forEach((row, i) => {
    const tr = el("tr", row.skipped ? "upgrade-skipped" : "")
    const finished = row.tier >= set.target
    const next = el("td", "", finished ? "At target" : row.nextCost ? `${row.nextHave} of ${row.nextCost} points` : "+11 takes two raid items")
    const action = el("td")
    action.append(button(`upgrade-skip-${i}`, row.skipped ? "Put back" : "Leave out", () => send({ type: "upgrade-skip", item: row.name, on: !row.skipped })))
    tr.append(itemCell(row), next, el("td", "", `+${row.reach}`), materials(row.missingNext, finished ? "" : "Ready"), materials(row.missingTarget, finished ? "" : "Ready"), action)
    body.append(tr)
  })
  table.append(body)
  card.append(scroll(table))
  return card
}

function itemCell(row: UpgradeRow): HTMLElement {
  const cell = el("td")
  cell.append(el("b", "", `${row.name}${row.tier ? ` +${row.tier}` : ""}`))
  const notes = [row.slot]
  if (!row.found) notes.push("not in the export")
  else if (!row.worn) notes.push("not worn")
  if (row.copies) notes.push(`${row.copies} spare ${row.copies === 1 ? "copy" : "copies"}`)
  cell.append(el("p", "faint", notes.join(" · ")))
  return cell
}

function materials(rows: MaterialCount[], none: string): HTMLElement {
  const cell = el("td")
  if (!rows.length) cell.textContent = none
  for (const row of rows) cell.append(el("div", "", `${row.count.toLocaleString("en-US")} × ${row.name}`))
  return cell
}

function head(labels: string[]): HTMLElement {
  const thead = el("thead")
  const tr = el("tr")
  for (const label of labels) tr.append(el("th", "", label))
  thead.append(tr)
  return thead
}

function scroll(table: HTMLElement): HTMLElement {
  const wrap = el("div", "table-scroll")
  wrap.append(table)
  return wrap
}

function button(id: string, text: string, onClick: () => void): HTMLButtonElement {
  const node = el("button", "ghost", text) as HTMLButtonElement
  node.id = id
  node.type = "button"
  node.addEventListener("click", onClick)
  return node
}

function el(tagName: string, className?: string, text?: string): HTMLElement {
  const node = document.createElement(tagName)
  if (className) node.className = className
  if (text) node.textContent = text
  return node
}
