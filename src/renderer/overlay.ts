import { formatDuration, formatNumber } from "../shared/text"
import type { Snapshot } from "../shared/view"

const panel = new URLSearchParams(location.search).get("panel")
let snap: Snapshot | null = null

const bridge = (window as Window & { lorekeeper?: { onSnapshot: (cb: (snapshot: Snapshot) => void) => void } }).lorekeeper
bridge?.onSnapshot((next) => {
  snap = next
  draw()
})

function draw() {
  document.documentElement.dataset.theme = snap?.theme || "dark"
  const root = document.getElementById("overlay")
  if (!root) return
  root.replaceChildren(panel === "buffs" ? buffs() : dps())
}

function dps(): HTMLElement {
  const box = el("section", "overlay")
  box.append(el("p", "kicker", "Lorekeeper"))
  if (!snap) {
    box.append(el("p", "muted", "Waiting for the log…"))
    return box
  }
  const meter = snap.meter
  box.append(el("p", "dps overlay-dps", formatNumber(meter.dps)))
  box.append(el("p", "overlay-label", meter.label))
  const row = el("p", "muted overlay-meta")
  row.textContent = `${snap.live ? "Live" : "Log"} · ${formatDuration(meter.duration)} · ${formatNumber(meter.damage)} dmg`
  box.append(row)
  return box
}

function buffs(): HTMLElement {
  const box = el("section", "overlay")
  box.append(el("p", "kicker", "Buffs"))
  if (!snap) {
    box.append(el("p", "muted", "Waiting for the log…"))
    return box
  }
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

function clock(seconds: number): string {
  const s = Math.max(0, seconds)
  const m = Math.floor(s / 60)
  if (m <= 0) return `${s}s`
  return `${m}:${String(s % 60).padStart(2, "0")}`
}

function el(tag: string, className?: string, text?: string): HTMLElement {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text) node.textContent = text
  return node
}

