import { CRAFT_CAP, type CraftMissing, type CraftRow } from "../shared/crafting"
import type { Snapshot } from "../shared/view"

/** Kept across redraws. */
let find = ""
let skill = ""

export function craftView(s: Snapshot): HTMLElement {
  const wrap = el("div", "stack")
  const { crafting } = s
  const head = el("section", "card")
  head.append(el("p", "kicker", "Crafting"), el("h2", "", "What your bags can make"))
  wrap.append(head)
  if (!crafting.ready) {
    head.append(el("p", "muted", "Type /outputfile inventory in game. Chronicle matches your bags and bank against the wiki's tradeskill recipes."))
    return wrap
  }
  if (s.inventoryWhen) head.append(el("p", "faint", `From your inventory export of ${s.inventoryWhen}.${s.inventoryStale ? " It is old. Type /outputfile inventory for a fresh one." : ""}`))
  const lists = el("div", "stack")
  const fill = () => lists.replaceChildren(
    listCard("Craftable now", crafting.now, crafting.nowTotal, "Nothing you hold makes a full recipe."),
    listCard("1 away", crafting.away, crafting.awayTotal, "No recipe is one component short.")
  )
  head.append(filters([...crafting.now, ...crafting.away], fill))
  head.append(el("p", "faint", "Counts loose items in your bags, bank, shared bank, and tradeskill depot. Worn, upgraded (+1 and up), and socketed items are left alone. The forge, kit, or oven is named but not checked, and neither is your skill."))
  fill()
  wrap.append(lists, rules())
  return wrap
}

function filters(rows: CraftRow[], changed: () => void): HTMLElement {
  const box = el("div", "row craft-filters")
  const input = document.createElement("input")
  input.id = "craft-find"
  input.type = "search"
  input.placeholder = "Find a product or component"
  input.setAttribute("aria-label", input.placeholder)
  input.value = find
  input.addEventListener("input", () => {
    find = input.value
    changed()
  })
  const menu = document.createElement("select")
  menu.id = "craft-skill"
  menu.setAttribute("aria-label", "Tradeskill")
  const skills = [...new Set(rows.map((row) => row.skill))].sort()
  if (skill && !skills.includes(skill)) skills.push(skill)
  for (const name of ["", ...skills]) {
    const option = document.createElement("option")
    option.value = name
    option.textContent = name || "All tradeskills"
    option.selected = name === skill
    menu.append(option)
  }
  menu.addEventListener("change", () => {
    skill = menu.value
    changed()
  })
  box.append(input, menu)
  return box
}

function shown(rows: CraftRow[]): CraftRow[] {
  const text = find.trim().toLowerCase()
  return rows.filter((row) => (!skill || row.skill === skill) && (!text || [row.product, ...row.parts.flatMap((part) => [part.name, ...part.others])].some((name) => name.toLowerCase().includes(text))))
}

function listCard(title: string, all: CraftRow[], total: number, none: string): HTMLElement {
  const rows = shown(all)
  const card = el("section", "card")
  card.append(el("p", "kicker", `${title} (${rows.length === all.length ? total : rows.length})`))
  if (total > CRAFT_CAP) card.append(el("p", "faint", `The first ${CRAFT_CAP} of ${total} are listed.`))
  if (!rows.length) card.append(el("p", "muted", all.length ? "Nothing matches the filter." : none))
  for (const row of rows) card.append(recipe(row))
  return card
}

function recipe(row: CraftRow): HTMLElement {
  const node = el("div", "craft-row")
  const head = el("div", "spread")
  const title = el("div")
  title.append(link(row.product, row.url))
  const facts = [row.skill, row.trivial == null ? "trivial unknown" : `trivial ${row.trivial}`]
  if (row.stations.length) facts.push(row.stations.join(" or "))
  if (row.yields > 1) facts.push(`makes ${row.yields}`)
  title.append(el("p", "faint", facts.join(" · ")))
  head.append(title)
  if (row.times) head.append(el("b", "craft-times", `× ${row.times.toLocaleString("en-US")}`))
  node.append(head)
  if (row.missing) node.append(missing(row.missing))
  const parts = el("p", "craft-parts")
  row.parts.forEach((part, i) => {
    if (i) parts.append(", ")
    const chip = el("span", part.have >= part.need ? "craft-have" : "craft-short", `${part.need} × ${part.name}${part.tool ? " (returned)" : ""}`)
    chip.title = [`You have ${part.have}.`, part.places.join(", "), part.others.length ? `Also works: ${part.others.join(", ")}` : ""].filter(Boolean).join(" ")
    parts.append(chip)
  })
  node.append(parts)
  for (const text of row.warnings) node.append(el("p", "craft-warn", text))
  return node
}

function missing(part: CraftMissing): HTMLElement {
  const box = el("div", "craft-missing")
  const top = el("p", "")
  top.append(`Missing ${part.short} × `, link(part.name, part.url))
  if (part.others.length) top.append(` (or ${part.others.join(", ")})`)
  box.append(top)
  const source = (label: string, rows: string[], more: number) => {
    if (rows.length) box.append(el("p", "faint", `${label}: ${rows.join(", ")}${more ? `, and ${more} more` : ""}`))
  }
  if (part.craftable) box.append(el("p", "craft-good", "You can make this one now."))
  source("Sold by", part.sold, part.moreSold)
  source("Drops from", part.drops, part.moreDrops)
  const how = part.how.filter((word) => !(word === "Bought" && part.sold.length) && !(word === "Dropped" && part.drops.length))
  if (how.length) box.append(el("p", "faint", `Also ${how.join(", ").toLowerCase()}.`))
  if (!how.length && !part.sold.length && !part.drops.length && !part.craftable) box.append(el("p", "faint", "The wiki does not say where it comes from."))
  if (part.noTrade) box.append(el("p", "craft-warn", "No Trade: you have to get it yourself."))
  return box
}

function rules(): HTMLElement {
  const card = el("section", "card")
  card.append(el("p", "kicker", "Attuned items"))
  const list = el("ul", "")
  for (const text of [
    "An attunable item can attune to whoever receives it in a trade, and then cannot be traded again. Check it in game before you plan to sell it.",
    "Exaltations in an item you trade are attuned when the trade completes.",
    "Attuned items cannot go into the tradeskill depot.",
    "The inventory export does not show what is attuned. Only items the wiki marks Attunable get a warning here, and its list is not complete."
  ]) list.append(el("li", "", text))
  card.append(list, el("p", "faint", "Recipes, sources, and patch notes: EverQuest Legends Wiki (eqlwiki.com), CC BY-SA 4.0."))
  return card
}

function link(text: string, href: string | null): HTMLElement {
  if (!href) return el("b", "", text)
  const node = document.createElement("a")
  node.href = href
  node.target = "_blank"
  node.rel = "noreferrer"
  node.textContent = text
  return node
}

function el(tagName: string, className?: string, text?: string): HTMLElement {
  const node = document.createElement(tagName)
  if (className) node.className = className
  if (text) node.textContent = text
  return node
}
