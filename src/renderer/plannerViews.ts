import type { ExaltKind, PlanPick } from "../shared/exaltations"
import { debounce } from "../shared/debounce"
import type { Command, Snapshot } from "../shared/view"

type Send = (cmd: Command) => void

let exaltKind: "all" | ExaltKind = "all"
let exaltGroup: "all" | "socketed" | "owned" | "get" = "all"
let buildName = ""
let chaseItem = ""
let questPane: "tracked" | "zone" | "browser" = "tracked"
let questText = ""
let questZone = ""
let questGiver = ""
let questItem = ""
let questVelious = false
let raceQuery = ""
let raceOpen = ""

const KIND_LABEL: Record<ExaltKind, string> = { focus: "Focus", click: "Click", worn: "Worn", proc: "Proc" }
const STATUS_LABEL = { socketed: "Already socketed", owned: "Owned (socket now)", get: "Go get", none: "No legal effect" }

export function exaltationView(s: Snapshot, send: Send, redraw: () => void): HTMLElement {
  const plan = s.exaltations
  const wrap = el("div", "stack")
  const head = el("section", "card stack")
  head.append(el("p", "kicker", "Exaltation planner"))
  head.append(el("h2", "", plan.classes.filter(Boolean).join(" · ") || "Choose three classes"))
  head.append(el("p", "", `${plan.counts.socketed} already socketed · ${plan.counts.owned} owned · ${plan.counts.get} to go get`))
  head.append(el("p", "faint", "Focus is +1, Click is +2, Worn is +3, and Proc is +4. A pick is used only when all three classes can still wear the item."))
  if (plan.classNote) head.append(note(plan.classNote, "warn"))
  if (!s.gear) head.append(note(s.inventoryPrompt || "Run /outputfile inventory so the planner can see worn gear and the augmentation keyring.", "warn"))
  const counts = el("div", "row")
  for (const [id, label] of [["all", "All"], ["socketed", "Already socketed"], ["owned", "Owned"], ["get", "Go get"]] as const) {
    counts.append(button(label, () => {
      exaltGroup = id
      redraw()
    }, exaltGroup === id ? "primary" : "ghost"))
  }
  head.append(counts)
  const kinds = el("div", "row")
  for (const [id, label] of [["all", "Every slot"], ["focus", "Focus"], ["click", "Click"], ["worn", "Worn"], ["proc", "Proc"]] as const) {
    kinds.append(button(label, () => {
      exaltKind = id
      redraw()
    }, exaltKind === id ? "primary" : "ghost"))
  }
  head.append(kinds)
  const save = el("div", "row")
  const name = input("exalt-build-name", "Name this build", buildName, (value) => {
    buildName = value
  })
  save.append(name)
  save.append(button("Save build", () => {
    if (!buildName.trim()) return
    send({ type: "save-exalt-build", name: buildName.trim() })
  }, "primary"))
  save.append(button("Reset to current gear", () => send({ type: "reset-exalt-plan" }), "ghost"))
  head.append(save)
  if (plan.build) head.append(el("p", "muted", `Showing ${plan.build}.`))
  if (plan.rules.length) head.append(el("p", "faint", plan.rules[0]))
  if (plan.credit) head.append(el("p", "faint", plan.credit))
  wrap.append(head)
  if (s.exaltations && planPicks(plan.picks).length === 0 && s.gear) {
    wrap.append(el("p", "muted", "No worn items in the latest inventory export."))
  }
  for (const pick of planPicks(plan.picks)) wrap.append(pickCard(pick, send))
  if (plan.conflicts.length) {
    const card = el("section", "card stack")
    card.append(el("p", "kicker", "Conflicts"))
    for (const row of plan.conflicts) card.append(el("p", "", `${row.slotLabel}: ${row.reason}`))
    wrap.append(card)
  }
  wrap.append(buildsCard(s, send, redraw))
  wrap.append(chaseCard(s, send))
  return wrap
}

function planPicks(picks: PlanPick[]): PlanPick[] {
  return picks.filter((pick) => {
    if (exaltKind !== "all" && pick.kind !== exaltKind) return false
    if (exaltGroup === "all") return pick.status !== "none" || pick.conflict
    return pick.status === exaltGroup
  })
}

function pickCard(pick: PlanPick, send: Send): HTMLElement {
  const card = el("article", "card")
  const head = el("div", "spread")
  head.append(el("h3", "", `${pick.slotLabel} · ${pick.itemName}`))
  const tags = el("span", "raid-tags")
  tags.append(tag(KIND_LABEL[pick.kind], ""))
  tags.append(tag(STATUS_LABEL[pick.status], pick.status === "socketed" || pick.status === "owned" ? "good" : pick.status === "get" ? "warn" : ""))
  if (pick.lockedByLevel) tags.append(tag(`Needs +${pick.needsPlus}`, "warn"))
  if (pick.conflict) tags.append(tag("Conflict", "warn"))
  head.append(tags)
  card.append(head)
  if (pick.effectName) {
    card.append(el("p", "", pick.effectName))
    if (pick.description) card.append(el("p", "faint", pick.description))
    const where = [pick.sourceItem, pick.sourceZone].filter(Boolean).join(" · ")
    if (where) card.append(el("p", "muted", where))
    if (pick.conflict) card.append(el("p", "", pick.conflict))
    if (pick.wiki) card.append(linkButton("Effect", pick.wiki, send))
    if (pick.sourceUrl) card.append(linkButton("Source", pick.sourceUrl, send))
  } else card.append(el("p", "muted", "No exaltation in the wiki file fits this slot for all three classes."))
  if (pick.alternatives.length > 1) {
    const choose = document.createElement("select")
    choose.id = `exalt-${pick.slotKey}-${pick.kind}`.replace(/[^a-z0-9-]+/gi, "-")
    for (const alt of pick.alternatives) {
      const option = document.createElement("option")
      option.value = `${alt.effectId}|${alt.sourceItem}`
      option.textContent = `${alt.effectName} · ${alt.sourceItem}${alt.owned ? " · owned" : ""}`
      option.selected = alt.effectId === pick.effectId && alt.sourceItem === pick.sourceItem
      choose.append(option)
    }
    choose.addEventListener("change", () => {
      const [effectId, sourceItem] = choose.value.split("|")
      send({ type: "set-exalt-pick", slotKey: pick.slotKey, kind: pick.kind, effectId, sourceItem })
    })
    card.append(choose)
  }
  return card
}

function buildsCard(s: Snapshot, send: Send, redraw: () => void): HTMLElement {
  const card = el("section", "card stack")
  card.append(el("p", "kicker", "Saved builds"))
  const names = savedNames(s)
  if (!names.length) card.append(el("p", "muted", "Save the plan above to keep a named build."))
  for (const name of names) {
    const row = el("div", "spread")
    row.append(el("b", "", name))
    const actions = el("div", "row")
    actions.append(button("Use", () => send({ type: "use-exalt-build", name }), s.exaltations.build === name ? "primary" : "ghost"))
    actions.append(button("Delete", () => {
      if (buildName === name) buildName = ""
      send({ type: "delete-exalt-build", name })
      redraw()
    }, "ghost"))
    row.append(actions)
    card.append(row)
  }
  return card
}

function savedNames(s: Snapshot): string[] {
  return s.exaltations.builds || []
}

function chaseCard(s: Snapshot, send: Send): HTMLElement {
  const card = el("section", "card stack")
  card.append(el("p", "kicker", "Plan / chase list"))
  if (!s.exaltations.chase.length) card.append(el("p", "muted", "Nothing to chase. Socketed and owned effects are already in the export."))
  for (const entry of s.exaltations.chase) {
    const row = el("div", "spread")
    const text = el("div", "")
    text.append(el("b", "", entry.item))
    const bits = [entry.effect, entry.kind, entry.slot, entry.zone].filter(Boolean).join(" · ")
    if (bits) text.append(el("p", "faint", bits))
    row.append(text)
    const actions = el("div", "row")
    if (entry.url) actions.append(linkButton("Wiki", entry.url, send))
    if (!entry.manual) actions.append(button("Dismiss", () => send({ type: "dismiss-chase", item: entry.item, kind: entry.kind, slot: entry.slot }), "ghost"))
    row.append(actions)
    card.append(row)
  }
  const add = el("div", "row")
  add.append(input("chase-item", "Add an item to chase", chaseItem, (value) => {
    chaseItem = value
  }))
  add.append(button("Add", () => {
    if (!chaseItem.trim()) return
    const item = chaseItem.trim()
    chaseItem = ""
    send({ type: "add-chase", item, url: wikiUrl(item), effect: "" })
  }, "ghost"))
  card.append(add)
  return card
}

export function questView(s: Snapshot, send: Send, redraw: () => void): HTMLElement {
  const wrap = el("div", "stack")
  const head = el("section", "card stack")
  head.append(el("p", "kicker", "Quests"))
  head.append(el("h2", "", s.zone ? s.quests.zone || s.zone : "No zone yet"))
  const panes = el("div", "row")
  for (const [id, label] of [["tracked", "Tracked"], ["zone", "Current zone"], ["browser", "Browser"]] as const) {
    panes.append(button(label, () => {
      questPane = id
      redraw()
    }, questPane === id ? "primary" : "ghost"))
  }
  head.append(panes)
  if (questPane === "browser" || questPane === "zone") {
    head.append(input("quest-text", "Search quests", questText, (value) => {
      questText = value
      pushQuest(send)
    }))
    if (questPane === "browser") {
      head.append(input("quest-zone", "Zone", questZone, (value) => {
        questZone = value
        pushQuest(send)
      }))
    }
    head.append(input("quest-giver", "Quest giver", questGiver, (value) => {
      questGiver = value
      pushQuest(send)
    }))
    head.append(input("quest-item", "Item", questItem, (value) => {
      questItem = value
      pushQuest(send)
    }))
    head.append(button(questVelious ? "Hide Velious" : "Include Velious", () => {
      questVelious = !questVelious
      pushQuest(send)
      redraw()
    }, "ghost"))
  }
  if (s.quests.credit) head.append(el("p", "faint", s.quests.credit))
  head.append(el("p", "faint", "Loot lines tick a tracked item when the name matches. A sale does not. Mark done still works when the log never saw the drop."))
  wrap.append(head)
  const rows = questPane === "tracked" ? s.quests.tracked : questPane === "zone" ? s.quests.current : s.quests.results
  if (questPane === "tracked" && !rows.length) wrap.append(el("p", "muted", "Pin a quest from the browser or the current zone."))
  if (questPane === "zone" && !s.quests.zone) wrap.append(el("p", "muted", "Enter a zone in game so this list can follow the log."))
  if (questPane === "browser" && s.quests.resultCount > rows.length) {
    wrap.append(el("p", "faint", `Showing ${rows.length} of ${s.quests.resultCount}. Narrow the search to see the rest.`))
  }
  for (const quest of rows) wrap.append(questCard(quest, send))
  return wrap
}

const pushQuestSoon = debounce((send: Send) => {
  send({
    type: "search-quests",
    text: questText,
    zone: questPane === "zone" ? "" : questZone,
    giver: questGiver,
    item: questItem,
    includeVelious: questVelious
  })
}, 200)

function pushQuest(send: Send) {
  pushQuestSoon(send)
}

function questCard(quest: Snapshot["quests"]["tracked"][number], send: Send): HTMLElement {
  const card = el("article", "card stack")
  const head = el("div", "spread")
  head.append(el("h3", "", quest.name))
  const actions = el("div", "row")
  actions.append(button(quest.pinned ? "Unpin" : "Pin", () => send({ type: "toggle-quest-pin", id: quest.id }), quest.pinned ? "primary" : "ghost"))
  actions.append(button(quest.done ? "Mark not done" : "Mark done", () => send({ type: "set-quest-done", id: quest.id, done: !quest.done }), "ghost"))
  head.append(actions)
  card.append(head)
  const where = [...quest.zones.slice(0, 3), ...quest.givers.slice(0, 2)].filter(Boolean).join(" · ")
  if (where) card.append(el("p", "muted", where))
  if (quest.velious) card.append(tag("Velious", "warn"))
  if (quest.total) card.append(el("p", "faint", `${quest.have} of ${quest.total} listed items`))
  for (const item of quest.items.slice(0, 8)) {
    const line = el("p", "item")
    line.append(el("b", "", `${item.done ? "Done" : "Open"} · ${item.name}`))
    line.append(el("span", "faint", ` · ${item.role}${item.auto ? " · looted" : ""}`))
    line.append(button(item.done ? "Clear" : "Tick", () => send({ type: "set-quest-item", id: quest.id, name: item.name, done: !item.done }), "ghost"))
    card.append(line)
  }
  if (quest.items.length > 8) card.append(el("p", "faint", `${quest.items.length - 8} more items are on the wiki page.`))
  if (quest.url) card.append(linkButton("Wiki", quest.url, send))
  return card
}

export function raceView(s: Snapshot, send: Send, redraw: () => void): HTMLElement {
  const wrap = el("div", "stack")
  const head = el("section", "card stack")
  const done = s.races.rows.filter((race) => race.complete).length
  head.append(el("p", "kicker", "Race unlocks"))
  head.append(el("h2", "", `${done} / ${s.races.rows.length} unlocked`))
  head.append(el("p", "faint", s.races.note))
  head.append(input("race-search", "Find a race", raceQuery, (value) => {
    raceQuery = value
    redraw()
  }))
  if (s.races.credit) head.append(el("p", "faint", s.races.credit))
  wrap.append(head)
  const q = raceQuery.trim().toLowerCase()
  for (const race of s.races.rows) {
    if (q && !`${race.name} ${race.summary}`.toLowerCase().includes(q)) continue
    wrap.append(raceCard(race, send, redraw))
  }
  return wrap
}

function raceCard(race: Snapshot["races"]["rows"][number], send: Send, redraw: () => void): HTMLElement {
  const card = el("article", "card stack")
  const head = el("div", "spread")
  head.append(el("h2", "", race.name))
  head.append(tag(race.complete ? "Unlocked" : "Locked", race.complete ? "good" : ""))
  card.append(head)
  card.append(el("p", "", race.summary))
  const actions = el("div", "row")
  actions.append(button(race.unlocked ? "Mark locked" : "Mark unlocked", () => send({ type: "set-race-unlocked", raceId: race.id, unlocked: !race.unlocked }), "ghost"))
  if (race.unlockManual) actions.append(button("Follow the log", () => send({ type: "follow-race-log", raceId: race.id }), "ghost"))
  actions.append(linkButton("Guide", race.guideUrl, send))
  actions.append(linkButton("Wiki", race.url, send))
  card.append(actions)
  for (const faction of race.factions) {
    const block = el("div", "stack")
    const title = el("div", "spread")
    title.append(el("b", "", `${faction.name}${faction.optional ? " (optional)" : ""}`))
    title.append(el("span", "faint", `${faction.value} · ${faction.standing}${faction.manual ? " · manual" : ""}`))
    block.append(title)
    const bar = el("div", "bar")
    const fill = document.createElement("i")
    fill.style.width = `${faction.percent}%`
    bar.append(fill)
    block.append(bar)
    const field = document.createElement("input")
    field.type = "number"
    field.min = "-2000"
    field.max = "2000"
    field.step = "1"
    field.value = String(faction.value)
    field.id = `faction-${race.id}-${faction.name}`.replace(/[^a-z0-9-]+/gi, "-")
    field.addEventListener("change", () => {
      const value = Number(field.value)
      if (!Number.isFinite(value)) return
      send({ type: "set-faction", raceId: race.id, name: faction.name, value })
    })
    const tools = el("div", "row")
    tools.append(field)
    if (faction.manual) tools.append(button("Use log", () => send({ type: "clear-faction", raceId: race.id, name: faction.name }), "ghost"))
    tools.append(linkButton("Faction", faction.url, send))
    block.append(tools)
    card.append(block)
  }
  if (race.handIns.length || race.mobs.length || race.steps.length) {
    const more = el("details", "fold") as HTMLDetailsElement
    if (raceOpen === race.id) more.setAttribute("open", "")
    more.append(el("summary", "", "Hand-ins, mobs, and steps"))
    more.addEventListener("toggle", () => {
      raceOpen = more.open ? race.id : ""
    })
    for (const hand of race.handIns) {
      const line = el("p", "")
      line.append(el("b", "", hand.quest))
      line.append(el("span", "faint", ` · ${hand.item} · ${hand.npc} · ${hand.zone}`))
      line.append(el("span", "", ` ${hand.hits}`))
      if (hand.url) line.append(linkButton("Wiki", hand.url, send))
      more.append(line)
    }
    for (const mob of race.mobs) {
      const line = el("p", "")
      line.append(el("b", "", mob.name))
      line.append(el("span", "faint", ` · ${mob.zone} · ${mob.hits}`))
      if (mob.url) line.append(linkButton("Wiki", mob.url, send))
      more.append(line)
    }
    for (const step of race.steps) {
      const line = el("p", "item")
      line.append(button(step.done ? "Done" : "Mark", () => send({ type: "set-race-step", raceId: race.id, stepId: step.id, done: !step.done }), step.done ? "primary" : "ghost"))
      line.append(el("span", "", ` ${step.text}`))
      more.append(line)
    }
    card.append(more)
  }
  return card
}

export function raidWeekHeader(s: Snapshot, send: Send, redraw: () => void, filter: "all" | "open" | "locked", setFilter: (next: "all" | "open" | "locked") => void): HTMLElement {
  const card = el("section", "card stack")
  card.append(el("p", "kicker", "This week"))
  const reset = new Date(s.raidWeek.resetAt)
  const next = new Date(s.raidWeek.nextAt)
  card.append(el("p", "", `Resets ${stamp(reset)}. Next reset ${stamp(next)}.`))
  card.append(el("p", "faint", "A kill in the log since the reset locks that tier. Mark done or clear overrides the log until the next reset."))
  const row = el("div", "row")
  const day = document.createElement("select")
  day.id = "raid-reset-day"
  for (const [value, label] of ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].entries()) {
    const option = document.createElement("option")
    option.value = String(value)
    option.textContent = label
    option.selected = value === s.raidWeek.day
    day.append(option)
  }
  const hour = document.createElement("input")
  hour.id = "raid-reset-hour"
  hour.type = "number"
  hour.min = "0"
  hour.max = "23"
  hour.value = String(s.raidWeek.hour)
  const minute = document.createElement("input")
  minute.id = "raid-reset-minute"
  minute.type = "number"
  minute.min = "0"
  minute.max = "59"
  minute.value = String(s.raidWeek.minute)
  const apply = () => send({ type: "set-raid-reset", day: Number(day.value), hour: Number(hour.value), minute: Number(minute.value) })
  day.addEventListener("change", apply)
  hour.addEventListener("change", apply)
  minute.addEventListener("change", apply)
  row.append(day, hour, minute)
  card.append(row)
  const filters = el("div", "row")
  for (const [id, label] of [["all", "All"], ["open", "Open this week"], ["locked", "Locked this week"]] as const) {
    filters.append(button(label, () => {
      setFilter(id)
      redraw()
    }, filter === id ? "primary" : "ghost"))
  }
  card.append(filters)
  return card
}

export function raidLockLine(s: Snapshot, id: string, send: Send): HTMLElement {
  const week = s.raidWeek.byId[id]
  const row = el("div", "row")
  if (!week) return row
  for (const tier of week.tiers) {
    const locked = tier.status === "locked"
    row.append(button(`${tier.label} · ${locked ? "Locked" : "Open"}`, () => {
      send({ type: "set-raid-mark", id, tier: tier.tier, done: !locked })
    }, locked ? "primary" : "ghost"))
  }
  return row
}

export function weekKeeps(s: Snapshot, id: string, filter: "all" | "open" | "locked"): boolean {
  if (filter === "all") return true
  const week = s.raidWeek.byId[id]
  if (!week) return filter === "open"
  return filter === "locked" ? week.locked : !week.locked
}

function stamp(date: Date): string {
  if (Number.isNaN(date.getTime())) return ""
  return date.toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
}

function wikiUrl(name: string): string {
  return `https://eqlwiki.com/${encodeURIComponent(name.trim().replace(/ /g, "_")).replace(/%5F/g, "_")}`
}

function linkButton(label: string, url: string, send: Send): HTMLButtonElement {
  return button(label, () => send({ type: "open-external", url }), "ghost")
}

function input(id: string, placeholder: string, value: string, onInput: (value: string) => void): HTMLInputElement {
  const field = document.createElement("input")
  field.id = id
  field.placeholder = placeholder
  field.value = value
  field.addEventListener("input", () => onInput(field.value))
  return field
}

function note(text: string, kind = ""): HTMLElement {
  return el("p", `banner ${kind}`, text)
}

function tag(text: string, kind: string): HTMLElement {
  return el("span", `tag ${kind}`, text)
}

function button(text: string, onClick: () => void, kind = ""): HTMLButtonElement {
  const node = el("button", kind === "primary" ? "btn primary" : kind === "ghost" ? "ghost" : "btn", text) as HTMLButtonElement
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
