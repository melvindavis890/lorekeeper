import { SPAWN_WARN_MAX, SPAWN_WARN_MIN, crawlDifficultyLabel, formatSpawn, parseSpawnTime, type CrawlRecord, type SpawnSource, type SpawnTimerView, type SpawnView } from "../shared/spawns"
import type { Command, Snapshot } from "../shared/view"

type Send = (cmd: Command) => void

/** The mob whose respawn time is being typed. */
let editing: { zone: string; mob: string; row: string } | null = null
let editError = ""

export function spawnView(s: Snapshot, send: Send, redraw: () => void): HTMLElement {
  const { spawns } = s
  const wrap = el("div", "stack spawns")
  wrap.append(header(spawns, send))
  if (!s.logPath) {
    wrap.append(el("p", "muted", "Choose a log in Settings to start spawn timers."))
    return wrap
  }
  wrap.append(crawlCard(spawns, send))
  wrap.append(timerCard(spawns, send, redraw))
  if (spawns.recent.length) wrap.append(recentCard(spawns, send))
  if (spawns.learned.length) wrap.append(learnedCard(spawns, send, redraw))
  wrap.append(el("p", "faint", "Wiki respawn times and placeholders: EverQuest Legends Wiki (eqlwiki.com), CC BY-SA 4.0."))
  return wrap
}

function header(spawns: SpawnView, send: Send): HTMLElement {
  const card = el("section", "card")
  card.append(el("p", "kicker", "Spawns"), el("h2", "", "Respawn timers"))
  card.append(el("p", "faint", "A named mob or a known placeholder starts a timer when it dies. Track any other mob from the kill list below."))
  const row = el("div", "row spawn-options")
  const lead = el("label", "", "Warn me ")
  const seconds = document.createElement("input")
  seconds.type = "number"
  seconds.id = "spawn-warn"
  seconds.min = String(SPAWN_WARN_MIN)
  seconds.max = String(SPAWN_WARN_MAX)
  seconds.value = String(spawns.warnSec)
  seconds.addEventListener("change", () => send({ type: "spawn-options", warnSec: Number(seconds.value) }))
  lead.append(seconds, document.createTextNode(" seconds before"))
  const here = el("label", "checks")
  const box = document.createElement("input")
  box.type = "checkbox"
  box.id = "spawn-here"
  box.checked = spawns.hereOnly
  box.addEventListener("change", () => send({ type: "spawn-options", hereOnly: box.checked }))
  here.append(box, document.createTextNode(" Only for the zone I am in"))
  const crawl = el("label", "checks")
  const crawlBox = document.createElement("input")
  crawlBox.type = "checkbox"
  crawlBox.id = "spawn-crawl"
  const raidOn = spawns.crawl?.raidMuted === true || spawns.crawl?.raidInstance === true
  crawlBox.checked = Boolean(spawns.crawl?.on || raidOn)
  crawlBox.addEventListener("change", () => {
    if (!crawlBox.checked) send({ type: "spawn-crawl", on: false })
    else if (!raidOn) send({ type: "spawn-crawl", on: true })
  })
  crawl.append(crawlBox, document.createTextNode(" Dungeon Crawl"))
  crawl.title = "Ctrl+Shift+D while the Lorekeeper window is focused"
  row.append(lead, here, crawl)
  card.append(row, el("p", "faint", "Change the sound and words on the Alerts tab, under Mob about to respawn."))
  return card
}

function crawlCard(spawns: SpawnView, send: Send): HTMLElement {
  const card = el("section", "card")
  card.append(el("p", "kicker", "Dungeon Crawl"))
  const crawl = spawns.crawl ?? { on: false, armed: false, paused: false, muted: false, place: "", zone: "", activatedAt: 0, auto: false, pending: false, pendingZone: "", startedAt: 0, elapsedMs: 0, records: [], raidInstance: false, raidMuted: false, raidZone: "" }
  if (crawl.raidMuted) card.append(el("p", "spawn-crawl-on", "Raid instance: respawn timers paused"))
  else if (crawl.raidInstance) card.append(el("p", "muted", `Raid instance in ${crawl.raidZone}. Respawn timers pause when you zone in, and resume when you leave.`))
  if (crawl.raidMuted || crawl.raidInstance) {
    const resume = document.createElement("button")
    resume.type = "button"
    resume.id = "spawn-raid-off"
    resume.textContent = "Resume respawn timers"
    resume.addEventListener("click", () => send({ type: "spawn-crawl", on: false }))
    card.append(resume)
  }
  if (!crawl.on) {
    card.append(el("p", "muted", crawl.pending
      ? `Watching ${crawl.pendingZone || "this instance"}. Crawl mode stays off until the zone-in confirms a crawl, the crawl completes, or you turn it on. Respawn alerts stay on.`
      : "After you create or join an instance, a zone-in with a tier and no Group or Solo suffix turns Dungeon Crawl on. A Solo or Group suffix is a Normal instance. Respawn alerts stay on until a crawl is confirmed."))
    if (crawl.pending) {
      const elapsed = document.createElement("p")
      elapsed.id = "spawn-crawl-elapsed"
      elapsed.className = "spawn-clock"
      elapsed.dataset.started = String(crawl.startedAt || 0)
      elapsed.textContent = crawlElapsed(crawl.startedAt)
      card.append(el("p", "faint", "Elapsed"), elapsed)
    }
    if (!crawl.raidInstance) {
      const start = document.createElement("button")
      start.type = "button"
      start.id = "spawn-crawl-on"
      start.textContent = "Start Dungeon Crawl"
      start.addEventListener("click", () => send({ type: "spawn-crawl", on: true }))
      card.append(start)
    }
  } else {
    const where = crawl.armed
      ? "Armed. It will bind to the next instance you enter."
      : crawl.paused
        ? `Paused while you are outside ${crawl.place || crawl.zone}. Re-enter within three hours to keep it muted.`
        : `Active in ${crawl.place || crawl.zone}. Respawn alerts and new timers are off.`
    card.append(el("p", crawl.muted ? "spawn-crawl-on" : "muted", where))
    const elapsed = document.createElement("p")
    elapsed.id = "spawn-crawl-elapsed"
    elapsed.className = "spawn-clock"
    elapsed.dataset.started = String(crawl.startedAt || 0)
    elapsed.textContent = crawlElapsed(crawl.startedAt)
    card.append(el("p", "faint", "Elapsed"), elapsed)
    const stop = document.createElement("button")
    stop.type = "button"
    stop.id = "spawn-crawl-off"
    stop.textContent = "End Dungeon Crawl"
    stop.addEventListener("click", () => send({ type: "spawn-crawl", on: false }))
    card.append(stop)
  }
  card.append(crawlHistory(crawl.records ?? []))
  return card
}

function crawlElapsed(startedAt: number): string {
  if (!startedAt) return formatSpawn(0)
  return formatSpawn(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)))
}

/** Update only the crawl clock. The Spawns tab does not redraw for this tick. */
export function tickCrawlElapsed(now = Date.now()) {
  const elapsed = document.getElementById("spawn-crawl-elapsed")
  const started = Number(elapsed?.dataset.started || 0)
  if (!elapsed || !started) return
  elapsed.textContent = formatSpawn(Math.max(0, Math.floor((now - started) / 1000)))
}

function crawlHistory(records: CrawlRecord[]): HTMLElement {
  const wrap = el("div", "spawn-crawl-history")
  wrap.append(el("p", "kicker", "Crawl history"))
  if (!records.length) {
    wrap.append(el("p", "muted", "Finished crawls show here with the zone, time, and Reward Chest motes and fragments."))
    return wrap
  }
  const table = el("table", "spawn-table")
  table.append(head(["Zone", "When", "Result", "Chest"]))
  const body = el("tbody")
  for (const row of records.slice(0, 12)) {
    const tr = el("tr")
    const difficulty = crawlDifficultyLabel(row.tier, row.difficulty)
    tr.append(
      el("td", "", `${row.place || row.zone}${difficulty ? ` · ${difficulty}` : ""}`),
      el("td", "faint", `${clockTime(row.start)} · ${formatSpawn(Math.floor((row.durationMs || 0) / 1000))}`),
      el("td", "", row.outcome === "open" ? "In progress" : row.outcome === "completed" ? "Completed" : "Abandoned"),
      el("td", "", `${row.motes} ${row.motes === 1 ? "mote" : "motes"}, ${row.fragments} ${row.fragments === 1 ? "fragment" : "fragments"}`)
    )
    body.append(tr)
  }
  table.append(body)
  wrap.append(scroll(table))
  return wrap
}

function timerCard(spawns: SpawnView, send: Send, redraw: () => void): HTMLElement {
  const card = el("section", "card")
  card.append(el("p", "kicker", "Running timers"))
  if (!spawns.timers.length) {
    const wait = spawns.zoneSeconds ? ` Most mobs in ${spawns.zone} come back after ${formatSpawn(spawns.zoneSeconds)}.` : ""
    card.append(el("p", "muted", `No timer is running.${wait}`))
    return card
  }
  const table = el("table", "spawn-table")
  table.append(head(["Mob", "Time left", "Respawn", ""]))
  const body = el("tbody")
  for (const timer of spawns.timers) body.append(timerRow(timer, send, redraw))
  table.append(body)
  card.append(scroll(table))
  return card
}

function timerRow(timer: SpawnTimerView, send: Send, redraw: () => void): HTMLElement {
  const tr = el("tr", `spawn-${timer.state}${timer.here ? "" : " spawn-away"}${timer.paused ? " spawn-paused" : ""}`)
  const name = el("td")
  name.append(el("b", "", timer.mob))
  if (timer.placeholderFor.length) name.append(el("p", "faint", `Placeholder for ${timer.placeholderFor.join(", ")}`))
  name.append(el("p", "faint", `${timer.place} · died ${clockTime(timer.diedAt)}`))
  const left = el("td")
  left.append(el("span", "spawn-clock", timer.paused ? "Paused" : clockText(timer)))
  if (timer.paused) left.append(el("p", "faint", "Dungeon Crawl"))
  else if (timer.state === "window") left.append(el("p", "faint", `Window ends in ${formatSpawn(timer.latest ?? 0)}`))
  const respawn = el("td")
  if (editing?.row === timer.id) respawn.append(editor(timer.zone, timer.mob, send, redraw))
  else {
    respawn.append(el("span", "", timer.seconds == null ? "Not known" : `${timer.estimate || timer.source === "zone" || timer.source === "log" && timer.seen === 1 ? "~" : ""}${formatSpawn(timer.seconds)}${timer.variance ? ` ± ${formatSpawn(timer.variance)}` : ""}`))
    respawn.append(el("p", "faint", sourceNote(timer.source, timer.seen)))
    if (timer.source === "wiki" && timer.wiki) respawn.title = `Wiki: ${timer.wiki}`
  }
  const actions = el("td")
  const row = el("div", "row spawn-actions")
  row.append(
    button(`spawn-edit-${timer.id}`, "Set time", () => open(timer.zone, timer.mob, timer.id, redraw)),
    button(`spawn-clear-${timer.id}`, "Clear", () => send({ type: "spawn-clear", id: timer.id })),
    button(`spawn-stop-${timer.id}`, "Stop tracking", () => send({ type: "spawn-track", zone: timer.zone, mob: timer.mob, on: false }))
  )
  actions.append(row)
  tr.append(name, left, respawn, actions)
  return tr
}

export function clockText(timer: SpawnTimerView): string {
  switch (timer.state) {
    case "unknown":
      return "—"
    case "window":
      return "Window open"
    case "due":
      return "Should be up"
    default:
      return `${timer.source === "zone" || timer.estimate ? "~" : ""}${formatSpawn(timer.remaining ?? 0)}`
  }
}

export function sourceNote(source: SpawnSource, seen: number): string {
  switch (source) {
    case "you":
      return "Set by you"
    case "log":
      return seen === 1 ? "At most this long, seen once in your log" : `From your log, ${seen} respawns`
    case "wiki":
      return "Wiki time"
    case "zone":
      return "Usual time for this zone"
    default:
      return "Set a time, or kill it again to learn one"
  }
}

function recentCard(spawns: SpawnView, send: Send): HTMLElement {
  const card = el("section", "card")
  card.append(el("p", "kicker", `Killed in ${spawns.zone}`), el("p", "faint", "These mobs have no timer. Track one to time a camp or a placeholder the wiki does not list."))
  const table = el("table")
  const body = el("tbody")
  spawns.recent.forEach((kill, i) => {
    const tr = el("tr")
    const action = el("td", "num")
    action.append(button(`spawn-track-${i}`, "Track", () => send({ type: "spawn-track", zone: kill.zone, mob: kill.mob, on: true })))
    tr.append(el("td", "", kill.mob), el("td", "faint", clockTime(kill.t)), action)
    body.append(tr)
  })
  table.append(body)
  card.append(scroll(table))
  return card
}

function learnedCard(spawns: SpawnView, send: Send, redraw: () => void): HTMLElement {
  const card = el("section", "card")
  card.append(el("p", "kicker", "Times from your logs"), el("p", "faint", "A measured time replaces the wiki time once your logs agree on a different one."))
  const table = el("table", "spawn-table")
  table.append(head(["Mob", "Zone", "Time in use", ""]))
  const body = el("tbody")
  for (const row of spawns.learned) {
    const tr = el("tr")
    const time = el("td")
    if (editing?.row === row.key) time.append(editor(row.zone, row.mob, send, redraw))
    else {
      const count = `${row.seen} measured ${row.seen === 1 ? "respawn" : "respawns"}`
      time.append(el("span", "", row.seconds == null ? "Not known" : formatSpawn(row.seconds)), el("p", "faint", row.source === "you" || row.source === "log" ? sourceNote(row.source, row.seen) : `${sourceNote(row.source, row.seen)}, ${count}`))
    }
    const actions = el("td")
    const tools = el("div", "row spawn-actions")
    tools.append(
      button(`spawn-edit-${row.key}`, "Set time", () => open(row.zone, row.mob, row.key, redraw)),
      button(`spawn-forget-${row.key}`, "Forget", () => send({ type: "spawn-forget", key: row.key }))
    )
    actions.append(tools)
    tr.append(el("td", "", row.mob), el("td", "", row.zone), time, actions)
    body.append(tr)
  }
  table.append(body)
  card.append(scroll(table))
  return card
}

function open(zone: string, mob: string, row: string, redraw: () => void) {
  editing = { zone, mob, row }
  editError = ""
  redraw()
  document.getElementById("spawn-time")?.focus()
}

function editor(zone: string, mob: string, send: Send, redraw: () => void): HTMLElement {
  const form = document.createElement("form")
  const row = el("div", "spawn-edit")
  const field = document.createElement("input")
  field.id = "spawn-time"
  field.placeholder = "22:00 or 3h"
  field.setAttribute("aria-label", `Respawn time for ${mob}`)
  const close = () => {
    editing = null
    editError = ""
    field.blur()
    redraw()
  }
  const save = button("spawn-time-save", "Save", () => undefined)
  save.type = "submit"
  row.append(field, save)
  row.append(button("spawn-time-reset", "Use automatic", () => {
    close()
    send({ type: "spawn-time", zone, mob, sec: null })
  }), button("spawn-time-cancel", "Cancel", close))
  form.append(row, el("p", "faint", editError || "Minutes, m:ss, h:mm:ss, or 3h 30m."))
  form.addEventListener("submit", (event) => {
    event.preventDefault()
    const sec = parseSpawnTime(field.value)
    if (sec == null) {
      editError = "Type a time such as 22:00, 6:40, or 3h."
      form.lastElementChild?.replaceChildren(document.createTextNode(editError))
      return
    }
    close()
    send({ type: "spawn-time", zone, mob, sec })
  })
  field.addEventListener("keydown", (event) => {
    if (event.key === "Escape") close()
  })
  return form
}

function clockTime(t: number): string {
  const d = new Date(t)
  const time = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`
  return d.toDateString() === new Date().toDateString() ? time : `${d.getMonth() + 1}/${d.getDate()} ${time}`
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
