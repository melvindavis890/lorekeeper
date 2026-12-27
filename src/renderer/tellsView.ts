import { filterTells, groupTellThreads, tellPartnerKey, type TellMessage, type TellView } from "../shared/tells"
import type { Command, Snapshot } from "../shared/view"

type Direction = "all" | "in" | "out"

/** Estimated tell row height, including the gap, until a painted row is measured. */
export const TELL_ROW_EST = 84
const TELL_OVERSCAN = 8
const TELL_VIEW_FALLBACK = 640
const TELL_GAP = 6

let partner: string | null = null
let query = ""
let direction: Direction = "all"
let viewNode: HTMLElement | null = null
let viewKey = ""
let paintTellLog: (() => void) | null = null
let lastReadTellId = 0
let activeTellLog: string | null = null
let readReady = false
let readCount = 0
let readFirstT = 0
let readLastT = 0
let readLastKey = ""
let loadBusy = false
let historyWasLoading = false
let openedThreadUnread: Map<string, number> | null = null
const rowHeights = new Map<number, number>()

/** Test hook: conversation, search, direction, and unread survive redraws, so tests clear them. */
export function resetTellUi() {
  partner = null
  query = ""
  direction = "all"
  viewNode = null
  viewKey = ""
  paintTellLog = null
  lastReadTellId = 0
  activeTellLog = null
  readReady = false
  readCount = 0
  readFirstT = 0
  readLastT = 0
  readLastKey = ""
  loadBusy = false
  historyWasLoading = false
  openedThreadUnread = null
  rowHeights.clear()
}

function tellKey(row: TellMessage): string {
  return `${row.t}|${row.stamp}|${row.direction}|${row.partner}|${row.message}`
}

function lastTell(view: TellView): TellMessage | undefined {
  return view.messages[view.messages.length - 1]
}

function markReadThrough(view: TellView, logPath: string | null) {
  const last = lastTell(view)
  activeTellLog = logPath
  readReady = true
  readCount = view.messages.length
  readFirstT = view.messages[0]?.t ?? 0
  readLastT = last?.t ?? 0
  readLastKey = last ? tellKey(last) : ""
  lastReadTellId = last?.id ?? 0
}

function readIndex(view: TellView): number {
  if (!readLastKey) return view.messages.length ? -1 : 0
  for (let i = view.messages.length - 1; i >= 0; i--) {
    if (tellKey(view.messages[i]) === readLastKey) return i
  }
  return -1
}

/**
 * Keep the read watermark aligned with the current log.
 * Launch and log switches mark the already-loaded tells read. Older history
 * prepended in front keeps the same last-tell identity. A shrink, truncate, or
 * replacement marks the new loaded end read so later tells can count again.
 */
export function noteTellLog(logPath: string | null, view?: TellView, reading = false, historyLoading = false) {
  if (!view) {
    if (activeTellLog === logPath && readReady) return
    if (activeTellLog !== logPath) openedThreadUnread = null
    activeTellLog = logPath
    readReady = false
    lastReadTellId = 0
    return
  }
  const first = view.messages[0]
  const last = lastTell(view)
  if (activeTellLog !== logPath) openedThreadUnread = null
  if (!readReady || activeTellLog !== logPath || reading || loadBusy) {
    markReadThrough(view, logPath)
    loadBusy = reading
    historyWasLoading = historyLoading
    return
  }
  const historyJustFinished = historyWasLoading && !historyLoading
  if (historyJustFinished && !readLastKey && view.messages.length > readCount) {
    const liveCount = readCount
    markReadThrough({ messages: view.messages.slice(0, view.messages.length - liveCount), threads: [] }, logPath)
    readCount = view.messages.length
    historyWasLoading = historyLoading
    return
  }
  const prepended = view.messages.length > readCount && Boolean(first && first.t < readFirstT)
  if (prepended && readIndex(view) >= 0) {
    readCount = view.messages.length
    readFirstT = first?.t ?? readFirstT
    lastReadTellId = view.messages[readIndex(view)]?.id ?? lastReadTellId
    historyWasLoading = historyLoading
    return
  }
  if (!view.messages.length) {
    markReadThrough(view, logPath)
    historyWasLoading = historyLoading
    return
  }
  const shrunk = view.messages.length < readCount
  const rewound = Boolean(last && last.t < readLastT)
  const replaced = Boolean(readLastKey) && readIndex(view) < 0 && view.messages.length <= readCount
  if (shrunk || rewound || replaced) {
    markReadThrough(view, logPath)
    historyWasLoading = historyLoading
    return
  }
  readCount = view.messages.length
  if (first) readFirstT = first.t
  historyWasLoading = historyLoading
}

function incomingAfterRead(view: TellView): TellMessage[] {
  const start = Math.max(0, readIndex(view) + 1)
  return view.messages.slice(start).filter((row) => row.direction === "in")
}

/** Incoming visible tells newer than the last time the Tells tab was open. */
export function tellUnreadCount(view: TellView, viewing = false, logPath: string | null = activeTellLog, reading = false, historyLoading = false): number {
  noteTellLog(logPath, view, reading, historyLoading)
  if (viewing) return 0
  return incomingAfterRead(view).length
}

export function markTellsRead(view: TellView, logPath: string | null = activeTellLog, reading = false, historyLoading = false) {
  noteTellLog(logPath, view, reading, historyLoading)
  markReadThrough(view, logPath)
  loadBusy = reading
}

/** Remember conversation unread counts from before the Tells tab marks them read. */
export function captureOpenedTellUnread(view: TellView, logPath: string | null = activeTellLog, reading = false, historyLoading = false) {
  noteTellLog(logPath, view, reading, historyLoading)
  openedThreadUnread = threadUnreadMap(view)
}

export function openedTellUnreadCount(name: string): number {
  return openedThreadUnread?.get(tellPartnerKey(name)) ?? 0
}

export function clearOpenedTellUnread() {
  openedThreadUnread = null
}

function threadUnreadMap(view: TellView): Map<string, number> {
  const counts = new Map<string, number>()
  for (const row of incomingAfterRead(view)) {
    const key = tellPartnerKey(row.partner)
    if (!key) continue
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return counts
}

function tellReading(s: Snapshot): boolean {
  return Boolean(s.reading)
}

const clock = (t: number) => new Date(t).toLocaleTimeString("en-GB")
const when = (t: number) => new Date(t).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })

export function tellFingerprint(view: TellView): string {
  const messages = view.messages
  const first = messages[0]
  const last = messages.length > 1 ? messages[messages.length - 1] : first
  return [
    messages.length,
    first?.id ?? "",
    first?.t ?? "",
    last?.id ?? "",
    last?.t ?? "",
    last?.message ?? "",
    view.threads.length
  ].join("|")
}

function hideStamp(s: Snapshot): string {
  const opened = openedThreadUnread ? [...openedThreadUnread.entries()].map(([name, count]) => `${name}:${count}`).join(",") : ""
  return [s.hidePetTells ? "1" : "0", s.hiddenTellSenders.join(","), readLastKey, String(readCount), opened].join("|")
}

/** Inclusive start, exclusive end, of the tell rows that belong in the painted window. */
export function tellVisibleRange(
  offsets: readonly number[],
  scrollTop: number,
  viewHeight: number,
  overscan = TELL_OVERSCAN
): { start: number; end: number } {
  const count = Math.max(0, offsets.length - 1)
  if (!count) return { start: 0, end: 0 }
  const top = Math.max(0, scrollTop)
  const bottom = top + Math.max(0, viewHeight)
  let start = 0
  while (start < count && offsets[start + 1] <= top) start++
  let end = start
  while (end < count && offsets[end] < bottom) end++
  return {
    start: Math.max(0, start - overscan),
    end: Math.min(count, end + overscan)
  }
}

/** Reattach can reset scrollTop without a scroll event, so the painted window must follow the viewport. */
function syncTellLog() {
  const paint = paintTellLog
  if (!paint) return
  paint()
  requestAnimationFrame(paint)
}

export function tellsView(s: Snapshot, send: (cmd: Command) => void, redraw: () => void): HTMLElement {
  noteTellLog(s.logPath, s.tells, tellReading(s), Boolean(s.historyLoading))
  const key = [tellFingerprint(s.tells), partner ?? "", query, direction, hideStamp(s)].join("\n")
  if (viewNode && key === viewKey) {
    syncTellLog()
    return viewNode
  }
  paintTellLog = null
  const wrap = el("div", "stack tells")
  wrap.append(header(s, send, redraw))
  if (!s.tells.messages.length) {
    const card = el("section", "card")
    card.append(
      el("p", "kicker", "Tells"),
      el("h2", "", s.hiddenTellSenders.length || s.hidePetTells ? "No tells to show" : "No tells in this log"),
      el("p", "muted", "Incoming lines look like Name tells you, '…'. Outgoing lines look like You told Name, '…'. Group, guild, and say chat are left out.")
    )
    wrap.append(card)
    wrap.append(hiddenCard(s, send))
    viewKey = key
    viewNode = wrap
    return wrap
  }
  wrap.append(board(s.tells, send, redraw))
  wrap.append(hiddenCard(s, send))
  viewKey = key
  viewNode = wrap
  return wrap
}

function header(s: Snapshot, send: (cmd: Command) => void, redraw: () => void): HTMLElement {
  const view = s.tells
  const card = el("section", "card")
  const top = el("div", "spread")
  const title = el("div")
  title.append(el("p", "kicker", "Tells"), el("h2", "", "Incoming and outgoing tells"))
  top.append(title)
  card.append(top)
  const incoming = view.messages.filter((row) => row.direction === "in").length
  const outgoing = view.messages.length - incoming
  card.append(el("p", "", view.messages.length
    ? `${view.messages.length} ${view.messages.length === 1 ? "tell" : "tells"} with ${view.threads.length} ${view.threads.length === 1 ? "player" : "players"}: ${incoming} in, ${outgoing} out.`
    : "Tells from the log appear here as they arrive."))
  card.append(el("p", "faint", "The log is the only source. Chronicle does not send tells, and it does not read the game window."))

  const hide = document.createElement("label")
  hide.className = "row tell-hide-pets"
  const box = document.createElement("input")
  box.type = "checkbox"
  box.id = "tell-hide-pets"
  box.checked = s.hidePetTells
  box.addEventListener("change", () => send({ type: "set-hide-pet-tells", on: box.checked }))
  hide.append(box, document.createTextNode(" Hide pet tells"))
  card.append(hide)
  card.append(el("p", "faint", "Hides classic generated pet names and standard pet replies such as Following you, Master. Turn this off to show those tells again."))

  const tools = el("div", "row tell-tools filters")
  tools.setAttribute("role", "group")
  tools.setAttribute("aria-label", "Tell direction")
  const field = document.createElement("input")
  field.type = "search"
  field.id = "tell-filter"
  field.placeholder = "Find a player or text"
  field.value = query
  field.setAttribute("aria-label", "Find a player or text")
  field.addEventListener("input", () => {
    query = field.value
    redraw()
  })
  tools.append(field)
  for (const [id, label] of [["all", "All"], ["in", "Incoming"], ["out", "Outgoing"]] as [Direction, string][]) {
    const button = el("button", "ghost", label) as HTMLButtonElement
    button.id = `tell-dir-${id}`
    button.setAttribute("aria-pressed", direction === id ? "true" : "false")
    button.addEventListener("click", () => {
      direction = id
      redraw()
    })
    tools.append(button)
  }
  card.append(tools)
  return card
}

function board(view: TellView, send: (cmd: Command) => void, redraw: () => void): HTMLElement {
  const visible = filterTells(view.messages, { query, direction })
  const threads = groupTellThreads(visible)
  if (partner && !threads.some((row) => row.name.toLowerCase() === partner!.toLowerCase()) && !view.threads.some((row) => row.name.toLowerCase() === partner!.toLowerCase())) {
    partner = null
  }
  const grid = el("div", "tell-board")
  grid.append(threadList(view, threads, view.messages.length, send, redraw, openedThreadUnread ?? threadUnreadMap(view)), messageList(visible))
  return grid
}

function threadList(
  view: TellView,
  threads: ReturnType<typeof groupTellThreads>,
  total: number,
  send: (cmd: Command) => void,
  redraw: () => void,
  unread: Map<string, number>
): HTMLElement {
  const card = el("section", "card tell-threads-card")
  card.append(el("p", "kicker", "Conversations"))
  const list = el("div", "tell-threads")
  list.id = "tell-threads"
  list.setAttribute("role", "list")
  list.append(threadButton(null, "All tells", total, "Every tell in log order", redraw))
  if (!threads.length) list.append(el("p", "muted", "No conversations match that filter."))
  for (const [index, row] of threads.entries()) {
    const preview = `${row.lastDirection === "in" ? "In" : "Out"}: ${row.preview}`
    list.append(threadRow(row.name, row.count, preview, send, redraw, index, row.lastT, unread.get(tellPartnerKey(row.name)) ?? 0))
  }
  card.append(list)
  return card
}

function threadRow(
  name: string,
  count: number,
  preview: string,
  send: (cmd: Command) => void,
  redraw: () => void,
  index: number,
  lastT: number,
  unread: number
): HTMLElement {
  const row = el("div", "tell-thread-row")
  row.append(threadButton(name, name, count, preview, redraw, index, lastT, unread))
  const hide = el("button", "ghost tell-hide", "Hide") as HTMLButtonElement
  hide.type = "button"
  hide.id = `tell-hide-${index}`
  hide.setAttribute("aria-label", `Hide tells from ${name}`)
  hide.addEventListener("click", (event) => {
    event.stopPropagation()
    send({ type: "hide-tell-sender", name })
  })
  row.append(hide)
  return row
}

function threadButton(
  name: string | null,
  label: string,
  count: number,
  preview: string,
  redraw: () => void,
  index = -1,
  lastT = 0,
  unread = 0
): HTMLButtonElement {
  const button = document.createElement("button")
  button.type = "button"
  button.id = name == null ? "tell-thread-all" : `tell-thread-${index}`
  button.className = "ghost tell-thread"
  const selected = name == null ? partner == null : partner?.toLowerCase() === name.toLowerCase()
  button.setAttribute("aria-pressed", selected ? "true" : "false")
  button.setAttribute("role", "listitem")
  const head = el("span", "tell-thread-head")
  const title = el("b", "", label)
  head.append(title, el("span", "faint", `${count}`))
  if (unread) {
    const badge = el("span", "tell-unread", String(unread))
    badge.setAttribute("aria-label", `${unread} unread`)
    head.append(badge)
  }
  button.append(head, el("span", "tell-preview", preview))
  if (lastT) button.append(el("span", "faint", when(lastT)))
  button.addEventListener("click", () => {
    partner = name
    redraw()
  })
  return button
}

function hiddenCard(s: Snapshot, send: (cmd: Command) => void): HTMLElement {
  const card = el("section", "card")
  card.id = "tell-hidden"
  card.append(el("p", "kicker", "Hidden conversations"))
  if (!s.hiddenTellSenders.length) {
    card.append(el("p", "muted", "Hide a conversation to keep a custom pet name or a noisy NPC out of this list."))
    return card
  }
  const list = el("div", "tell-hidden-list")
  list.id = "tell-hidden-list"
  for (const [index, name] of s.hiddenTellSenders.entries()) {
    const row = el("div", "row tell-hidden-row")
    row.append(el("span", "", name))
    const show = el("button", "ghost", "Unhide") as HTMLButtonElement
    show.type = "button"
    show.id = `tell-unhide-${index}`
    show.setAttribute("aria-label", `Unhide tells from ${name}`)
    show.addEventListener("click", () => send({ type: "unhide-tell-sender", name }))
    row.append(show)
    list.append(row)
  }
  card.append(list)
  return card
}

function messageList(visible: TellMessage[]): HTMLElement {
  const rows = partner ? visible.filter((row) => row.partner.toLowerCase() === partner!.toLowerCase()) : visible
  const card = el("section", "card tell-log-card")
  const title = partner ? partner : "All tells"
  card.append(el("p", "kicker", partner ? "Conversation" : "Chronological"))
  card.append(el("h2", "", title))
  const log = el("div", "tell-log")
  log.id = "tell-log"
  log.setAttribute("role", "list")
  log.setAttribute("aria-label", partner ? `Tells with ${partner}` : "All tells")
  if (!rows.length) {
    log.append(el("p", "muted", "No tells match that filter."))
    card.append(log)
    return card
  }
  mountTellLog(log, rows)
  card.append(log)
  card.append(el("p", "faint", "Incoming tells sit on the left. Outgoing tells sit on the right. Live updates keep this list where you scrolled it."))
  return card
}

function rowHeight(row: TellMessage): number {
  return rowHeights.get(row.id) ?? TELL_ROW_EST
}

function tellOffsets(rows: readonly TellMessage[]): number[] {
  const offsets = [0]
  for (const row of rows) offsets.push(offsets[offsets.length - 1] + rowHeight(row))
  return offsets
}

function mountTellLog(log: HTMLElement, rows: TellMessage[]) {
  log.classList.add("tell-log-virtual")
  const spacer = el("div", "tell-log-spacer")
  const windowEl = el("div", "tell-log-window")
  log.append(spacer, windowEl)

  const paint = (remeasure = true) => {
    const offsets = tellOffsets(rows)
    const view = log.clientHeight || TELL_VIEW_FALLBACK
    spacer.style.height = `${offsets[offsets.length - 1]}px`
    const range = tellVisibleRange(offsets, log.scrollTop, view)
    windowEl.style.transform = `translateY(${offsets[range.start]}px)`
    windowEl.replaceChildren()
    for (let i = range.start; i < range.end; i++) windowEl.append(messageRow(rows[i]))
    if (!remeasure) return
    let changed = false
    for (const node of windowEl.querySelectorAll<HTMLElement>(".tell-line")) {
      const id = Number(node.dataset.tellId)
      const measured = node.offsetHeight
      if (!Number.isFinite(id) || measured <= 0) continue
      const next = measured + TELL_GAP
      if (rowHeights.get(id) !== next) {
        rowHeights.set(id, next)
        changed = true
      }
    }
    if (changed) paint(false)
  }

  log.addEventListener("scroll", () => paint())
  paintTellLog = () => paint()
  paint()
  requestAnimationFrame(() => paint())
}

function messageRow(row: TellMessage): HTMLElement {
  const line = el("article", `tell-line tell-${row.direction}`)
  line.id = `tell-${row.id}`
  line.dataset.tellId = String(row.id)
  line.setAttribute("role", "listitem")
  const meta = el("p", "tell-meta")
  const tag = el("span", `tag ${row.direction === "in" ? "good" : "warn"}`, row.direction === "in" ? "In" : "Out")
  meta.append(tag, el("span", "", row.direction === "in" ? row.from : `You → ${row.to}`), el("span", "faint", clock(row.t)))
  line.append(meta, el("p", "tell-text", row.message))
  line.title = row.stamp
  return line
}

function el(tagName: string, className?: string, text?: string): HTMLElement {
  const node = document.createElement(tagName)
  if (className) node.className = className
  if (text) node.textContent = text
  return node
}
