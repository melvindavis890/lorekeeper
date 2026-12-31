import { filterFightLines, type LineFilter } from "../shared/eventlog"
import { BORDERLESS_NOTE, describeOverlay, type OverlayMode, type OverlayScope } from "../shared/overlayView"
import type { Command, CommandAck, Snapshot } from "../shared/view"
import { ALERT_FROM_LINE_EVENT } from "../shared/alertLine"
import { formatSpawn } from "../shared/spawns"
import { mountVirtualList } from "./vlist"
import { overlayPaintKey, pageIsHidden } from "./paintSkip"
import type { OverlaySnap } from "../main/overlaySnapshot"

const panel = new URLSearchParams(location.search).get("panel")
let snap: OverlaySnap | null = null
let mode: OverlayMode = "damage"
let scope: OverlayScope = "fight"
let lineFilter: LineFilter = "all"
let lastPaintKey = ""

const bridge = (window as Window & {
  lorekeeper?: {
    command: (message: Command) => Promise<CommandAck>
    onSnapshot: (cb: (snapshot: OverlaySnap) => void) => void
  }
}).lorekeeper
bridge?.onSnapshot((next) => {
  snap = next
  try {
    draw()
  } catch {
    lastPaintKey = ""
  }
})
document.addEventListener("visibilitychange", () => {
  if (!pageIsHidden()) draw()
})

window.__setOverlay = (nextMode: string, nextScope?: string) => {
  if (nextMode === "damage" || nextMode === "healing" || nextMode === "events") mode = nextMode
  if (nextScope === "fight" || nextScope === "zone") scope = nextScope
  draw()
}

function draw() {
  if (pageIsHidden()) return
  let paintKey = ""
  if (snap) {
    paintKey = overlayPaintKey(snap, panel, mode, scope, lineFilter)
    if (paintKey === lastPaintKey && document.getElementById("overlay-frame")) return
  }
  document.documentElement.dataset.theme = snap?.theme || "dark"
  const root = document.getElementById("overlay")
  if (!root) return
  let frame = document.getElementById("overlay-frame")
  if (!frame) {
    frame = el("div", "overlay-frame")
    frame.id = "overlay-frame"
    frame.append(dragBar(), el("div", "overlay-slot"))
    root.replaceChildren(frame)
  }
  const lock = document.getElementById("overlay-lock")
  if (lock) lock.hidden = snap?.overlayLocked === true
  const slot = frame.querySelector(".overlay-slot")
  if (!slot) return
  slot.replaceChildren(panel === "buffs" ? buffs() : combat())
  lastPaintKey = paintKey
}

function dragBar(): HTMLElement {
  const bar = el("header", "overlay-drag")
  const grip = el("span", "overlay-grip")
  grip.append(el("span", "overlay-grip-mark"), el("span", "overlay-grip-title", panel === "buffs" ? "Buffs and debuffs" : "DPS"))
  const lock = el("button", "overlay-lock", "Lock") as HTMLButtonElement
  lock.type = "button"
  lock.id = "overlay-lock"
  lock.title = "Lock overlays (click-through)"
  lock.setAttribute("aria-label", "Lock overlays")
  lock.addEventListener("click", () => {
    void bridge?.command({ type: "overlay-lock", locked: true })
  })
  bar.append(grip, lock)
  return bar
}

function combat(): HTMLElement {
  const box = el("section", "overlay")
  box.append(modes())
  if (!snap) {
    box.append(el("p", "muted", "Waiting for the log…"))
    box.append(el("p", "faint overlay-note", BORDERLESS_NOTE))
    return box
  }
  const copy = describeOverlay(snap.meter, snap.zoneDetail, mode, scope)
  if (mode === "events") {
    box.append(el("p", "kicker", copy.kicker))
    box.append(el("p", "overlay-label", copy.label))
    box.append(el("p", "muted overlay-meta", `${copy.headline} ${copy.unit}`))
    const lines = filterFightLines(scope === "zone" ? snap.zoneDetail.lines : snap.meter.lines, lineFilter)
    if (!lines.length) box.append(el("p", "muted", "No lines in this view yet."))
    else {
      box.append(mountVirtualList(lines.map((line) => ({ text: line.raw, tag: line.who })), (text) => {
        window.dispatchEvent(new CustomEvent(ALERT_FROM_LINE_EVENT, { detail: { line: text } }))
        void bridge?.command({ type: "create-alert-from-line", line: text })
      }, 150))
    }
  } else {
    box.append(el("p", "kicker", copy.kicker))
    box.append(el("p", "dps overlay-dps", copy.headline))
    box.append(el("p", "muted", copy.unit))
    box.append(el("p", "overlay-label", copy.label))
    box.append(el("p", "muted overlay-meta", copy.meta))
  }
  box.append(el("p", "faint overlay-note", copy.note))
  return box
}

function modes(): HTMLElement {
  const stack = el("div", "stack overlay-modes")
  const row = el("div", "row filters")
  for (const [id, label] of [["damage", "Damage"], ["healing", "Healing"], ["events", "Event log"]] as const) {
    const node = mini(label, () => {
      mode = id
      draw()
    })
    node.setAttribute("aria-pressed", mode === id ? "true" : "false")
    row.append(node)
  }
  const scopes = el("div", "row filters")
  for (const [id, label] of [["fight", "Fight"], ["zone", "Zone"]] as const) {
    const node = mini(label, () => {
      scope = id
      draw()
    })
    node.setAttribute("aria-pressed", scope === id ? "true" : "false")
    scopes.append(node)
  }
  if (mode === "events") {
    const filters = el("div", "row filters")
    for (const [id, label] of [["all", "All"], ["you", "You"], ["pet", "Pet"], ["incoming", "In"]] as const) {
      const node = mini(label, () => {
        lineFilter = id
        draw()
      })
      node.setAttribute("aria-pressed", lineFilter === id ? "true" : "false")
      filters.append(node)
    }
    stack.append(row, scopes, filters)
    return stack
  }
  stack.append(row, scopes)
  return stack
}

function buffs(): HTMLElement {
  const box = el("section", "overlay")
  if (!snap) {
    box.append(el("p", "muted", "Waiting for the log…"))
    return box
  }
  const mobs = debuffs(snap.debuffs)
  const pops = spawnRows(snap.spawns)
  if (pops) box.append(pops)
  if (mobs) box.append(mobs)
  if (mobs || pops) box.append(el("p", "kicker overlay-split", "Your buffs"))
  if (snap.berserk === "innate") box.append(el("p", "muted", "Berserk"))
  if (!snap.buffs.length) {
    box.append(el("p", "muted", snap.fileLive ? "No buff timer is running." : "No buff is still up. A finished log freezes timers at the last line."))
    return box
  }
  const list = el("ul", "buff-list")
  for (const buff of snap.buffs.slice(0, 12)) {
    const item = el("li", buff.warn ? "buff warn" : buff.overdue ? "buff overdue" : "buff")
    const name = el("span", "buff-name", buff.name)
    const time = el("span", "buff-time", buff.remaining == null ? "—" : clock(buff.remaining))
    item.append(name, time)
    if (buff.timerOnly) item.append(el("span", "tag", "Timer only"))
    list.append(item)
  }
  box.append(list)
  return box
}

/** Respawn countdowns for the zone you are in, the next one first. */
function spawnRows(spawns: OverlaySnap["spawns"]): HTMLElement | null {
  const crawl = spawns?.crawl
  const box = el("div", "spawn-rows")
  const on = crawl?.on === true
  const raid = crawl?.raidMuted === true || crawl?.raidInstance === true
  if (crawl?.raidMuted) box.append(el("p", "kicker", "Raid instance: respawn timers paused"))
  if (on) {
    const row = el("p", "kicker", crawl.muted ? "Dungeon Crawl" : crawl.armed ? "Dungeon Crawl armed" : "Dungeon Crawl paused")
    box.append(row)
  }
  const toggle = el("button", "texty overlay-crawl", raid && !on ? "Resume respawn timers" : on ? "End crawl" : "Dungeon Crawl") as HTMLButtonElement
  toggle.type = "button"
  toggle.id = "overlay-crawl"
  toggle.title = raid && !on ? "Turn raid mute off" : on ? "Turn Dungeon Crawl mode off" : "Turn Dungeon Crawl mode on"
  toggle.addEventListener("click", () => {
    void bridge?.command({ type: "spawn-crawl", on: raid || on ? false : true })
  })
  box.append(toggle)
  if ((on && crawl.muted) || crawl?.raidMuted) {
    box.append(el("p", "faint overlay-note", "Respawn timers are paused."))
    return box
  }
  const here = (spawns?.timers || []).filter((timer) => timer.here && timer.remaining != null && !timer.paused)
  if (!here.length) return box
  box.append(el("p", "kicker", "Respawns"))
  const list = el("ul", "buff-list")
  for (const timer of here.slice(0, 5)) {
    const item = el("li", timer.state === "soon" ? "buff debuff warn" : timer.state === "waiting" ? "buff debuff" : "buff debuff overdue")
    const time = timer.state === "due" ? "Up?" : timer.state === "window" ? "Window" : `${timer.source === "zone" || timer.estimate ? "~" : ""}${formatSpawn(timer.remaining ?? 0)}`
    item.append(el("span", "buff-name", timer.mob), el("span", "buff-time", time))
    if (timer.placeholderFor?.length) item.title = `Placeholder for ${timer.placeholderFor.join(", ")}`
    list.append(item)
  }
  box.append(list)
  if (here.length > 5) box.append(el("p", "faint overlay-note", `${here.length - 5} more`))
  return box
}

/** One block per mob, the next timer to run out on top. */
function debuffs(targets: OverlaySnap["debuffs"]): HTMLElement | null {
  if (!targets?.length) return null
  const box = el("div", "debuffs")
  box.append(el("p", "kicker", "On mobs"))
  for (const mob of targets.slice(0, 8)) {
    box.append(el("p", "debuff-target", mob.target))
    const list = el("ul", "buff-list")
    for (const timer of mob.timers) {
      const item = el("li", timer.overdue ? "buff debuff overdue" : timer.warn ? "buff debuff warn" : "buff debuff")
      const name = timer.count > 1 ? `${timer.name} ×${timer.count}` : timer.name
      item.append(
        el("span", `debuff-kind debuff-${timer.kind}`, timer.label),
        el("span", "buff-name", name),
        el("span", "buff-time", `${timer.estimated ? "~" : ""}${clock(timer.remaining)}`)
      )
      list.append(item)
    }
    box.append(list)
  }
  if (targets.length > 8) box.append(el("p", "faint overlay-note", `${targets.length - 8} more`))
  return box
}

function clock(seconds: number): string {
  const s = Math.max(0, seconds)
  const m = Math.floor(s / 60)
  if (m <= 0) return `${s}s`
  return `${m}:${String(s % 60).padStart(2, "0")}`
}

function mini(text: string, onClick: () => void): HTMLButtonElement {
  const node = el("button", "ghost", text) as HTMLButtonElement
  node.type = "button"
  node.addEventListener("click", onClick)
  return node
}

function el(tag: string, className?: string, text?: string): HTMLElement {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text) node.textContent = text
  return node
}

draw()

declare global {
  interface Window {
    __setOverlay?: (mode: string, scope?: string) => void
  }
}
