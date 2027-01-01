import { ALERT_FROM_LINE_EVENT, emitAlertFromLine } from "../shared/alertLine"
import { hitRange, missPct, resistPct } from "../shared/breakdownStats"
import { filterFightLines, type LineFilter } from "../shared/eventlog"
import type { AbilityRow, LootRow, ProcHit, ProcRow } from "../shared/fold"
import { groupProcsByOwner, procAverage, timesText, type ProcGroup } from "../shared/procGroups"
import { procClassLabel } from "../shared/procClass"
import { swingLabel } from "../shared/procSwing"
import { FEW_TRIES } from "../shared/procValue"
import { formatTimelineClock } from "../shared/timeline"
import {
  buildLootView,
  formatLootTime,
  formatSessionStart,
  lootGroupShowsZone,
  lootZoneLabel,
  type LootGroup,
  type LootGroupBy,
  type LootTimeframe
} from "../shared/lootView"
import { flattenGear, type ContainerView, type GearItem, type WornSlotView } from "../shared/inventoryLayout"
import type { ItemNote } from "../shared/itemUses"
import { filterSky, sortSky } from "../shared/sky"
import { CLASSES } from "../shared/spells"
import { slainNameCount } from "../shared/raids"
import { formatDuration, formatNumber, formatXp, normalizeItemName } from "../shared/text"
import { createReportGuard } from "../shared/reportGuard"
import type { SystemInfo } from "../shared/feedback"
import { DEFAULT_LOG_DIR, type Command, type CommandAck, type Snapshot } from "../shared/view"
import { decodeSnapshotWire, isSnapshotWire, type DetailNeed, type ProcNeed, type WireHold } from "../shared/snapshotWire"
import { chromeKey, pageIsHidden, snapshotPaintKey } from "./paintSkip"
import {
  SECTIONS,
  SIDEBAR_STORAGE_KEY,
  arrowMovesSection,
  blurCatchesUp,
  focusZoneOf,
  pointerReleaseRenders,
  SELECT_OPEN_MS,
  focusCatchSchedule,
  noteFocusOut,
  noteLiveRedraw,
  notePointerDown,
  notePointerUp,
  noteSelectFlush,
  stepSelectUi,
  type PointerCatch,
  type SelectUi,
  moveSectionId,
  navOrder,
  resolveView,
  sectionOf,
  setCharacterSwitcher,
  shortcutSectionId,
  viewsOf,
  type Section,
  type SubTab
} from "./sections"
import { type SelectionMark, caretWithin, focusBlocksSnapshot, foldIsOpen, ITEM_HOVER_MS, mainScrollAfter, nextVlogScroll, refocus, rememberScroll, restoreScroll, revealTop, scrollKeptFor, selectionBlocksSnapshot, SUB_BAR } from "./renderHold"
import { syncTimelineKey, mountFightTimeline, timelineDragActive } from "./timelineCanvas"
import { mountVirtualList } from "./vlist"
import { editorScrollTop, mountAlerts, mountShareSetup, noteAlertDraft, playPending, setAlertImportText, setSetupImportText } from "./alertsView"
import { exaltationView, questView, raceView, raidLockLine, raidWeekHeader, weekKeeps } from "./plannerViews"
import { progressionView } from "./progressionView"
import { farmView } from "./farmView"
import { bowCard, bowView } from "./bowView"
import { compareView } from "./compareView"
import { spawnView, tickCrawlElapsed } from "./spawnView"
import { gearProcCard, procValueCard, spellResistCard } from "./procValueView"
import { dpsText, procValue, resistText } from "../shared/procValue"
import { craftView } from "./craftView"
import { deathView } from "./deathView"
import { captureOpenedTellUnread, clearOpenedTellUnread, markTellsRead, tellUnreadCount, tellsView } from "./tellsView"
import { upgradeView } from "./upgradeView"
import { copyButton, waypointText } from "./clipboard"
import { feedbackView } from "./feedbackView"
import { discordParse } from "../shared/compare"
import { MERGED_ID } from "../shared/fightEdits"

let snap: Snapshot | null = null
let pendingAlertReveal = false
/** The open view: a sub-tab id, or the section's own id when it has none. */
let tab = "meter"
let paintedTab = tab
/** The view each section was left on, so its sidebar button returns there. */
const lastView = new Map<string, string>()
/** The control the next redraw focuses, in place of the one that has focus now. */
let focusNext = ""
let sidebarCollapsed = readSidebarCollapsed()
let query = ""
const openPetRows = new Set<string>()
let actorFilter: "all" | "players" = "all"
/** Fight rows ticked for combine, delete, or compare. Null when the list is not in select mode. */
let fightPicks: Set<number> | null = null
let fightPicksLog = ""
let breakdownScope: "fight" | "zone" = "fight"
const PROC_SCOPE_KEY = "lorekeeper-proc-scope"
type ProcScope = "fight" | "zone" | "session"
let procScope: ProcScope = readProcScope()
let lineFilter: LineFilter = "all"
let invQuery = ""
let invFilter: "all" | "worn" | "bag" | "bank" | "other" = "all"
let epicPane: "steps" | "sky" | "keys" = "steps"
let epicScope: "mine" | "all" = "mine"
const openEpicFolds = new Set<string>()
let raidFilter: "all" | "open" | "locked" = "all"
let lootGroup: LootGroupBy = "flat"
let lootTimeframe: LootTimeframe = "all"
const lootExpanded = new Set<string>()
/** User override for a group card. Missing means the default (newest groups open, within the row budget). */
const lootGroupState = new Map<string, boolean>()
let lootChromeVersion = 0
let lootViewNode: HTMLElement | null = null
let lootViewKey = ""
const LOOT_PAGE = 200
const LOOT_GROUPS: [LootGroupBy, string][] = [
  ["flat", "Flat"],
  ["session", "Session"],
  ["zone", "Zone"],
  ["zone-session", "Zone + Session"]
]
const LOOT_TIMES: [LootTimeframe, string][] = [
  ["session", "Current session"],
  ["today", "Today"],
  ["7d", "7 days"],
  ["30d", "30 days"],
  ["all", "All loaded"]
]
const LOOT_WHERE: Record<LootRow["disposition"], string> = {
  kept: "Kept",
  sold: "Sold",
  depot: "Depot",
  collections: "Collections"
}
let skyScope: "mine" | "all" = "mine"
let skyOrder: "closest" | "class" = "closest"
let switcherOpen = false
let hoverName: string | null = null
let tipX = 0
let tipY = 0
let rendering = false
/** A live snapshot arrived while text was highlighted. Paint it once the highlight is gone. */
let heldForSelection = false
let heldForHidden = false
let lastPaintKey = ""
let paintFull = true
let wireHold: Partial<WireHold> = {}
/** What the main process was last told. Undefined until the first paint, so a reload tells it again. */
let toldDetail: DetailNeed | undefined
let toldProc: ProcNeed | undefined
let lastChrome = ""
let overlayOpacityEngaged = false
let tipLog = ""
let pointerDrag = false
let selectUi: SelectUi = { open: false, pending: false }
let selectTimer: ReturnType<typeof setTimeout> | null = null
let pointerCatch: PointerCatch = { pointerDown: false, afterPointer: false }

function clearSelectTimer() {
  if (!selectTimer) return
  clearTimeout(selectTimer)
  selectTimer = null
}

function armSelectTimer() {
  clearSelectTimer()
  selectTimer = setTimeout(() => {
    selectTimer = null
    applySelect({ type: "timeout" })
  }, SELECT_OPEN_MS)
}

function applySelect(event: Parameters<typeof stepSelectUi>[1]) {
  const next = stepSelectUi(selectUi, event)
  selectUi = next.state
  if (next.armTimer) armSelectTimer()
  else if (!next.state.open) clearSelectTimer()
  if (!next.flush) return
  const caught = noteSelectFlush(pointerCatch, true)
  pointerCatch = caught.state
  if (caught.redraw === "now") render(false)
}
let rememberedVlogScroll = 0
const openFolds = new Set<string>()
const tipCache = new Map<string, ItemNote>()
let tipTimer: ReturnType<typeof setTimeout> | null = null

const api = window.lorekeeper
const reportRendererError = createReportGuard((message) => {
  void api?.command({ type: "crash-note", message })
})

window.addEventListener("error", (event) => {
  const message = event.error instanceof Error ? event.error.stack || event.error.message : event.message
  reportRendererError(message || "renderer error")
})
window.addEventListener("unhandledrejection", (event) => {
  const reason = event.reason
  const message = reason instanceof Error ? reason.stack || reason.message : String(reason)
  reportRendererError(message)
})
window.addEventListener("pointerdown", (event) => {
  pointerCatch = notePointerDown(pointerCatch)
  const target = event.target
  if (!(target instanceof HTMLElement)) return
  if (target.closest("input[type='range'], canvas.timeline")) pointerDrag = true
  applySelect({ type: "pointerdown", tag: target.tagName })
})
window.addEventListener("change", (event) => {
  const target = event.target
  if (target instanceof HTMLSelectElement) applySelect({ type: "change", tag: "SELECT" })
})
window.addEventListener("pointermove", () => {
  if (!selectUi.open) return
  applySelect({ type: "pointermove" })
})
window.addEventListener("pointerup", () => finishPointer())
window.addEventListener("pointercancel", () => finishPointer())
window.addEventListener("focusout", (event) => {
  const target = event.target
  if (!(target instanceof HTMLElement)) return
  if (target.tagName === "SELECT") applySelect({ type: "focusout", tag: "SELECT" })
  if (rendering) return
  const type = target instanceof HTMLInputElement ? target.type : undefined
  const caught = noteFocusOut(pointerCatch, blurCatchesUp(target.tagName, type))
  pointerCatch = caught.state
  if (focusCatchSchedule(caught.redraw) === "timeout") {
    setTimeout(() => {
      if (!rendering) render(false)
    }, 0)
  }
})

function finishPointer() {
  const dragged = pointerDrag || timelineDragActive()
  pointerDrag = false
  const released = notePointerUp(pointerCatch)
  pointerCatch = released.state
  if (released.redraw === "after-click") {
    setTimeout(() => render(false), 0)
    return
  }
  if (pointerReleaseRenders(dragged)) render(false)
}
function noteMainDrawing() {
  api?.setMainDrawing?.(!pageIsHidden())
}

/** Only Breakdown reads the combat log lines, and only one log at a time. */
function noteDetailNeed() {
  const need = tab === "breakdown" ? breakdownScope : null
  if (need !== toldDetail) {
    toldDetail = need
    api?.needDetail?.(need)
  }
  const proc = tab === "procs" ? procScope : null
  if (proc !== toldProc) {
    toldProc = proc
    api?.needProc?.(proc)
  }
}

api?.onSnapshot((payload) => {
  const decoded = decodeSnapshotWire(payload, wireHold)
  wireHold = decoded.hold
  const next = decoded.snap
  if (!next) return
  // Paint keys cover live fields only, so new catalog sections always paint.
  // A selection can hold that paint back. The next live tick must not cancel it.
  if (!isSnapshotWire(payload) || payload.catalog || payload.commanded) paintFull = true
  if (decoded.lost) {
    // Keep what is on screen instead of a log with no rows. The full snapshot asked for here repaints it all.
    void api?.command({ type: "snapshot" })
    return
  }
  if (next.logPath !== tipLog) {
    tipLog = next.logPath || ""
    tipCache.clear()
    hoverName = null
  }
  snap = next
  if (noteAlertDraft(next)) {
    if (tab === "tells") {
      markTellsRead(next.tells, next.logPath)
      clearOpenedTellUnread()
    }
    tab = "alerts"
    pendingAlertReveal = true
  }
  playPending(next)
  if (next.itemNote) rememberNote(next.itemNote)
  if (pageIsHidden()) {
    heldForHidden = true
    noteMainDrawing()
    return
  }
  render(true)
})
document.addEventListener("visibilitychange", () => {
  noteMainDrawing()
  if (pageIsHidden()) {
    heldForHidden = true
    return
  }
  if (!heldForHidden) return
  heldForHidden = false
  paintFull = true
  render(true)
})
noteMainDrawing()
setInterval(() => {
  if (tab === "spawns") tickCrawlElapsed()
}, 1000)
api?.onAlerts?.((pulse) => {
  if (!pulse || typeof pulse !== "object") return
  playPending({
    alertTick: pulse.alertTick,
    alertQueue: pulse.alertQueue,
    speech: pulse.speech ?? snap?.speech ?? { voice: "", rate: 1, pitch: 1 }
  })
})
void api?.command({ type: "snapshot" })

window.__showTab = (next: string) => {
  showSection(next)
}

window.__sidebar = (mode: string) => {
  setSidebarCollapsed(mode === "collapsed")
}

window.__setBreakdown = (scope: string) => {
  if (scope === "fight" || scope === "zone") {
    breakdownScope = scope
    render()
  }
}

window.__setProcScope = (scope: string) => {
  if (scope === "fight" || scope === "zone" || scope === "session") {
    setProcScope(scope)
    render()
  }
}

window.__queueAlertImport = (text: string) => {
  setAlertImportText(text)
  if (tab === "tells" && snap) {
    markTellsRead(snap.tells, snap.logPath)
    clearOpenedTellUnread()
  }
  tab = "alerts"
  return api?.command({ type: "preview-alert-import", text })
}

window.__dismissAlertImport = () => {
  setAlertImportText("")
  return api?.command({ type: "preview-alert-import", text: "" })
}

window.__queueSetupImport = (text: string) => {
  setSetupImportText(text)
  if (tab === "tells" && snap) {
    markTellsRead(snap.tells, snap.logPath)
    clearOpenedTellUnread()
  }
  tab = "settings"
  return api?.command({ type: "preview-setup-import", text })
}

window.addEventListener("keydown", (event) => {
  const zone = focusZoneOf(event.target)
  const tag = event.target instanceof HTMLElement ? event.target.tagName : ""
  applySelect({ type: "keydown", tag, key: event.key, altKey: event.altKey })
  if (!event.ctrlKey && !event.metaKey && !event.altKey && arrowMovesSection(event.key, zone)) {
    event.preventDefault()
    openSection(moveSectionId(sectionOf(tab).id, event.key === "ArrowDown" ? 1 : -1))
    revealCurrentSection()
    return
  }
  if (zone === "typing" || zone === "editable") return
  if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey) {
    const id = shortcutSectionId(event.key)
    if (!id) return
    event.preventDefault()
    openSection(id)
    revealCurrentSection()
  }
  if (!event.repeat && (event.ctrlKey || event.metaKey) && event.shiftKey && !event.altKey && (event.key === "d" || event.key === "D")) {
    event.preventDefault()
    const crawl = snap?.spawns.crawl
    const on = !(crawl?.on || crawl?.raidMuted || crawl?.raidInstance)
    void send({ type: "spawn-crawl", on })
  }
})

window.__showEpicPane = (next: string) => {
  if (next === "sky" || next === "steps" || next === "keys") {
    epicPane = next
    tab = "epics"
    render()
  }
}

window.__openSwitcher = (open = true) => {
  switcherOpen = open
  render()
}

window.__hoverItem = async (name: string) => {
  hoverName = name
  const anchor = document.querySelector(`[data-item="${CSS.escape(name)}"]`)
  if (anchor instanceof HTMLElement) {
    const rect = anchor.getBoundingClientRect()
    tipX = rect.left
    tipY = rect.bottom + 8
  } else {
    tipX = 48
    tipY = 220
  }
  await requestItemTip(name)
  render()
  const note = tipCache.get(normalizeItemName(name))
  return Boolean(note && !note.missing)
}

window.__hideTip = () => {
  hoverName = null
  document.getElementById("item-tip")?.remove()
}

setCharacterSwitcher(characterSwitcher)

window.__summary = () => {
  if (!snap) return { ready: false }
  return {
    ready: true,
    character: snap.character,
    zone: snap.zone,
    dps: Math.round(snap.selected === "session" ? snap.session.dps : snap.meter.dps),
    sessionDps: Math.round(snap.session.dps),
    fights: snap.fightCount,
    damage: snap.session.damage,
    healing: snap.session.healing,
    buffs: snap.buffs.map((b) => b.name),
    berserk: snap.berserk,
    procs: snap.logProcs.slice(0, 12).map((p) => ({ name: p.name, source: p.sourceType, count: p.count, inferred: p.inferred })),
    loot: snap.loot.length,
    spells: snap.leveling.current.length,
    epics: snap.epics.classes.map((c) => c.epicName),
    patches: snap.patches.cards.length,
    patchError: snap.patches.error,
    theme: snap.theme,
    reading: snap.reading
  }
}

function render(fromSnapshot = false) {
  if (rendering || overlayOpacityActive()) return
  if (fromSnapshot) {
    const held = stepSelectUi(selectUi, { type: "snapshot" })
    selectUi = held.state
    if (selectUi.open || pointerDrag || timelineDragActive() || focusBlocksSnapshot(focusZoneOf(document.activeElement))) return
    if (selectionBlocksSnapshot(selectionMark())) {
      heldForSelection = true
      return
    }
    const live = noteLiveRedraw(pointerCatch)
    pointerCatch = live.state
    if (!live.paint) return
    if (!paintFull && snap && paintedTab === tab && snapshotPaintKey(snap, tab, { breakdownScope, lineFilter, procScope }) === lastPaintKey) {
      if (tab === "spawns") tickCrawlElapsed()
      return
    }
  }
  const root = document.getElementById("app")
  if (!root) return
  const main = document.getElementById("main")
  const scroll = main?.scrollTop ?? 0
  const sameView = paintedTab === tab
  const kept = scrollKeptFor(rememberScroll(root), sameView, sectionOf(paintedTab) === sectionOf(tab))
  heldForSelection = false
  const active = document.activeElement
  const focus = focusNext || (active instanceof HTMLElement ? active.id : "")
  const caret = caretOf(active)
  document.documentElement.dataset.theme = snap?.theme || "dark"
  rendering = true
  if (fromSnapshot && !paintFull && tab === "procs" && paintedTab === "procs" && snap && document.getElementById("proc-window") && chromeKey(snap) === lastChrome) {
    patchProcWindow(snap)
  } else {
    paintShell(root)
  }
  rendering = false
  restoreScroll(root, kept)
  paintedTab = tab
  lastPaintKey = snap ? snapshotPaintKey(snap, tab, { breakdownScope, lineFilter, procScope }) : ""
  lastChrome = snap ? chromeKey(snap) : ""
  if (tab === "spawns") tickCrawlElapsed()
  paintFull = false
  lastView.set(sectionOf(tab).id, tab)
  if (!sameView) revealCurrentSub()
  const reveal = pendingAlertReveal
  pendingAlertReveal = false
  const next = document.getElementById("main")
  if (next) {
    const top = mainScrollAfter(scroll, sameView)
    // Setting an offset, even the same one, would stop a wheel scroll that is still moving.
    if (next.scrollTop !== top) next.scrollTop = top
    if (reveal) {
      const editor = document.getElementById("alert-editor")
      if (editor) {
        const delta = editor.getBoundingClientRect().top - next.getBoundingClientRect().top
        next.scrollTop = editorScrollTop(next.scrollTop, delta)
      }
      const field = document.getElementById("alert-pattern")
      if (field instanceof HTMLElement) field.focus()
    }
  }
  if (focus && !reveal) {
    const field = document.getElementById(focus)
    if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
      refocus(field)
      if (caret) {
        const next = caretWithin(caret, field.value.length)
        if (next) {
          try {
            field.setSelectionRange(next.start, next.end)
          } catch {
            // Number inputs do not take a selection range.
          }
        }
      }
    } else if (field instanceof HTMLSelectElement || field instanceof HTMLButtonElement) {
      refocus(field)
    }
  }
  paintTip()
  noteDetailNeed()
}

function selectionMark(): SelectionMark | null {
  const selection = window.getSelection()
  if (!selection || selection.rangeCount === 0) return null
  const root = document.getElementById("app")
  const inside = (node: Node | null) => Boolean(root && node && root.contains(node))
  return { collapsed: selection.isCollapsed, inApp: inside(selection.anchorNode) || inside(selection.focusNode) }
}

document.addEventListener("selectionchange", () => {
  if (!heldForSelection || rendering) return
  if (selectionBlocksSnapshot(selectionMark())) return
  render(true)
})

function caretOf(active: Element | null): { start: number; end: number } | null {
  if (!(active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement)) return null
  if (active.selectionStart == null || active.selectionEnd == null) return null
  return { start: active.selectionStart, end: active.selectionEnd }
}

/**
 * The section list and the `#main` box are built once and never leave the page, so no redraw
 * can cut a wheel or scrollbar scroll short. The list's own buttons stay too, and keep focus.
 * Everything around them, and everything inside `#main`, is rebuilt.
 */
function paintShell(root: HTMLElement) {
  const aside = root.querySelector(".sidebar")
  const who = root.querySelector(".side-who")
  const pin = root.querySelector(".side-pin")
  const main = root.querySelector("#main")
  if (!aside || !who || !pin || !main) {
    root.replaceChildren(shell())
    return
  }
  aside.className = sidebarClass()
  who.replaceWith(characterBlock())
  for (const node of aside.querySelectorAll<HTMLElement>(".side-nav .nav-btn")) markCurrent(node, node.id === `nav-${sectionOf(tab).id}`)
  paintTellUnread(aside)
  pin.replaceWith(sidePin())
  paintStage(main)
}

/** Swap in a fresh stage around the `#main` box that is already on the page. */
function paintStage(main: Element) {
  const fresh = [...stage().children]
  const at = fresh.findIndex((node) => node.id === "main")
  for (const node of [...(main.parentElement?.children ?? [])]) if (node !== main) node.remove()
  main.before(...fresh.slice(0, at))
  main.replaceChildren(...fresh[at].childNodes)
  main.after(...fresh.slice(at + 1))
}

function sidebarClass(): string {
  return sidebarCollapsed ? "sidebar collapsed" : "sidebar"
}

function shell(): HTMLElement {
  const page = el("div", "page")
  page.append(sidebar(), stage())
  return page
}

function stage(): HTMLElement {
  const column = el("div", "stage")
  if (snap?.settingsNotice) {
    const banner = el("div", "banner warn")
    banner.id = "settings-notice"
    banner.append(el("p", "", snap.settingsNotice))
    banner.append(button("Dismiss", () => send({ type: "dismiss-settings-notice" }), "ghost"))
    column.append(banner)
  }
  if (snap?.reincarnationNotice) {
    const banner = el("div", "banner warn")
    banner.id = "reincarnation-notice"
    banner.append(el("p", "", "Level dropped. This looks like Reincarnation. Spell lists follow the new level. Whether scribed spells remain is unverified — set that in Settings."))
    banner.append(button("Dismiss", () => send({ type: "dismiss-reincarnation-notice" }), "ghost"))
    column.append(banner)
  }
  column.append(panel(), footer())
  const progress = readProgressOverlay(snap)
  if (progress) column.append(progress)
  return column
}

function sidebar(): HTMLElement {
  const aside = el("aside", sidebarClass())
  aside.setAttribute("aria-label", "Sections")
  const brand = el("div", "side-brand")
  const word = el("h1", "word", "Lorekeeper")
  const mark = el("span", "word-mark", "Lk")
  brand.append(word, mark)
  brand.append(el("p", "tagline", "an unofficial log tracker"))
  aside.append(brand, characterBlock(), sectionNav(), sidePin())
  return aside
}

function characterBlock(): HTMLElement {
  const who = el("div", "side-who")
  if (!snap) {
    who.append(el("p", "", "Opening the log…"))
  } else {
    who.append(el("strong", "", snap.character || "No character"))
    if (snap.server) who.append(el("p", "", snap.server))
    const classes = snap.classes.filter((name) => name.length > 0)
    const classLine = [...classes, snap.level ? `level ${snap.level}` : ""].filter(Boolean).join(" · ")
    if (classLine) who.append(el("p", "", classLine))
    if (snap.zone) who.append(el("p", "faint", snap.zone))
    const extras = [
      snap.invocation ? `Invocation: ${labelName(snap.invocation)}` : "",
      snap.stance ? `Stance: ${labelName(snap.stance)}` : "",
      snap.berserk === "innate" ? "Berserk" : ""
    ].filter(Boolean)
    if (extras.length) who.append(el("p", "faint", extras.join(" · ")))
    if (snap.classSource === "auto" && snap.whoClasses.length === 0 && snap.logPath) {
      who.append(el("p", "faint", "Type /who in game to confirm your classes."))
    }
  }
  const slot = el("div", "switcher-slot")
  slot.id = "character-switcher"
  if (snap) slot.append(characterSwitcher(snap))
  who.append(slot)
  return who
}

function sectionNav(): HTMLElement {
  const nav = el("nav", "side-nav")
  nav.setAttribute("aria-label", "Sections")
  const main = navOrder().filter((section) => !section.pinned)
  main.forEach((section, index) => nav.append(sectionButton(section, index)))
  return nav
}

function sidePin(): HTMLElement {
  const pin = el("div", "side-pin")
  for (const section of navOrder().filter((section) => section.pinned)) pin.append(sectionButton(section, -1))
  const themeLabel = snap?.theme === "light" ? "Dark theme" : "Light theme"
  pin.append(pinButton(themeLabel, themeIcon(snap?.theme === "light"), () => send({ type: "theme", theme: snap?.theme === "light" ? "dark" : "light" }), "side-theme"))
  pin.append(pinButton("Overlays", "M4 6 h10 v8 H4 z|M10 10 h10 v8 H10 z", () => send({ type: "overlays", open: true }), "side-overlays"))
  pin.append(versionLine())
  pin.append(pinButton(sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar", "M4 5 h16 v14 H4 z|M9 5 v14", () => setSidebarCollapsed(!sidebarCollapsed), "side-collapse"))
  return pin
}

function versionLine(): HTMLElement {
  const line = el("p", "side-version")
  const version = el("span", "ver", snap ? snap.appVersion : "")
  line.append(version)
  if (snap?.updateStatus === "available" && snap.updateVersion && !snap.updateDismissed) {
    const badge = el("span", "update-badge", "Update")
    badge.title = `Lorekeeper ${snap.updateVersion} is available`
    line.append(badge)
  }
  return line
}

function sectionButton(section: Section, shortcutIndex: number): HTMLButtonElement {
  const button = iconButton(section.label, section.icon, () => openSection(section.id), `nav-${section.id}`)
  markCurrent(button, sectionOf(tab) === section)
  if (shortcutIndex >= 0 && shortcutIndex < 9) button.setAttribute("aria-keyshortcuts", `Control+${shortcutIndex + 1}`)
  if (section.id === "tells") paintTellUnreadBadge(button)
  return button
}

function paintTellUnreadBadge(button: Element) {
  button.querySelector("#nav-tells-unread")?.remove()
  if (!snap) return
  const unread = tellUnreadCount(snap.tells, tab === "tells", snap.logPath)
  if (!unread) return
  const badge = el("span", "tell-unread", String(unread))
  badge.id = "nav-tells-unread"
  badge.title = `${unread} unread ${unread === 1 ? "tell" : "tells"}`
  button.append(badge)
}

function markCurrent(node: HTMLElement, current: boolean) {
  if (current) node.setAttribute("aria-current", "page")
  else node.removeAttribute("aria-current")
}

function pinButton(label: string, icon: string, onClick: () => void, id: string): HTMLButtonElement {
  return iconButton(label, icon, onClick, id)
}

function iconButton(label: string, icon: string, onClick: () => void, id: string): HTMLButtonElement {
  const node = document.createElement("button")
  node.type = "button"
  node.className = "nav-btn"
  node.id = id
  node.dataset.label = label
  node.setAttribute("aria-label", label)
  node.append(navIcon(icon), el("span", "nav-label", label))
  node.addEventListener("click", onClick)
  return node
}

function navIcon(paths: string): SVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg")
  svg.setAttribute("viewBox", "0 0 24 24")
  svg.setAttribute("width", "18")
  svg.setAttribute("height", "18")
  svg.setAttribute("aria-hidden", "true")
  svg.setAttribute("fill", "none")
  svg.setAttribute("stroke", "currentColor")
  svg.setAttribute("stroke-width", "1.8")
  svg.setAttribute("stroke-linecap", "round")
  svg.setAttribute("stroke-linejoin", "round")
  for (const d of paths.split("|")) {
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path")
    path.setAttribute("d", d.trim())
    svg.append(path)
  }
  return svg
}

function themeIcon(light: boolean | undefined): string {
  return light
    ? "M12 4 v2|M12 18 v2|M4 12 h2|M18 12 h2|M6.4 6.4 l1.4 1.4|M16.2 16.2 l1.4 1.4|M17.6 6.4 l-1.4 1.4|M7.8 16.2 l-1.4 1.4|M12 8 a4 4 0 1 0 0.01 0"
    : "M16 14 a6 6 0 1 1 -6 -8 a4.5 4.5 0 0 0 6 8 z"
}

function panel(): HTMLElement {
  const main = el("main", "main")
  main.id = "main"
  if (!snap) {
    main.append(el("p", "", "Lorekeeper is getting ready."))
    return main
  }
  // Above the notices, so one coming or going does not move the sub-tabs under the pointer.
  const section = sectionOf(tab)
  if (section.subs) main.append(subTabs(section, section.subs))
  for (const alert of snap.alerts) main.append(note(alert, "warn"))
  const offer = updateBanner(snap)
  if (offer) main.append(offer)
  if (!section.subs) {
    main.append(sectionBody(snap))
    return main
  }
  const body = el("div", "")
  body.id = "sub-panel"
  body.setAttribute("role", "tabpanel")
  body.setAttribute("aria-labelledby", `sub-${tab}`)
  body.append(sectionBody(snap))
  main.append(body)
  return main
}

/** Each button has a stable id, which is what gives it focus back after a live redraw. */
function subTabs(section: Section, subs: SubTab[]): HTMLElement {
  const bar = el("div", "tabs")
  bar.setAttribute("role", "tablist")
  bar.setAttribute("aria-label", section.label)
  for (const sub of subs) {
    const node = el("button", "", sub.label) as HTMLButtonElement
    node.type = "button"
    node.id = `sub-${sub.id}`
    node.setAttribute("role", "tab")
    node.setAttribute("aria-controls", "sub-panel")
    node.setAttribute("aria-selected", tab === sub.id ? "true" : "false")
    node.tabIndex = tab === sub.id ? 0 : -1
    node.addEventListener("click", () => showSection(sub.id))
    bar.append(node)
  }
  bar.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
    const at = subs.findIndex((sub) => sub.id === tab)
    const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: subs.length - 1 }[event.key]
    if (to === undefined) return
    event.preventDefault()
    const picked = subs[(to + subs.length) % subs.length].id
    focusNext = `sub-${picked}`
    try {
      showSection(picked)
    } finally {
      focusNext = ""
    }
  })
  return bar
}

function readProgressOverlay(s: Snapshot | null): HTMLElement | null {
  if (!s || (!s.reading && !s.historyLoading)) return null
  const wrap = el("div", "read-progress")
  wrap.id = "read-progress"
  wrap.setAttribute("role", "status")
  wrap.setAttribute("aria-live", "polite")
  if (s.reading) wrap.append(el("p", "read-pill", `Reading the log… ${s.progress}%`))
  if (s.historyLoading) wrap.append(historyBar(s.historyProgress))
  return wrap
}

function sectionBody(s: Snapshot): HTMLElement {
  const section = sectionOf(tab)
  if (section.view) return section.view(s) as HTMLElement
  const builtin: Record<string, (snap: Snapshot) => HTMLElement> = {
    meter,
    breakdown,
    procs,
    leveling,
    epics,
    quests: (row) => questView(row, send, render),
    inventory,
    exaltations: (row) => exaltationView(row, send, render),
    raids,
    races: (row) => raceView(row, send, render),
    drops: loot,
    xp: (row) => progressionView(row, "xp", render),
    motes: (row) => progressionView(row, "motes", render),
    tradeskills: (row) => progressionView(row, "skills", render),
    worn: (row) => progressionView(row, "gear", render, send),
    rates: (row) => farmView(row, send),
    compare: (row) => compareView(row, send, render),
    bows: (row) => bowView(row, send, render),
    spawns: (row) => spawnView(row, send, render),
    upgrades: (row) => upgradeView(row, send),
    deaths: (row) => deathView(row, send),
    crafting: (row) => craftView(row, send),
    patches,
    tells: (row) => tellsView(row, send, render),
    alerts: (row) => mountAlerts(row, send, () => {
      if (tab === "alerts") render()
    }),
    feedback: (row) => feedbackView(row, () => {
      if (tab === "feedback") render()
    }),
    settings
  }
  if (builtin[tab]) return builtin[tab](s)
  return placeholder(section)
}

function placeholder(section: Section): HTMLElement {
  const card = el("section", "card")
  card.append(el("p", "kicker", section.label))
  card.append(el("h2", "", section.label))
  card.append(el("p", "muted", section.placeholder || "This section is not in this build yet."))
  return card
}

/** Jump to one view. Old section ids still work; see `resolveView`. */
function showSection(id: string) {
  const view = resolveView(id)
  if (!view) return
  if (snap && tab === "tells" && view !== "tells") {
    markTellsRead(snap.tells, snap.logPath)
    clearOpenedTellUnread()
  }
  if (snap && view === "tells" && tab !== "tells") {
    captureOpenedTellUnread(snap.tells, snap.logPath)
    markTellsRead(snap.tells, snap.logPath)
  }
  tab = view
  render()
}

function paintTellUnread(aside: Element) {
  const button = aside.querySelector("#nav-tells")
  if (button) paintTellUnreadBadge(button)
}

/** The sidebar and its keys open a section on the sub-tab it was left on. */
function openSection(id: string) {
  const section = SECTIONS.find((item) => item.id === id)
  if (section) showSection(lastView.get(id) ?? viewsOf(section)[0])
}

/** Only for a section picked by key: a live redraw must never move the list. */
function revealCurrentSection() {
  const list = document.querySelector(".side-nav")
  const item = list?.querySelector("[aria-current]")
  if (!list || !item) return
  list.scrollTop = revealTop(list.scrollTop, list.getBoundingClientRect(), item.getBoundingClientRect())
}

/** Only when the sub-tab changes, for a bar too narrow to show them all. */
function revealCurrentSub() {
  const bar = document.querySelector(SUB_BAR)
  const item = bar?.querySelector("[aria-selected='true']")
  if (!bar || !item) return
  const box = bar.getBoundingClientRect()
  const at = item.getBoundingClientRect()
  // Inside the bar's own padding, so the sub-tab does not sit flush against the edge.
  const style = getComputedStyle(bar)
  const left = box.left + (parseFloat(style.paddingLeft) || 0)
  const right = box.right - (parseFloat(style.paddingRight) || 0)
  bar.scrollLeft = revealTop(bar.scrollLeft, { top: left, bottom: right }, { top: at.left, bottom: at.right })
}

function readProcScope(): ProcScope {
  try {
    const saved = localStorage.getItem(PROC_SCOPE_KEY)
    if (saved === "zone" || saved === "session" || saved === "fight") return saved
  } catch {
    // The preview still opens on the current fight.
  }
  return "fight"
}

function setProcScope(scope: ProcScope) {
  procScope = scope
  try {
    localStorage.setItem(PROC_SCOPE_KEY, scope)
  } catch {
    // Remembering the toggle is optional.
  }
}

function readSidebarCollapsed(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_STORAGE_KEY) === "collapsed"
  } catch {
    return false
  }
}

function setSidebarCollapsed(collapsed: boolean) {
  sidebarCollapsed = collapsed
  try {
    localStorage.setItem(SIDEBAR_STORAGE_KEY, collapsed ? "collapsed" : "expanded")
  } catch {
    // The choice still applies until the window closes.
  }
  render()
}

function footer(): HTMLElement {
  const foot = el("footer", "foot")
  foot.textContent = snap
    ? `${snap.disclaimer} Spell lists, ranks, quest steps, raid targets, and item uses credit the EverQuest Legends Wiki, CC BY-SA 4.0.`
    : "EverQuest and EverQuest Legends are trademarks of Daybreak Game Company. Lorekeeper is an unofficial fan tool."
  return foot
}

function meter(s: Snapshot): HTMLElement {
  const wrap = el("div", "stack")
  if (!s.logPath) {
    wrap.append(emptyLog(s))
    return wrap
  }
  const grid = el("div", "grid-3")
  const fights = el("section", "card")
  fights.append(el("p", "kicker", "Fights"))
  fights.append(el("p", "faint", s.fightCount > s.fights.length ? `Latest ${s.fights.length} of ${s.fightCount}` : `${s.fightCount} fights`))
  if (s.fileLive) fights.append(button(s.live ? "Showing the live fight" : "Back to the live fight", () => send({ type: "select-fight", id: "live" }), "ghost"))
  fights.append(button(s.selected === "session" ? "Showing active combat" : "Active combat", () => send({ type: "select-fight", id: "session" }), "ghost"))
  if (fightPicksLog !== (s.logPath || "")) {
    // Another character's fights reuse the same ids.
    fightPicksLog = s.logPath || ""
    fightPicks = null
  }
  if (s.fights.length || s.hiddenFights) fights.append(fightTools(s))
  for (const fight of s.fights) {
    const b = el("button", "fight") as HTMLButtonElement
    b.type = "button"
    b.id = `fight-${fight.id}`
    if (fightPicks) {
      const picks = fightPicks
      b.classList.add("picking")
      b.setAttribute("aria-pressed", picks.has(fight.id) ? "true" : "false")
    } else b.setAttribute("aria-current", s.selected === fight.id ? "true" : "false")
    const title = el("b", "", fight.named || fight.label)
    const meta = el("span", "", `${formatNumber(fight.dps)} dps · ${formatDuration(fight.duration)} · ${fight.zone}`)
    b.append(title, meta)
    b.addEventListener("click", () => {
      if (!fightPicks) {
        send({ type: "select-fight", id: fight.id })
        return
      }
      if (!fightPicks.delete(fight.id)) fightPicks.add(fight.id)
      render()
    })
    fights.append(b)
  }
  const hero = el("section", "card")
  const lastId = s.fights[0]?.id
  const kicker = s.live ? "Live fight" : s.selected === "session" ? "Active combat" : s.selected === lastId ? "Last fight" : "Selected fight"
  const heroTop = el("div", "spread")
  heroTop.append(el("p", "kicker", kicker))
  const shown = s.fights.find((fight) => fight.id === s.selected)
  const heroTools = el("div", "row")
  if (shown && shown.id > MERGED_ID) heroTools.append(button("Split", () => send({ type: "split-fight", id: shown.id }), "ghost"))
  if (s.meter.damage > 0) heroTools.append(copyButton("copy-parse", "Copy for Discord", () => discordParse(s.meter, s.character, shown?.start ?? 0)))
  heroTop.append(heroTools)
  hero.append(heroTop)
  hero.append(el("p", "dps", dps(s.meter.dps)))
  hero.append(el("p", "muted", "damage per second"))
  hero.append(el("h2", "", s.meter.label))
  const where = el("p", "muted", `${s.meter.zone}${s.kunark ? " · Kunark" : ""} · ${formatDuration(s.meter.duration)}`)
  if (s.zoneNote || s.kunark) where.append(infoButton(s.zoneNote || s.kunarkGap))
  hero.append(where)
  const xpLabel = s.selected === "session" ? "XP this session" : "XP this fight"
  const stats = el("div", "stats")
  for (const [label, value] of [
    ["Damage", formatNumber(s.meter.damage)],
    ["Healing", formatNumber(s.meter.healing)],
    ["Incoming", formatNumber(s.meter.incoming)],
    ["Kills", formatNumber(s.meter.kills)],
    [xpLabel, formatXp(s.meter.xpPct)],
    ["Coin", s.coin]
  ] as const) {
    const cell = el("div", "stat")
    cell.append(el("b", "", value), el("span", "", label))
    stats.append(cell)
  }
  hero.append(stats)
  hero.append(spark(s.meter.timeline))
  hero.append(el("p", "faint", `Session ${dps(s.session.dps)} active dps · ${formatXp(s.session.xpPct)} XP · ${formatNumber(s.session.damage)} damage · ${formatNumber(s.session.healing)} healing · ${formatNumber(s.session.kills)} kills`))
  const side = el("section", "card")
  side.append(el("p", "kicker", "Recent"))
  if (!s.meter.recent.length) side.append(el("p", "muted", s.fightCount ? "No combat lines in this view yet." : "No fight has opened in this log yet. Damage, a heal, or a zone line will start one."))
  for (const line of s.meter.recent.slice(-8)) side.append(el("p", "faint", line.replace(/^\[[^\]]+\]\s*/, "")))
  grid.append(fights, hero, side)
  wrap.append(grid)
  return wrap
}

function fightTools(s: Snapshot): HTMLElement {
  const box = el("div", "fight-tools")
  const row = el("div", "row")
  box.append(row)
  const tool = (id: string, text: string, onClick: () => void, off = false) => {
    const node = button(text, onClick, "ghost")
    node.id = id
    node.disabled = off
    row.append(node)
  }
  if (!fightPicks) {
    if (s.fights.length) tool("fights-select", "Select fights", () => {
      fightPicks = new Set()
      render()
    })
    if (s.hiddenFights) tool("fights-restore", `Restore ${s.hiddenFights} deleted`, () => send({ type: "restore-fights" }))
    return box
  }
  // A fight can leave the short list while it is ticked.
  const picked = s.fights.filter((fight) => fightPicks?.has(fight.id))
  const ids = picked.map((fight) => fight.id)
  const finish = (cmd: Command) => {
    fightPicks = null
    send(cmd)
    render()
  }
  tool("fights-merge", "Combine", () => finish({ type: "merge-fights", ids }), ids.length < 2)
  tool("fights-compare", "Compare", () => {
    // The list is newest first. The older fight is side A, so the change reads forward in time.
    finish({ type: "set-compare", a: `fight:${picked[1].key}`, b: `fight:${picked[0].key}` })
    showSection("compare")
  }, ids.length !== 2)
  tool("fights-delete", "Delete", () => finish({ type: "delete-fights", ids }), ids.length < 1)
  tool("fights-cancel", "Cancel", () => {
    fightPicks = null
    render()
  })
  box.append(el("p", "faint", ids.length ? `${ids.length} selected. Deleted fights leave the session totals and can be restored.` : "Click fights to select them. Pick two to compare."))
  return box
}

function breakdown(s: Snapshot): HTMLElement {
  if (!s.logPath) return emptyLog(s)
  const detail = breakdownScope === "zone" ? s.zoneDetail : s.meter
  syncTimelineKey(`${breakdownScope}:${s.selected}:${detail.label}:${detail.zone}`)
  const wrap = el("div", "stack")
  const scopeRow = el("div", "row filters")
  scopeRow.append(scopeButton("This fight", "fight"))
  scopeRow.append(scopeButton("Zone overall", "zone"))
  scopeRow.append(el("span", "muted", breakdownScope === "zone" ? detail.label : `${detail.label} · ${detail.zone}`))
  wrap.append(scopeRow)
  if (detail.shield > 0) {
    wrap.append(el("p", "faint", `${formatNumber(detail.shield)} damage-shield damage in this view. Crits count only when the log tags the hit.`))
  } else {
    wrap.append(el("p", "faint", "Crits count only when the log tags the hit. Damage shields are the non-melee thorns, flames, and frost lines."))
  }
  const emptyTimeline = breakdownScope === "zone"
    ? "No hits in this zone visit yet."
    : s.selected === "session"
      ? "Select a fight to draw its timeline. Active combat keeps the totals above."
      : "No hits on this fight yet."
  wrap.append(mountFightTimeline(detail.marks, emptyTimeline))
  const grid = el("div", "grid-2")
  grid.append(damageTable(detail))
  grid.append(abilityCard(detail))
  const targets = tableCard("Targets", ["Name", "Your damage"], detail.targets.map((t) => [t.named ? `${t.name} · ${t.named}` : t.name, formatNumber(t.damage)]))
  const incoming = tableCard("Incoming", ["Source", "Damage"], detail.incomingActors.map((a) => [a.name, formatNumber(a.damage)]))
  wrap.append(grid)
  const bow = bowCard(detail)
  if (bow) wrap.append(bow)
  const lower = el("div", "grid-2")
  lower.append(targets, incoming)
  wrap.append(lower, eventLog(detail))
  return wrap
}

function scopeButton(label: string, scope: "fight" | "zone"): HTMLButtonElement {
  const node = button(label, () => {
    breakdownScope = scope
    render()
  }, "ghost")
  node.setAttribute("aria-pressed", breakdownScope === scope ? "true" : "false")
  return node
}

function abilityCard(detail: Snapshot["meter"]): HTMLElement {
  const card = el("section", "card")
  card.append(el("p", "kicker", "Your abilities"))
  const rows = abilityRows(detail)
  if (!rows.length) {
    card.append(el("p", "muted", "Nothing in this view yet."))
    return card
  }
  const scroll = el("div", "table-scroll")
  const table = document.createElement("table")
  const head = document.createElement("tr")
  for (const [label, numeric] of [
    ["Ability", false],
    ["Damage / heal", true],
    ["Hits", true],
    ["Miss%", true],
    ["Resist%", true],
    ["Min–max", true],
    ["Crits", true],
    ["Shield", true]
  ] as const) {
    const cell = document.createElement("th")
    cell.textContent = label
    if (numeric) cell.className = "num"
    head.append(cell)
  }
  table.append(head)
  for (const row of rows.slice(0, 24)) {
    const tr = document.createElement("tr")
    const values = [
      row.name,
      formatNumber(row.ability.damage || row.ability.healing),
      formatNumber(row.ability.hits),
      missPct(row.ability.hits, row.ability.misses),
      resistPct(row.ability.hits, row.ability.resists),
      hitRange(row.ability.min, row.ability.max, row.ability.hits),
      formatNumber(row.ability.crits),
      formatNumber(row.ability.shield)
    ]
    values.forEach((value, i) => {
      const cell = document.createElement("td")
      cell.textContent = value
      if (i > 0) cell.className = "num"
      tr.append(cell)
    })
    table.append(tr)
  }
  scroll.append(table)
  card.append(scroll)
  return card
}

function abilityRows(detail: Snapshot["meter"]): { name: string; ability: AbilityRow }[] {
  const rows = detail.abilities.map((ability) => ({ name: ability.name, ability }))
  const you = detail.actors.find((actor) => actor.you)
  for (const pet of you?.pets || []) {
    for (const ability of pet.abilities || []) rows.push({ name: `${pet.name} · ${ability.name}`, ability })
  }
  return rows
}

function eventLog(detail: Snapshot["meter"]): HTMLElement {
  const card = el("section", "card")
  card.id = "event-log"
  card.append(el("p", "kicker", "Event log"))
  const filters = el("div", "row filters")
  for (const [id, label] of [["all", "All"], ["you", "You"], ["pet", "Pet"], ["incoming", "Incoming"]] as const) {
    const node = button(label, () => {
      lineFilter = id
      render()
    }, "ghost")
    node.setAttribute("aria-pressed", lineFilter === id ? "true" : "false")
    filters.append(node)
  }
  card.append(filters)
  const lines = filterFightLines(detail.lines, lineFilter)
  if (!lines.length) {
    card.append(el("p", "muted", detail.lines.length ? "Nothing in this filter." : "No lines in this view yet."))
    return card
  }
  card.append(el("p", "faint", `${formatNumber(lines.length)} lines. Right-click a line, or use Alert, to create an alert from it.`))
  card.append(mountVirtualList(lines.map((line) => ({
    text: line.raw,
    tag: line.who
  })), askAlert, 320, nextVlogScroll(rememberedVlogScroll, lines.length * 28), (top) => {
    rememberedVlogScroll = top
  }))
  return card
}

function askAlert(line: string) {
  window.dispatchEvent(new CustomEvent(ALERT_FROM_LINE_EVENT, { detail: emitAlertFromLine(line) }))
  if (api?.createAlertFromLine) void api.createAlertFromLine(line)
  else send({ type: "create-alert-from-line", line })
}

function procCombatMs(s: Snapshot, viewingZone: boolean, viewingRun: boolean): number | null {
  if (viewingZone) return s.procWindow?.zoneCombatMs ?? 0
  if (viewingRun) return s.procWindow?.sessionCombatMs ?? 0
  return s.procWindow?.fight ? s.procWindow.fightCombatMs : null
}

/** Zone, Session, and a reset fight rate over their own clock. The other fight rows already carry their rate. */
function withProcPpm(rows: ProcRow[], combatMs: number): ProcRow[] {
  const minutes = combatMs / 60000
  return rows.map((row) => ({ ...row, ppm: minutes > 0 ? row.fires / minutes : 0 }))
}

function procs(s: Snapshot): HTMLElement {
  if (!s.logPath) return emptyLog(s)
  const wrap = el("div", "stack")
  wrap.id = "proc-window"
  wrap.append(procScopeBar(s))
  const viewingZone = procScope === "zone"
  const viewingRun = procScope === "session"
  if (s.procWindow?.scope !== undefined && s.procWindow.scope !== procScope) {
    wrap.append(el("p", "faint", "Loading this view."))
    return wrap
  }
  const viewingSession = !viewingZone && !viewingRun && s.selected === "session"
  const windowRows = s.procWindow
  const combatMs = procCombatMs(s, viewingZone, viewingRun)
  const raw = viewingZone ? (windowRows?.zone ?? []) : viewingRun ? (windowRows?.session ?? []) : (windowRows?.fight ?? (viewingSession ? s.logProcs : s.meter.procs))
  const all = combatMs == null ? raw : withProcPpm(raw, combatMs)
  const groups = groupProcsByOwner(all)
  const sources = groups.length === 1 ? "1 character" : `${groups.length} characters`
  if (viewingZone) {
    wrap.append(el("p", "faint", "Since the last zone-in. Rates use combat time in this zone only, so time between fights does not lower them."))
  } else if (viewingRun) {
    wrap.append(el("p", "faint", "Since app start or last reset. The log read at launch is not counted. Rates use combat time only, so time between fights does not lower them."))
  } else {
    wrap.append(el("p", "faint", viewingSession
      ? `${all.length} procs from ${sources} in the whole log. Click a proc to see what it did.`
      : `This view follows the selected fight. The whole log has ${s.logProcs.length} ${s.logProcs.length === 1 ? "proc" : "procs"}. Pick the whole log under Combat > Meter for steadier rates.`))
  }
  if (!groups.length) {
    wrap.append(el("p", "", viewingZone
      ? "No procs in this zone yet."
      : viewingRun
        ? "No procs since app start or the last reset."
        : viewingSession ? "No proc, invocation, or exaltation line in this log yet." : "No procs in this fight. The whole log may still have some."))
    return wrap
  }
  const scope = viewingZone ? "This zone, combat time only." : viewingRun ? "Session, combat time only." : viewingSession ? "Whole log, combat time only." : "Selected fight."
  const affinity = viewingZone ? windowRows?.zoneAffinity : viewingRun ? windowRows?.sessionAffinity : windowRows?.fightAffinity
  wrap.append(affinityCard(affinity))
  const value = procValueCard(all, scope)
  if (value) wrap.append(value)
  if (s.gearProcs.length) wrap.append(gearProcCard(s.gearProcs, all, send))
  const spells = spellResistCard(s.meter.spells, all, viewingSession || viewingZone || viewingRun)
  if (spells) wrap.append(spells)
  for (const group of groups) wrap.append(procGroupCard(group, s, affinity))
  return wrap
}

function affinityCard(affinity: { with: number; without: number } | undefined): HTMLElement {
  const card = el("section", "card")
  card.id = "proc-affinity"
  card.append(el("p", "kicker", "Weapon Affinity"))
  const withMs = affinity?.with ?? 0
  const withoutMs = affinity?.without ?? 0
  card.append(el("p", "faint", `Combat time with Weapon Affinity: ${formatAffinityTime(withMs)}. Without: ${formatAffinityTime(withoutMs)}. Each PPM uses only the combat time in that state.`))
  card.append(el("p", "faint", "Unverified: Weapon Affinity is read from “You assume a/an Weapon Affinity stance.” The repo has no sample-log line for that stance and no fade line. The stance is treated as ending only when a different stance is assumed. Zoning and death are assumed not to end it. Time before the first stance line is counted as without, because the stance is unknown."))
  return card
}

function formatAffinityTime(ms: number): string {
  const sec = Math.round(ms / 1000)
  return `${sec}s`
}

function affinityPpm(fires: number, ms: number): number {
  return ms > 0 ? fires / (ms / 60000) : 0
}

function affinityText(fires: number, ppm: number, ms: number): string {
  const sample = fires < FEW_TRIES ? " · few tries" : ""
  return `${fires} · ${ppm.toFixed(1)} / min · ${formatAffinityTime(ms)}${sample}`
}

/** Live ticks replace only the cards and proc rows that changed. Every new node keeps its own listeners. */
function patchProcWindow(s: Snapshot) {
  const current = document.getElementById("proc-window")
  if (!current) return
  // A toggle event comes late, so read what is open off the page before drawing the next copy.
  for (const node of current.querySelectorAll<HTMLDetailsElement>("details[data-fold]")) {
    if (node.open) openFolds.add(node.dataset.fold!)
    else openFolds.delete(node.dataset.fold!)
  }
  const next = procs(s)
  const shape = (node: Element) => [...node.children].map((child) => `${child.tagName}#${child.id}.${child.className}`).join("|")
  if (shape(current) !== shape(next)) {
    current.replaceWith(next)
    return
  }
  patchChildren(current, next)
}

function patchChildren(current: Element, next: Element) {
  const fresh = [...next.children]
  for (const [index, node] of [...current.children].entries()) {
    const other = fresh[index]
    // Owner cards go down to their rows even when nothing shows a change: a closed row still needs the new numbers.
    if (node.classList.contains("proc-list")) patchProcRows(node, other)
    else if (node.classList.contains("proc-owner") && node.children.length === other.children.length) patchChildren(node, other)
    else if (!node.isEqualNode(other)) node.replaceWith(other)
  }
}

/** Rows are matched by proc, so a new proc or a new order leaves the unchanged rows alone. */
function patchProcRows(list: Element, next: Element) {
  const held = new Map([...list.querySelectorAll<HTMLElement>(":scope > [data-proc]")].map((node) => [node.dataset.proc, node]))
  let at = list.firstElementChild
  for (const fresh of [...next.children] as HTMLElement[]) {
    const old = held.get(fresh.dataset.proc)
    held.delete(fresh.dataset.proc)
    const same = old?.isEqualNode(fresh)
    const facts = procFacts.get(fresh)
    if (old && same && facts) procFacts.set(old, facts)
    if (old && !same) {
      if (at === old) at = fresh
      old.replaceWith(fresh)
    }
    const row = old && same ? old : fresh
    if (row === at) at = at.nextElementSibling
    else list.insertBefore(row, at)
  }
  for (const gone of held.values()) gone.remove()
}

function procScopeBar(s?: Snapshot): HTMLElement {
  const bar = el("div", "spread proc-scope")
  const views = el("div", "row filters")
  views.append(procScopeButton("Current fight", "fight"))
  views.append(procScopeButton("Zone", "zone"))
  views.append(procScopeButton("Session", "session"))
  const reset = button("Reset", () => {
    send({ type: "reset-proc-window", view: procScope })
  }, "ghost")
  reset.id = "proc-reset"
  const fightReset = procScope !== "fight" || (s ? typeof s.selected === "number" : true)
  reset.disabled = !fightReset
  const hint = !fightReset
    ? "Reset fight needs a selected fight"
    : procScope === "zone" ? "Reset Zone totals" : procScope === "session" ? "Reset Session totals" : "Reset fight totals"
  reset.title = hint
  reset.setAttribute("aria-label", hint)
  bar.append(views, reset)
  return bar
}

function procScopeButton(label: string, scope: ProcScope): HTMLButtonElement {
  const node = button(label, () => {
    setProcScope(scope)
    render()
  }, "ghost")
  node.setAttribute("aria-pressed", procScope === scope ? "true" : "false")
  return node
}

const PROC_ROWS_PER_OWNER = 40

function procGroupCard(group: ProcGroup, s: Snapshot, affinity?: { with: number; without: number }): HTMLElement {
  const card = el("section", "card proc-owner")
  const head = el("div", "spread")
  const who = el("div", "")
  who.append(el("p", "kicker", group.ownerKind === "you" ? "Your procs" : "Pet procs"))
  who.append(el("h2", "", group.ownerKind === "you" ? s.character || group.owner : group.owner))
  head.append(who)
  const totals = [`${group.rows.length} ${group.rows.length === 1 ? "proc" : "procs"}`, `procced ${timesText(group.count)}`]
  if (group.damage) totals.push(`${formatNumber(group.damage)} damage`)
  if (group.healing) totals.push(`${formatNumber(group.healing)} healing`)
  head.append(el("p", "muted proc-owner-totals", totals.join(" · ")))
  card.append(head)
  const list = el("div", "proc-list")
  for (const row of group.rows.slice(0, PROC_ROWS_PER_OWNER)) list.append(procRow(group, row, s, affinity))
  card.append(list)
  if (group.rows.length > PROC_ROWS_PER_OWNER) {
    card.append(el("p", "faint", `Showing ${PROC_ROWS_PER_OWNER} of ${group.rows.length}, largest first.`))
  }
  return card
}

/** What a row opens with. A kept row gets the newest numbers here, since its closed face may not change. */
const procFacts = new WeakMap<Element, () => HTMLElement>()

function procRow(group: ProcGroup, proc: ProcRow, s: Snapshot, affinity?: { with: number; without: number }): HTMLElement {
  const node = fold(`proc-row:${group.key}:${proc.name}`, "proc-row")
  node.dataset.proc = `${group.key}:${proc.name}`
  const summary = el("summary", "proc-summary")
  const name = el("span", "proc-name", proc.name)
  summary.append(name)
  const tags = el("span", "proc-tags")
  tags.append(tag(procClassLabel(proc.sourceType, proc.name, proc.trigger), proc.sourceType === "unclassified" ? "warn" : "good"))
  tags.append(tag(swingLabel(proc.swing), "warn"))
  if (proc.effect) tags.append(tag(proc.effect, "good"))
  if (proc.inferred) tags.append(tag("Inferred", "warn"))
  summary.append(tags)
  summary.append(el("span", "proc-count", `× ${formatNumber(proc.fires || proc.count)}`))
  const bits = []
  if (proc.damage) bits.push(`${formatNumber(proc.damage)} dmg`)
  if (proc.healing) bits.push(`${formatNumber(proc.healing)} heal`)
  summary.append(el("span", "proc-output muted", bits.join(" · ")))
  node.append(summary)
  procFacts.set(node, () => procDetail(group, proc, s, affinity))
  if (node.open) node.append(procDetail(group, proc, s, affinity))
  node.addEventListener("toggle", () => {
    const detail = procFacts.get(node)
    if (node.open && detail && !node.querySelector(".proc-detail")) node.append(detail())
  })
  return node
}

/** Zone, Session, and a reset fight keep no total to take a share of. */
function withShare(amount: number, share: number): string {
  return share > 0 ? `${formatNumber(amount)} (${Math.round(share * 100)}%)` : formatNumber(amount)
}

function procDetail(group: ProcGroup, proc: ProcRow, s: Snapshot, affinity?: { with: number; without: number }): HTMLElement {
  const body = el("div", "proc-detail stack")
  const stats = el("dl", "proc-stats")
  const stat = (label: string, value: string) => {
    const cell = el("div", "")
    cell.append(el("dt", "", label), el("dd", "", value))
    stats.append(cell)
  }
  stat("Procced", proc.fires ? `${timesText(proc.fires)} · ${proc.ppm.toFixed(1)} / min` : timesText(proc.count))
  const tracked = (proc.affinityWithFires || 0) + (proc.affinityWithoutFires || 0)
  if (!tracked && (proc.count || proc.fires)) {
    stat("With Weapon Affinity", "Not tracked")
    stat("Without Weapon Affinity", "Not tracked")
  } else {
    const withPpm = affinityPpm(proc.affinityWithFires || 0, affinity?.with ?? 0)
    const withoutPpm = affinityPpm(proc.affinityWithoutFires || 0, affinity?.without ?? 0)
    stat("With Weapon Affinity", affinityText(proc.affinityWithFires || 0, withPpm, affinity?.with ?? 0))
    stat("Without Weapon Affinity", affinityText(proc.affinityWithoutFires || 0, withoutPpm, affinity?.without ?? 0))
  }
  stat("Trigger", swingLabel(proc.swing))
  stat("Landed", formatNumber(proc.hits))
  stat("Resisted", group.ownerKind === "pet" && proc.resists === 0 ? "Not tracked" : formatNumber(proc.resists))
  if (group.ownerKind === "you" && proc.resists + proc.bossFires > 0) {
    const value = procValue(proc)
    stat("Raid boss resists", resistText(value.boss))
    stat("Trash resists", resistText(value.trash))
  }
  if (proc.damage) stat("Adds", `${dpsText(procValue(proc).dps)} DPS`)
  if (proc.damage || !proc.healing) stat("Damage", proc.damage ? withShare(proc.damage, proc.damageShare) : "0")
  if (proc.healing) stat("Healing", withShare(proc.healing, proc.healShare))
  if (proc.hits) {
    stat("Average hit", formatNumber(Math.round(procAverage(proc))))
    stat("Biggest hit", proc.max || !proc.damage && !proc.healing ? formatNumber(proc.max) : "Not known since Reset")
    stat("Crits", proc.crits ? `${formatNumber(proc.crits)} (${Math.round((proc.crits / proc.hits) * 100)}%)` : "0")
  }
  if (proc.ranks.length) stat("Proc rank", proc.ranks.join(", "))
  body.append(stats)
  if (/^vampiric embrace$/i.test(proc.name) && proc.damage && !proc.healing) {
    body.append(el("p", "faint", "The log has no lifetap heal amount for Vampiric Embrace here, so only damage is shown."))
  }
  if (group.ownerKind === "pet") {
    body.append(el("p", "faint", "Resists are read from “… resisted your …” lines, which cover your own spells. A pet's resisted procs are not tracked."))
  }
  if (proc.trigger || proc.note) {
    const source = el("p", "", proc.trigger ? `Source: ${proc.trigger}` : "")
    if (proc.note) source.append(infoButton(proc.note))
    body.append(source)
  }
  if (proc.recent.length) body.append(procRecentTable(proc))
  if (proc.editable && group.ownerKind === "you") {
    const edit = fold(`proc:${proc.name}`)
    edit.append(el("summary", "", "Edit"))
    edit.append(procEditor(proc.name, proc.sourceType, proc.trigger || "", proc.note, s.procTypes))
    body.append(edit)
  }
  return body
}

function procRecentTable(proc: ProcRow): HTMLElement {
  const wrap = el("div", "table-scroll")
  wrap.append(el("p", "kicker", proc.recent.length === 1 ? "Last proc" : `Last ${proc.recent.length} procs`))
  const table = el("table", "proc-recent")
  const head = el("tr", "")
  for (const label of ["Time", "Target", "Result"]) head.append(el("th", "", label))
  const thead = el("thead", "")
  thead.append(head)
  const tbody = el("tbody", "")
  for (const hit of [...proc.recent].reverse()) {
    const tr = el("tr", "")
    tr.append(el("td", "faint", formatTimelineClock(hit.t)))
    tr.append(el("td", "", hit.target || "—"))
    tr.append(procResultCell(hit))
    tbody.append(tr)
  }
  table.append(thead, tbody)
  wrap.append(table)
  return wrap
}

function procResultCell(hit: ProcHit): HTMLElement {
  if (hit.kind === "resist") return el("td", "proc-resisted", "Resisted")
  if (hit.kind === "line") return el("td", "muted", hit.spell ? `Fired · ${hit.spell}` : "Fired, no number in the log")
  const cell = el("td", "", `${formatNumber(hit.amount)} ${hit.kind === "heal" ? "healing" : "damage"}`)
  if (hit.crit) cell.append(" ", tag("Crit", "good"))
  return cell
}

function procEditor(name: string, source: string, trigger: string, note: string, types: string[]): HTMLElement {
  const form = el("div", "stack")
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-")
  const type = document.createElement("select")
  type.id = `proc-type-${slug}`
  for (const kind of types) {
    const option = document.createElement("option")
    option.value = kind
    option.textContent = kind
    if (kind === source) option.selected = true
    type.append(option)
  }
  const trig = document.createElement("input")
  trig.id = `proc-trigger-${slug}`
  trig.value = trigger
  trig.placeholder = "Trigger, if you know it"
  const text = document.createElement("textarea")
  text.id = `proc-note-${slug}`
  text.value = note
  const save = button("Save this proc", () => {
    send({ type: "set-proc", name, sourceType: type.value, trigger: trig.value, note: text.value })
  }, "primary")
  form.append(type, trig, text, save)
  return form
}

function leveling(s: Snapshot): HTMLElement {
  const wrap = el("div", "stack")
  wrap.append(chartCard(s))
  if (s.leveling.missing.length) {
    wrap.append(note(`${s.leveling.missing.join(", ")} ${s.leveling.missing.length === 1 ? "is" : "are"} not in the spell file.`))
  }
  if (s.leveling.emptyBuffs) {
    wrap.append(note("These classes have no stacking buffs to recommend. Skills and disciplines are listed below."))
  }
  const controls = el("div", "row")
  controls.append(button(s.loadoutMode === "single" ? "One character" : "Use one character", () => send({ type: "set-mode", mode: "single" }), s.loadoutMode === "single" ? "primary" : "ghost"))
  controls.append(button("Three characters", () => send({ type: "set-mode", mode: "group", recipient: s.groupRecipient }), s.loadoutMode === "group" ? "primary" : "ghost"))
  controls.append(el("span", "muted", `Level ${s.levelUsed}`))
  wrap.append(controls)
  const load = s.leveling.loadout
  wrap.append(buffCard("Recommended loadout", load.recommended))
  const soon = fold("level-upgrades")
  soon.append(el("summary", "", `Upgrades coming${s.leveling.upgrades.length ? ` (${s.leveling.upgrades.length})` : ""}`))
  if (!s.leveling.upgrades.length) soon.append(el("p", "muted", "No better buff enters the loadout in the next five levels."))
  for (const buff of s.leveling.upgrades) soon.append(buffRow(buff))
  wrap.append(soon)
  const unknown = fold("level-unknown")
  unknown.append(el("summary", "", `Stacking unknown${load.stackingUnknown.length ? ` (${load.stackingUnknown.length})` : ""}`))
  if (!load.stackingUnknown.length) unknown.append(el("p", "muted", "Every listed buff has a stacking line."))
  for (const buff of load.stackingUnknown) unknown.append(buffRow(buff))
  wrap.append(unknown)
  const extra = [...load.shortDuration, ...load.healOverTime, ...load.petBuffs]
  if (extra.length) {
    const other = fold("level-extra")
    other.append(el("summary", "", `Short buffs, heals, and pets (${extra.length})`))
    for (const buff of extra) other.append(buffRow(buff))
    wrap.append(other)
  }
  for (const klass of s.leveling.melee) wrap.append(meleeCard(klass))
  const search = document.createElement("input")
  search.id = "spell-search"
  search.placeholder = "Find a spell"
  search.value = query
  search.addEventListener("input", () => {
    query = search.value
    render()
  })
  wrap.append(search)
  const needle = query.trim().toLowerCase()
  const spells = [...s.leveling.current, ...s.leveling.upcoming].filter((spell) => !needle || `${spell.name} ${spell.className} ${spell.type}`.toLowerCase().includes(needle))
  const list = el("section", "card")
  list.append(el("p", "kicker", "Spells"))
  if (!spells.length) list.append(el("p", "muted", "No spells match."))
  for (const spell of spells.slice(0, 80)) {
    const row = el("div", "spell")
    const head = el("div", "spread")
    head.append(el("b", "", spell.rankLabel || spell.name))
    head.append(el("span", "muted", `${spell.className} ${spell.level}${spell.level > s.levelUsed ? " · upcoming" : ""}`))
    row.append(head)
    const bits = [spell.type, spell.scribed == null ? "" : spell.scribed ? "In the spellbook" : "Not in the spellbook", spell.higher, spell.usableFrom || ""].filter(Boolean)
    if (bits.length) row.append(el("p", "faint", bits.join(" · ")))
    if (spell.durationDetail && !/wiki duration/i.test(spell.durationDetail)) row.append(el("p", "faint", spell.durationDetail))
    list.append(row)
  }
  if (spells.length > 80) list.append(el("p", "faint", `Showing 80 of ${spells.length}. Narrow the search to see the rest.`))
  wrap.append(list)
  return wrap
}

function meleeCard(klass: Snapshot["leveling"]["melee"][number]): HTMLElement {
  const card = el("section", "card")
  card.append(el("p", "kicker", `${klass.className} skills`))
  card.append(el("p", "", klass.note || "This class has no spell list."))
  if (klass.discsUnverified) {
    card.append(el("p", "faint", "Berserker, Monk, and Warrior disciplines are unverified as live on Legends. The wiki says only Rogue poison discs are. Durations here are not timed from the log."))
  }
  if (klass.stances.length) card.append(el("p", "muted", `Stances and invocations: ${klass.stances.join(", ")}`))
  const list = el("div", "stack")
  for (const skill of klass.skills.slice(0, 12)) list.append(el("p", "faint", `${skill.name} · ${skill.level} · ${skill.group}`))
  if (klass.skills.length > 12) list.append(el("p", "faint", `${klass.skills.length - 12} more skills at this level.`))
  for (const disc of klass.disciplines) {
    list.append(el("p", "", `${disc.name} · discipline · level ${disc.level}${disc.duration ? ` · ${disc.duration}` : ""}`))
  }
  for (const poison of klass.poisons) {
    const strike = poison.strikes ? ` · strike ${poison.strikes}` : ""
    list.append(el("p", "", `${poison.name} · poison · level ${poison.level}${strike}`))
  }
  if (!klass.skills.length && !klass.disciplines.length && !klass.poisons.length) {
    list.append(el("p", "muted", "Nothing for this class is listed at the current level."))
  }
  card.append(list)
  return card
}

function buffCard(title: string, rows: Snapshot["leveling"]["loadout"]["recommended"]): HTMLElement {
  const card = el("section", "card")
  card.append(el("p", "kicker", title))
  if (!rows.length) card.append(el("p", "muted", "None at this level."))
  for (const buff of rows) card.append(buffRow(buff))
  return card
}

function buffRow(buff: Snapshot["leveling"]["loadout"]["recommended"][number]): HTMLElement {
  const row = el("div", "spell")
  row.append(el("b", "", buff.yourRankLabel || buff.name))
  const bits = [`${buff.class} ${buff.level}`, buff.duration]
  if (buff.stacking_groups.length) bits.push(buff.stacking_groups[0])
  if (buff.higherRanks.length) bits.push(`rank up to ${buff.higherRanks[buff.higherRanks.length - 1]}`)
  const line = el("p", "faint", bits.filter(Boolean).join(" · "))
  const detail = buff.durationInfo?.detail || ""
  if (detail) line.append(infoButton(detail))
  row.append(line)
  return row
}

function epics(s: Snapshot): HTMLElement {
  const wrap = el("div", "stack")
  const sub = el("div", "row")
  for (const [id, label] of [["steps", "Epic steps"], ["sky", "Plane of Sky"], ["keys", "Kunark keys"]] as const) {
    const node = button(label, () => {
      epicPane = id
      render()
    }, epicPane === id ? "primary" : "ghost")
    node.id = `epic-pane-${id}`
    sub.append(node)
  }
  wrap.append(sub)
  if (epicPane === "keys") {
    wrap.append(el("p", "faint", "Old Sebilis and Veeshan's Peak keys, from the EverQuest Legends Wiki. Loot lines tick a step when every item on it has dropped, and the checkbox still works."))
    if (!s.kunarkKeys.length) wrap.append(el("p", "", "The key quest file is not loaded."))
    for (const guide of s.kunarkKeys) {
      const card = el("article", "card")
      card.append(el("h2", "", `${guide.className} · ${guide.epicName}`))
      const next = guide.steps.find((step) => !step.done)
      if (next) card.append(stepBlock(guide.className, next))
      else card.append(el("p", "", "Every step is marked done."))
      const rest = guide.steps.filter((step) => step !== next)
      if (rest.length) {
        const more = epicFold(`${guide.className}:keys`, `${rest.length} more ${rest.length === 1 ? "step" : "steps"}`)
        for (const step of rest) more.append(stepBlock(guide.className, step))
        card.append(more)
      }
      wrap.append(card)
    }
    return wrap
  }
  if (epicPane === "sky") {
    wrap.append(skyPane(s))
    return wrap
  }
  const scope = el("div", "row")
  scope.append(button("Your classes", () => {
    epicScope = "mine"
    render()
    send({ type: "set-epic-scope", scope: "mine" })
  }, epicScope === "mine" ? "primary" : "ghost"))
  scope.append(button("All classes", () => {
    epicScope = "all"
    render()
    send({ type: "set-epic-scope", scope: "all" })
  }, epicScope === "all" ? "primary" : "ghost"))
  wrap.append(scope)
  if (s.inventoryPrompt) wrap.append(note(s.inventoryPrompt, "warn"))
  else if (s.inventoryName) {
    const when = s.inventoryWhen ? `Inventory exported ${s.inventoryWhen}` : "Inventory export"
    wrap.append(el("p", "muted", `${when} · ${s.inventoryName} · ${formatNumber(s.inventoryCount)} items`))
  }
  const active = s.classes.filter((name) => name.length > 0)
  const guides = epicScope === "all" ? s.epics.classes : s.epics.classes.filter((guide) => active.includes(guide.className))
  if (epicScope === "mine" && !guides.length) wrap.append(el("p", "", "Choose three classes in Settings to see their epic steps."))
  if (s.epics.note) wrap.append(note(s.epics.note))
  for (const guide of guides) {
    const card = el("article", "card")
    const head = el("div", "spread")
    head.append(el("h2", "", `${guide.className} · ${guide.epicName}`))
    head.append(button("Refresh from the wiki", () => send({ type: "refresh-epic", className: guide.className }), "ghost"))
    card.append(head)
    const required = guide.steps.filter((step) => !optionalStep(step))
    const finished = required.filter((step) => step.done).length
    const tally = itemTally(guide.steps)
    const pct = required.length ? Math.round((finished / required.length) * 100) : 0
    card.append(el("p", "muted", `${finished} of ${required.length} steps · ${tally.have} of ${tally.total} tracked items · ${guide.reward}`))
    const bar = el("div", "epic-progress")
    const fill = el("span")
    fill.style.width = `${pct}%`
    bar.append(fill)
    card.append(bar)
    const meta = el("p", "muted")
    meta.append(document.createTextNode(`${scrapedLabel(guide.scrapedAt)} · `))
    if (guide.sourceUrl) {
      const link = button("Wiki page", () => send({ type: "open-external", url: guide.sourceUrl }), "ghost")
      link.className = "texty"
      meta.append(link)
    }
    card.append(meta)
    for (const noteText of guide.checklistNotes) card.append(el("p", "faint", noteText))
    if (guide.eqlNotes.length) {
      const eql = epicFold(`${guide.className}:eql`, "EverQuest Legends notes")
      for (const noteText of guide.eqlNotes) eql.append(el("p", "", noteText))
      card.append(eql)
    }
    const next = guide.steps.find((step) => !optionalStep(step) && !step.done)
    const rest = guide.steps.filter((step) => step !== next && !optionalStep(step) && !step.done)
    const folded = guide.steps.filter((step) => optionalStep(step) || step.done)
    if (next) card.append(stepBlock(guide.className, next))
    else card.append(el("p", "", "Every required step is checked off."))
    if (rest.length) {
      const more = epicFold(`${guide.className}:more`, `${rest.length} more required ${rest.length === 1 ? "step" : "steps"}`)
      for (const step of rest) more.append(stepBlock(guide.className, step))
      card.append(more)
    }
    if (folded.length) {
      const done = epicFold(`${guide.className}:done`, `Optional and finished (${folded.length})`)
      for (const step of folded) done.append(stepBlock(guide.className, step))
      card.append(done)
    }
    wrap.append(card)
  }
  return wrap
}

function epicFold(key: string, summary: string): HTMLElement {
  const node = el("details", "fold") as HTMLDetailsElement
  node.open = openEpicFolds.has(key)
  node.addEventListener("toggle", () => {
    if (node.open) openEpicFolds.add(key)
    else openEpicFolds.delete(key)
  })
  node.append(el("summary", "", summary))
  return node
}

function scrapedLabel(iso: string | null): string {
  if (!iso) return "Bundled steps"
  const when = new Date(iso)
  if (Number.isNaN(when.getTime())) return "Bundled steps"
  const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][when.getUTCMonth()]
  return `Scraped ${month} ${when.getUTCDate()}, ${when.getUTCFullYear()}`
}

function optionalStep(step: Snapshot["epics"]["classes"][number]["steps"][number]): boolean {
  return step.optional || /not required/i.test(step.title)
}

function itemTally(steps: Snapshot["epics"]["classes"][number]["steps"]): { have: number; total: number } {
  let have = 0
  let total = 0
  for (const step of steps) {
    if (optionalStep(step)) continue
    for (const item of step.items) {
      if (item.ambiguous) continue
      total += 1
      if (step.done || item.have >= item.need) have += 1
    }
  }
  return { have, total }
}

function stepBlock(className: string, step: Snapshot["epics"]["classes"][number]["steps"][number]): HTMLElement {
  const block = el("div", "step")
  const title = el("h3", "step-check")
  const box = document.createElement("input")
  box.type = "checkbox"
  box.id = `epic-step-${className.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${step.n}`
  box.checked = step.done
  box.setAttribute("aria-label", `${step.done ? "Checked" : "Not checked"}: ${step.title}`)
  box.addEventListener("change", () => send({ type: "toggle-epic", className, step: step.n, done: box.checked }))
  // The heading is a flex row, so the words and any location button share one span.
  const words = el("span", "", `${step.n}. `)
  words.append(waypointText(step.title, `${box.id}-title`))
  title.append(box, words)
  block.append(title)
  const tags = el("p", "")
  if (step.autoReason === "reward") tags.append(tag("Reward is in inventory", "good"))
  else if (step.auto) tags.append(tag("Inventory has the items", "good"))
  else if (step.done) tags.append(tag("Checked", "good"))
  else if (step.ready) tags.append(tag("All items in hand", "good"))
  if (step.ambiguous) tags.append(tag("Wiki wording is unclear", "warn"))
  const tracked = step.items.filter((item) => !item.ambiguous)
  const held = tracked.filter((item) => item.have >= item.need).length
  if (tracked.length) tags.append(el("span", "muted", `${held} of ${tracked.length} items`))
  block.append(tags)
  if (step.zone || step.npc) block.append(el("p", "muted", [step.zone, step.npc].filter(Boolean).join(" · ")))
  if (step.bullets.length) {
    const list = el("ul", "bullets")
    step.bullets.forEach((bullet, index) => {
      const item = el("li")
      item.append(waypointText(bullet, `${box.id}-b${index}`))
      list.append(item)
    })
    block.append(list)
  }
  if (step.instructions) {
    const how = el("p")
    how.append(waypointText(step.instructions, `${box.id}-how`))
    block.append(how)
  }
  for (const noteText of step.notes) block.append(el("p", "faint", noteText))
  for (const item of step.items) {
    const owned = !item.ambiguous && item.have >= item.need
    const line = el("p", owned ? "item owned" : "item")
    const mark = el("span", owned ? "tick on" : "tick", owned ? "✓" : "○")
    mark.setAttribute("aria-hidden", "true")
    line.append(mark)
    line.append(el("b", "", `${item.have}/${item.need} ${item.name}`))
    if (item.ambiguous) line.append(tag("Wiki did not name this", "warn"))
    else if (item.match === "fuzzy") line.append(tag("Similar name", "warn"))
    else if (owned) line.append(tag("Owned", "good"))
    if (item.places.length) line.append(el("span", "faint", ` · ${item.places.join("; ")}`))
    else if (item.how) line.append(el("span", "faint", ` · ${item.how}`))
    block.append(line)
  }
  return block
}

function inventory(s: Snapshot): HTMLElement {
  const wrap = el("div", "stack")
  const head = el("section", "card stack")
  head.append(el("p", "kicker", "Inventory"))
  if (s.inventoryWhen) head.append(el("p", "", `Exported ${s.inventoryWhen}`))
  head.append(el("p", "faint", "Run /outputfile inventory in game to refresh."))
  if (!s.gear) {
    head.append(el("p", "", s.inventoryPrompt || "No inventory export found."))
    wrap.append(head)
    return wrap
  }
  head.append(el("p", "", `${formatNumber(s.gear.total)} items`))
  const search = document.createElement("input")
  search.id = "inv-search"
  search.placeholder = "Find an item"
  search.value = invQuery
  search.addEventListener("input", () => {
    invQuery = search.value
    render()
  })
  head.append(search)
  const filters = el("div", "row filters")
  for (const [id, label] of [["all", "All"], ["worn", "Worn"], ["bag", "Bags"], ["bank", "Bank"], ["other", "Other"]] as const) {
    const b = button(label, () => {
      invFilter = id
      render()
    }, invFilter === id ? "primary" : "ghost")
    b.setAttribute("aria-pressed", invFilter === id ? "true" : "false")
    filters.append(b)
  }
  head.append(filters)
  wrap.append(head)
  const q = invQuery.trim().toLowerCase()
  const hits = flattenGear(s.gear).filter((item) => (invFilter === "all" || item.where === invFilter) && (!q || item.name.toLowerCase().includes(q)))
  if (q) {
    const found = el("section", "card stack")
    found.append(el("p", "kicker", "Matches"))
    if (!hits.length) found.append(el("p", "muted", "No items match."))
    for (const item of hits.slice(0, 40)) {
      const line = el("p", "item")
      line.append(gearName(item, invQuery))
      line.append(el("span", "faint", ` · ${item.whereLabel}`))
      found.append(line)
    }
    if (hits.length > 40) found.append(el("p", "faint", `Showing 40 of ${hits.length}. Narrow the search to see the rest.`))
    wrap.append(found)
  }
  const show = (where: GearItem["where"]) => invFilter === "all" || invFilter === where
  if (show("worn")) wrap.append(wornSection(s.gear.worn, q))
  if (show("bag")) wrap.append(containerSection("Bags", "General 1–12", s.gear.bags, q))
  if (show("bank")) wrap.append(containerSection("Bank", "Bank 1–16", s.gear.bank, q))
  if (show("other")) wrap.append(otherSection(s.gear.other, q))
  return wrap
}

function wornSection(slots: WornSlotView[], q: string): HTMLElement {
  const card = el("section", "card stack")
  card.append(el("p", "kicker", "Worn"))
  const grid = el("div", "doll")
  for (const slot of slots) {
    const sockets = slot.sockets.filter((item) => !q || item.name.toLowerCase().includes(q))
    const self = Boolean(slot.item && (!q || slot.item.name.toLowerCase().includes(q)))
    if (q && !self && !sockets.length) continue
    const cell = el("article", slot.empty ? "slot empty" : "slot")
    if (slot.area) cell.style.gridArea = slot.area
    cell.append(el("b", "", slot.label))
    if (slot.item && (!q || self)) cell.append(gearName(slot.item, invQuery))
    else if (!slot.item) cell.append(el("p", "faint", "Empty"))
    if (sockets.length) {
      const more = fold(`sockets:${slot.label}`, "sockets")
      if (q) more.open = true
      more.append(el("summary", "", sockets.length === 1 ? "1 socket" : `${sockets.length} sockets`))
      for (const socket of sockets) {
        const line = el("p", "socket")
        line.append(el("span", "faint", `${socket.slot} `))
        line.append(gearName(socket, invQuery))
        more.append(line)
      }
      cell.append(more)
    }
    grid.append(cell)
  }
  card.append(grid)
  return card
}

function containerSection(title: string, hint: string, boxes: ContainerView[], q: string): HTMLElement {
  const card = el("section", "card stack")
  card.append(el("p", "kicker", title))
  card.append(el("p", "faint", hint))
  const grid = el("div", "bags")
  for (const box of boxes) {
    const items = box.items.filter((item) => itemMatches(item, q) || item.sockets.some((socket) => !q || socket.name.toLowerCase().includes(q)))
    const containerHit = Boolean(box.container && (!q || box.container.name.toLowerCase().includes(q)))
    if (q && !containerHit && !items.length) continue
    const cell = el("article", box.empty ? "bag empty" : "bag")
    cell.append(el("b", "", box.label))
    if (box.container && (!q || containerHit)) cell.append(gearName(box.container, invQuery))
    else if (box.empty) cell.append(el("p", "faint", "Empty"))
    for (const item of items) {
      if (q && !item.name.toLowerCase().includes(q) && !item.sockets.some((socket) => socket.name.toLowerCase().includes(q))) continue
      const line = el("p", "socket")
      if (!q || item.name.toLowerCase().includes(q)) line.append(gearName(item, invQuery))
      for (const socket of item.sockets) {
        if (q && !socket.name.toLowerCase().includes(q)) continue
        const sub = el("span", "faint", "")
        sub.append(document.createTextNode(q && !item.name.toLowerCase().includes(q) ? "" : " · "))
        line.append(gearName(socket, invQuery))
      }
      cell.append(line)
    }
    grid.append(cell)
  }
  card.append(grid)
  return card
}

function otherSection(groups: ContainerView[], q: string): HTMLElement {
  const wrap = el("div", "stack")
  const order = ["Equipment", "Personal", "Augmentation", "Hoard", "Activated", "Held", "Other"]
  const names = [...new Set([...order, ...groups.map((group) => group.group)])]
  for (const name of names) {
    const list = groups.filter((group) => group.group === name)
    if (!list.length) continue
    const matched = list.filter((group) => groupHas(group, q))
    if (q && !matched.length) continue
    const block = fold(`inv-other:${name}`)
    if (q) block.open = true
    const count = list.reduce((n, group) => n + (group.container ? 1 : 0) + group.items.length + group.items.reduce((m, item) => m + item.sockets.length, 0), 0)
    block.append(el("summary", "", `${name} · ${formatNumber(count)}`))
    for (const group of (q ? matched : list)) {
      if (group.container && (!q || group.container.name.toLowerCase().includes(q))) {
        const line = el("p", "item")
        line.append(gearName(group.container, invQuery))
        line.append(el("span", "faint", ` · ${group.label}`))
        block.append(line)
      }
      for (const item of group.items) {
        if (q && !item.name.toLowerCase().includes(q) && !item.sockets.some((socket) => socket.name.toLowerCase().includes(q))) continue
        if (!q || item.name.toLowerCase().includes(q)) {
          const line = el("p", "item")
          line.append(gearName(item, invQuery))
          if (group.label !== name) line.append(el("span", "faint", ` · ${group.label}`))
          block.append(line)
        }
        for (const socket of item.sockets) {
          if (q && !socket.name.toLowerCase().includes(q)) continue
          const line = el("p", "item")
          line.append(gearName(socket, invQuery))
          block.append(line)
        }
      }
    }
    wrap.append(block)
  }
  return wrap
}

function groupHas(group: ContainerView, q: string): boolean {
  if (!q) return true
  if (group.container && group.container.name.toLowerCase().includes(q)) return true
  return group.items.some((item) => item.name.toLowerCase().includes(q) || item.sockets.some((socket) => socket.name.toLowerCase().includes(q)))
}

function itemMatches(item: GearItem, q: string): boolean {
  return !q || item.name.toLowerCase().includes(q)
}

function gearName(item: GearItem, q: string): HTMLElement {
  const row = el("span", "gear-name")
  attachItemTip(row, item.name)
  if (item.wiki) {
    const link = el("button", "texty") as HTMLButtonElement
    link.type = "button"
    link.append(highlight(item.name, q))
    link.addEventListener("click", () => send({ type: "open-external", url: item.wiki || "" }))
    row.append(link)
  } else {
    row.append(highlight(item.name, q))
  }
  if (item.count > 1) row.append(el("span", "faint", ` × ${formatNumber(item.count)}`))
  if (item.epic) row.append(tag("Epic", "warn"))
  return row
}

function highlight(text: string, q: string): HTMLElement {
  const span = document.createElement("span")
  const needle = q.trim()
  if (!needle) {
    span.textContent = text
    return span
  }
  const lower = text.toLowerCase()
  const want = needle.toLowerCase()
  let from = 0
  let at = lower.indexOf(want)
  if (at < 0) {
    span.textContent = text
    return span
  }
  while (at >= 0) {
    if (at > from) span.append(text.slice(from, at))
    const mark = document.createElement("mark")
    mark.textContent = text.slice(at, at + want.length)
    span.append(mark)
    from = at + want.length
    at = lower.indexOf(want, from)
  }
  if (from < text.length) span.append(text.slice(from))
  return span
}

function updateBanner(s: Snapshot): HTMLElement | null {
  if (s.updateStatus !== "available" || !s.updateVersion || s.updateDismissed) return null
  const block = el("div", "banner")
  block.append(el("strong", "", `Lorekeeper ${s.updateVersion} is available`))
  if (s.updateNotes) {
    const notes = s.updateNotes.length > 700 ? `${s.updateNotes.slice(0, 700)}…` : s.updateNotes
    block.append(el("p", "note", notes))
  }
  const row = el("div", "row")
  row.append(button("Update now", () => send({ type: "update-now" }), "primary"))
  row.append(button("Later", () => send({ type: "update-later" }), "ghost"))
  block.append(row)
  return block
}

function historyBar(pct: number): HTMLElement {
  const bar = el("div", "hist")
  const fill = document.createElement("i")
  fill.style.width = `${Math.max(0, Math.min(100, pct))}%`
  bar.append(fill, el("span", "", `Reading older history... ${pct}%`))
  return bar
}

function lootRowToken(row: LootRow): string {
  return [row.t, row.sessionId, row.sessionStart, row.zone, row.count, row.disposition, row.item, row.from].join("\t")
}

function lootCacheKey(s: Snapshot): string {
  const rows = s.loot
  const first = rows[0]
  const last = rows.length > 1 ? rows[rows.length - 1] : undefined
  return [
    s.logPath || "",
    s.coin,
    s.playSession.id,
    s.playSession.start,
    lootGroup,
    lootTimeframe,
    lootChromeVersion,
    rows.length,
    first ? lootRowToken(first) : "",
    last ? lootRowToken(last) : ""
  ].join("\n")
}

function loot(s: Snapshot): HTMLElement {
  const key = lootCacheKey(s)
  if (lootViewNode && key === lootViewKey) return lootViewNode
  if (!s.logPath) {
    lootViewKey = key
    lootViewNode = emptyLog(s)
    return lootViewNode
  }
  const view = buildLootView(s.loot, lootGroup, lootTimeframe, { currentSessionId: s.playSession.id })
  const showZone = lootGroupShowsZone(lootGroup)
  const wrap = el("div", "stack")
  wrap.append(lootChoices("Group by", LOOT_GROUPS, lootGroup, (next) => {
    lootGroup = next
    render()
  }))
  wrap.append(lootChoices("Timeframe", LOOT_TIMES, lootTimeframe, (next) => {
    lootTimeframe = next
    render()
  }))
  wrap.append(el("p", "", lootCountLine(s.coin, view.entries, view.items)))
  if (!s.loot.length) {
    wrap.append(el("p", "muted", "No loot lines in this log yet. Lorekeeper keeps drops, sales, depot moves, and collection turn-ins."))
    lootViewKey = key
    lootViewNode = wrap
    return wrap
  }
  if (!view.entries) {
    wrap.append(el("p", "muted", "No loot in this timeframe."))
    lootViewKey = key
    lootViewNode = wrap
    return wrap
  }
  if (lootGroup === "flat") {
    const card = el("section", "card")
    card.append(el("p", "kicker", "Loot"))
    card.append(lootTable(view.groups[0]?.rows || [], showZone, `flat|${lootTimeframe}`))
    wrap.append(card)
    lootViewKey = key
    lootViewNode = wrap
    return wrap
  }
  let budget = LOOT_PAGE
  for (const group of view.groups) {
    const storeKey = `${lootGroup}|${lootTimeframe}|${group.key}`
    const defaultOpen = budget > 0
    if (defaultOpen) budget -= Math.min(group.rows.length, LOOT_PAGE)
    const open = lootGroupState.has(storeKey) ? Boolean(lootGroupState.get(storeKey)) : defaultOpen
    wrap.append(lootGroupCard(lootGroup, group, showZone, open))
  }
  lootViewKey = key
  lootViewNode = wrap
  return wrap
}

function lootChoices<T extends string>(label: string, choices: [T, string][], current: T, pick: (next: T) => void): HTMLElement {
  const row = el("div", "row filters")
  row.setAttribute("role", "group")
  row.setAttribute("aria-label", label)
  row.append(el("span", "muted", label))
  for (const [id, text] of choices) {
    const node = button(text, () => pick(id), "ghost")
    node.setAttribute("aria-pressed", current === id ? "true" : "false")
    row.append(node)
  }
  return row
}

function lootTotalsText(entries: number, items: number): string {
  const entryWord = entries === 1 ? "entry" : "entries"
  const itemWord = items === 1 ? "item" : "items"
  return `${entries} loot ${entryWord} · ${items} ${itemWord}`
}

function lootCountLine(coin: string, entries: number, items: number): string {
  return `Coin on corpses: ${coin} · ${lootTotalsText(entries, items)}`
}

function lootGroupCard(groupBy: LootGroupBy, group: LootGroup, showZone: boolean, open: boolean): HTMLElement {
  const storeKey = `${groupBy}|${lootTimeframe}|${group.key}`
  const node = document.createElement("details")
  node.className = "card loot-group"
  node.open = open
  const summary = document.createElement("summary")
  const head = el("div", "loot-head")
  const kicker = groupBy === "session" ? "Session" : groupBy === "zone" ? "Zone" : "Zone + session"
  head.append(el("p", "kicker", kicker))
  head.append(el("strong", "", lootGroupTitle(groupBy, group)))
  summary.append(head, el("span", "muted", lootTotalsText(group.entries, group.items)))
  node.append(summary)
  if (open) node.append(lootTable(group.rows, showZone, storeKey))
  node.addEventListener("toggle", () => {
    const previous = lootGroupState.has(storeKey) ? Boolean(lootGroupState.get(storeKey)) : open
    if (node.open === previous) return
    lootGroupState.set(storeKey, node.open)
    if (node.open && !node.querySelector("table")) node.append(lootTable(group.rows, showZone, storeKey))
    lootChromeVersion++
  })
  return node
}

function lootGroupTitle(groupBy: LootGroupBy, group: LootGroup): string {
  if (groupBy === "zone") return lootZoneLabel(group.zone)
  if (groupBy === "session") return formatSessionStart(group.sessionStart)
  return `${lootZoneLabel(group.zone)} · ${formatSessionStart(group.sessionStart)}`
}

function lootTable(rows: LootRow[], showZone: boolean, expandKey: string): HTMLElement {
  const wrap = el("div", "stack")
  const open = lootExpanded.has(expandKey)
  const shown = open ? rows : rows.slice(0, LOOT_PAGE)
  const table = document.createElement("table")
  const head = document.createElement("tr")
  const labels = showZone ? ["Item", "Where it went", "From", "Zone", "Time"] : ["Item", "Where it went", "From", "Time"]
  for (const label of labels) {
    const cell = document.createElement("th")
    cell.textContent = label
    head.append(cell)
  }
  table.append(head)
  for (const row of shown) table.append(lootLine(row, showZone))
  wrap.append(table)
  if (rows.length > LOOT_PAGE) {
    wrap.append(button(open ? "Show fewer" : `Show all ${rows.length}`, () => {
      if (open) lootExpanded.delete(expandKey)
      else lootExpanded.add(expandKey)
      lootChromeVersion++
      render()
    }, "ghost"))
  }
  return wrap
}

function lootLine(row: LootRow, showZone: boolean): HTMLTableRowElement {
  const tr = document.createElement("tr")
  const item = document.createElement("td")
  const name = el("span", "item-name", `${row.count} ${row.item}`)
  attachItemTip(name, row.item)
  item.append(name)
  const where = document.createElement("td")
  where.textContent = LOOT_WHERE[row.disposition] || row.disposition
  const from = document.createElement("td")
  from.textContent = row.from
  const time = document.createElement("td")
  time.textContent = formatLootTime(row.t)
  tr.append(item, where, from)
  if (showZone) {
    const zone = document.createElement("td")
    zone.textContent = lootZoneLabel(row.zone)
    tr.append(zone)
  }
  tr.append(time)
  return tr
}

function patches(s: Snapshot): HTMLElement {
  const wrap = el("div", "stack")
  const head = el("div", "spread")
  head.append(el("div", ""))
  head.append(button(s.patches.loading ? "Checking…" : "Check for notes", () => send({ type: "refresh-patches" }), "primary"))
  wrap.append(head)
  if (s.patches.error) wrap.append(note(s.patches.error, "warn"))
  if (s.patches.loading && !s.patches.cards.length) wrap.append(el("p", "", "Checking the official patch list…"))
  if (!s.patches.cards.length && !s.patches.loading) wrap.append(el("p", "", "No notes are saved on this computer yet. Check again when everquestlegends.com can be reached. Full note text is never stored."))
  const anyNew = s.patches.cards.some((card) => card.isNew)
  if (anyNew) wrap.append(button("Mark these as seen", () => send({ type: "seen-patches" }), "ghost"))
  for (const card of s.patches.cards) {
    const block = el("article", "patch")
    const title = el("h3", "", card.title)
    block.append(title)
    const tags = el("p", "")
    tags.append(tag(card.kind, card.kind === "hotfix" ? "warn" : "good"))
    if (card.isNew) tags.append(tag("New since last look", "warn"))
    if (card.partial) tags.append(tag("Partial parse", ""))
    tags.append(el("span", "muted", [card.date, card.source === "wiki" ? "wiki fallback" : "official"].filter(Boolean).join(" · ")))
    block.append(tags)
    block.append(el("p", "", card.excerpt))
    block.append(button("Open on site", () => send({ type: "open-external", url: card.url }), "ghost"))
    wrap.append(block)
  }
  return wrap
}

function settings(s: Snapshot): HTMLElement {
  const page = el("div", "stack")
  page.append(updateCard(s), historyCard(s), overlayCard(s))
  const wrap = el("div", "grid-2")
  const log = el("section", "card stack")
  log.append(el("p", "kicker", "Log"))
  log.append(el("p", "", s.logPath || "No log selected."))
  log.append(el("p", "faint", `Folder: ${s.logDir}`))
  log.append(el("p", "faint", `The usual Windows folder is ${DEFAULT_LOG_DIR}`))
  const buttons = el("div", "row")
  buttons.append(button("Choose log folder", () => send({ type: "pick-dir" }), "primary"))
  buttons.append(button("Open logs folder", () => send({ type: "open-logs" }), "ghost"))
  buttons.append(button("Choose a log file", () => send({ type: "pick-log" }), "ghost"))
  const follow = button(s.followNewest ? "Following the newest log" : "Follow the newest log", () => send({ type: "follow-newest", on: !s.followNewest }), "ghost")
  buttons.append(follow)
  log.append(buttons)
  for (const file of s.logs.slice(0, 8)) {
    const b = button(`${file.character} · ${file.server}`, () => send({ type: "select-log", path: file.path }), "ghost")
    log.append(b)
  }
  const play = el("section", "card stack")
  play.append(el("p", "kicker", "Character"))
  const detected = s.detectedClasses.filter((name) => name.length > 0)
  play.append(el("p", "", s.classSource === "auto"
    ? (s.whoClasses.length
      ? `Detected from /who: ${detected.join(", ")}`
      : detected.length
        ? `Detected from spells: ${detected.join(", ")}`
        : "Classes will be detected from the log.")
    : "Classes are set by hand."))
  if (s.invocation) play.append(el("p", "faint", `Invocation: ${labelName(s.invocation)}`))
  const source = el("div", "row")
  source.append(button("Use detected classes", () => send({ type: "set-class-source", source: "auto" }), s.classSource === "auto" ? "primary" : "ghost"))
  source.append(button("Choose classes myself", () => send({ type: "set-class-source", source: "manual" }), s.classSource === "manual" ? "primary" : "ghost"))
  play.append(source)
  const picks = el("div", "row")
  s.classes.forEach((name, index) => {
    const select = document.createElement("select")
    select.className = "class"
    select.id = `class-${index}`
    for (const klass of CLASSES) {
      const option = document.createElement("option")
      option.value = klass.name
      option.textContent = klass.name
      if (klass.name === name) option.selected = true
      select.append(option)
    }
    select.addEventListener("change", () => {
      const values = [0, 1, 2].map((i) => (document.getElementById(`class-${i}`) as HTMLSelectElement).value)
      send({ type: "set-classes", classes: values })
    })
    picks.append(select)
  })
  play.append(picks)
  const level = document.createElement("input")
  level.id = "level-override"
  level.type = "number"
  level.min = "1"
  level.max = "55"
  level.placeholder = "Level override"
  level.value = s.level ? String(s.levelUsed) : ""
  level.addEventListener("change", () => send({ type: "set-level", level: level.value ? Number(level.value) : null }))
  play.append(level)
  const scribed = document.createElement("select")
  scribed.id = "scribed-spells"
  for (const [value, label] of [
    ["unknown", "Scribed spells after Reincarnation: unknown"],
    ["kept", "Assume scribed spells are kept"],
    ["rescribed", "Assume scribed spells must be relearned"]
  ] as const) {
    const option = document.createElement("option")
    option.value = value
    option.textContent = label
    if (value === s.keepScribed) option.selected = true
    scribed.append(option)
  }
  scribed.addEventListener("change", () => send({ type: "set-scribed", value: scribed.value as Snapshot["keepScribed"] }))
  play.append(scribed)
  play.append(el("p", "faint", s.spellbooks.length ? `Spellbook files: ${s.spellbooks.join(", ")}` : "No spellbook export found. A file named Char_server-CLASS-Spellbook.txt is read when it is there."))
  const warn = document.createElement("input")
  warn.id = "buff-warn"
  warn.type = "number"
  warn.min = "5"
  warn.max = "120"
  warn.value = String(s.buffWarnSec)
  warn.addEventListener("change", () => send({ type: "set-warn", seconds: Number(warn.value) }))
  play.append(el("p", "muted", "Seconds of warning before a buff timer ends"))
  play.append(warn)
  play.append(el("p", "faint", "Changing a class below switches to a manual override."))
  const about = el("section", "card stack")
  about.append(el("p", "kicker", "About"))
  const notes = fold("about-counts")
  notes.append(el("summary", "", "How the numbers are counted"))
  notes.append(el("p", "", "The headline is the fight that is open, or the last fight when the log is finished. Session DPS uses only time spent in fights. Experience is what this log has gained, shown as a percent of a level or as levels."))
  notes.append(el("p", "", "Classes come from a /who row for this character, then from spells cast and the spellbook. An invocation such as Inversion is not a class."))
  notes.append(el("p", "", "A proc is inferred when the log shows a spell you did not cast. Weapon procs list every candidate item. A buff-granted spell that begins casting is the proc, not a new cast."))
  notes.append(el("p", "", s.leveling.rankNote))
  for (const gap of s.leveling.gaps) notes.append(el("p", "faint", gap))
  if (s.kunarkGap) notes.append(el("p", "faint", s.kunarkGap))
  notes.append(el("p", "faint", s.leveling.credit))
  notes.append(el("p", "faint", s.epics.credit))
  notes.append(el("p", "faint", `${s.patches.credit} ${s.patches.timeNote}`))
  about.append(notes)
  about.append(el("p", "faint", "If Lorekeeper hits a problem, a note is saved on this computer. Nothing is sent out."))
  const help = el("div", "row")
  help.append(button("Send feedback or report a bug", () => showSection("feedback"), "primary"))
  help.append(button("Open crash notes", () => send({ type: "open-crash-notes" }), "ghost"))
  about.append(help)
  wrap.append(log, play)
  page.append(wrap, mountShareSetup(s, send), about)
  return page
}

function overlayCard(s: Snapshot): HTMLElement {
  const card = el("section", "card stack")
  card.append(el("p", "kicker", "Overlays"))
  const lock = document.createElement("label")
  lock.className = "row"
  const box = document.createElement("input")
  box.type = "checkbox"
  box.id = "overlay-lock"
  box.checked = s.overlayLocked
  box.addEventListener("change", () => send({ type: "overlay-lock", locked: box.checked }))
  lock.append(box, document.createTextNode(" Lock overlays (click-through)"))
  card.append(lock)
  card.append(el("p", "faint", "While locked, the overlays stay on top and clicks pass through to the game. Unlock here or from the tray icon."))
  card.append(overlayOpacityField(s))
  card.append(button("Reset overlay positions", () => send({ type: "reset-overlays" }), "ghost"))
  card.append(el("p", "faint", "Drag an overlay by its top bar onto any monitor. Reset puts both windows back on the primary monitor."))
  return card
}

function overlayOpacityActive(): boolean {
  return overlayOpacityEngaged
}

function overlayOpacityField(s: Snapshot): HTMLElement {
  const wrap = el("label", "stack")
  wrap.append(el("span", "muted", "Overlay opacity"))
  const row = el("div", "vol")
  const input = document.createElement("input")
  input.type = "range"
  input.id = "overlay-opacity"
  input.min = "35"
  input.max = "100"
  input.step = "1"
  input.value = String(Math.round(s.overlayOpacity * 100))
  input.setAttribute("aria-label", "Overlay opacity")
  const pct = Math.round(s.overlayOpacity * 100)
  const num = el("span", "muted", `${pct}%`)
  const hold = () => {
    overlayOpacityEngaged = true
  }
  const release = () => {
    overlayOpacityEngaged = false
  }
  input.addEventListener("pointerdown", (event) => {
    hold()
    input.setPointerCapture(event.pointerId)
  })
  input.addEventListener("pointerup", release)
  input.addEventListener("pointercancel", release)
  input.addEventListener("blur", () => {
    release()
    queueMicrotask(() => render())
  })
  input.addEventListener("input", () => {
    num.textContent = `${input.value}%`
  })
  input.addEventListener("change", () => send({ type: "overlay-opacity", opacity: Number(input.value) / 100 }))
  row.append(input, num)
  wrap.append(row)
  return wrap
}

function updateCard(s: Snapshot): HTMLElement {
  const card = el("section", "card stack")
  card.append(el("p", "kicker", "Updates"))
  card.append(el("h2", "", `Lorekeeper ${s.appVersion}`))
  const row = el("div", "row")
  row.append(button(s.updateCheck ? "Auto-check is on" : "Auto-check is off", () => send({ type: "set-update-check", on: !s.updateCheck }), s.updateCheck ? "primary" : "ghost"))
  row.append(button(s.updateStatus === "checking" ? "Checking…" : "Check for updates", () => send({ type: "check-update" }), "ghost"))
  card.append(row)
  const tray = document.createElement("label")
  tray.className = "row"
  const trayBox = document.createElement("input")
  trayBox.id = "minimize-to-tray"
  trayBox.type = "checkbox"
  trayBox.checked = s.minimizeToTray
  trayBox.addEventListener("change", () => send({ type: "set-minimize-to-tray", on: trayBox.checked }))
  tray.append(trayBox, document.createTextNode(" Minimize to tray on close"))
  card.append(tray)
  card.append(el("p", "faint", s.minimizeToTray
    ? "Closing the window hides Lorekeeper. The tray icon can show it again or quit."
    : "Closing the window quits Lorekeeper and closes the overlays."))
  const statusLine = updateStatusLine(s)
  card.append(el("p", "faint", statusLine))
  if (s.updateDetail && s.updateDetail !== statusLine) card.append(el("p", "", s.updateDetail))
  return card
}

function historyCard(s: Snapshot): HTMLElement {
  const card = el("section", "card stack")
  card.append(el("p", "kicker", "History"))
  card.append(el("p", "", "History to load"))
  const select = document.createElement("select")
  select.id = "history-mode"
  for (const [value, label] of [
    ["all", "All"],
    ["7d", "Last 7 days"],
    ["30d", "Last 30 days"],
    ["40mb", "Last 40 MB"]
  ] as const) {
    const option = document.createElement("option")
    option.value = value
    option.textContent = label
    if (value === s.history) option.selected = true
    select.append(option)
  }
  select.addEventListener("change", () => send({ type: "set-history", mode: select.value as Snapshot["history"] }))
  card.append(select)
  card.append(el("p", "faint", "All reads the whole log. The latest part opens first, then older fights, experience, loot, and /who lines fill in behind it."))
  return card
}

function updateStatusLine(s: Snapshot): string {
  if (s.updateStatus === "checking") return "Checking for updates…"
  if (s.updateStatus === "available" && s.updateVersion) return `Lorekeeper ${s.updateVersion} is available.`
  if (s.updateStatus === "current") return "You're on the latest release."
  if (s.updateStatus === "none") return "No release has been published yet."
  if (s.updateStatus === "limited") return "GitHub is rate-limiting update checks. Try again in a few minutes."
  if (s.updateStatus === "offline") return "Could not check for updates."
  return "Lorekeeper checks GitHub for a newer release."
}

function emptyLog(s: Snapshot): HTMLElement {
  const card = el("section", "card stack")
  card.append(el("p", "kicker", "Choose a log"))
  card.append(el("p", "", "Lorekeeper tails eqlog_Name_server.txt. It can follow whichever file in the folder was written last."))
  card.append(el("p", "faint", `On Windows the usual folder is ${DEFAULT_LOG_DIR}`))
  card.append(el("p", "faint", `Looking in ${s.logDir}`))
  const buttons = el("div", "row")
  buttons.append(button("Choose log folder", () => send({ type: "pick-dir" }), "primary"))
  buttons.append(button("Open logs folder", () => send({ type: "open-logs" }), "ghost"))
  buttons.append(button("Choose a log file", () => send({ type: "pick-log" }), "ghost"))
  card.append(buttons)
  return card
}

function damageTable(detail: Snapshot["meter"]): HTMLElement {
  const card = el("section", "card")
  const title = el("div", "spread")
  title.append(el("p", "kicker", "Damage by source"))
  if (detail.actors.length) title.append(actorFilters())
  card.append(title)
  const actors = detail.actors.filter((actor) => actorFilter === "all" || actor.role !== "npc")
  if (!actors.length) {
    card.append(el("p", "muted", detail.actors.length ? "No players in this view yet." : "Nothing in this view yet."))
    return card
  }
  const table = document.createElement("table")
  const head = document.createElement("tr")
  for (const [label, numeric] of [["Name", false], ["Damage", true], ["Healing", true], ["Hits", true]] as const) {
    const cell = document.createElement("th")
    cell.textContent = label
    if (numeric) cell.className = "num"
    head.append(cell)
  }
  table.append(head)
  for (const actor of actors) {
    const tr = document.createElement("tr")
    tr.dataset.role = actor.role
    const name = document.createElement("td")
    const who = actor.you ? "You" : actor.name
    name.append(el("span", "", who))
    name.append(roleTag(actor.role))
    const petKey = actor.you ? "You" : actor.name
    const petsOpen = openPetRows.has(petKey)
    if (actor.pets.length) {
      const toggle = el("button", "texty", petsOpen ? "Hide pets" : "Show pets") as HTMLButtonElement
      toggle.type = "button"
      toggle.setAttribute("aria-expanded", petsOpen ? "true" : "false")
      toggle.setAttribute("aria-label", `${petsOpen ? "Hide" : "Show"} pets for ${who}`)
      toggle.addEventListener("click", () => {
        if (openPetRows.has(petKey)) openPetRows.delete(petKey)
        else openPetRows.add(petKey)
        render()
      })
      name.append(toggle)
    }
    tr.append(name)
    for (const value of [actor.damage, actor.healing, actor.hits]) {
      const cell = document.createElement("td")
      cell.className = "num"
      cell.textContent = formatNumber(value)
      tr.append(cell)
    }
    table.append(tr)
    if (actor.pets.length && petsOpen) {
      for (const pet of actor.pets) {
        const row = document.createElement("tr")
        row.className = "pet"
        const petName = document.createElement("td")
        petName.textContent = pet.name
        row.append(petName)
        for (const value of [pet.damage, pet.healing, pet.hits]) {
          const cell = document.createElement("td")
          cell.className = "num"
          cell.textContent = formatNumber(value)
          row.append(cell)
        }
        table.append(row)
      }
    }
  }
  card.append(table)
  return card
}

function actorFilters(): HTMLElement {
  const filters = el("div", "row filters")
  for (const [id, label] of [["all", "All"], ["players", "Players"]] as const) {
    const node = button(label, () => {
      actorFilter = id
      render()
    }, "ghost")
    node.setAttribute("aria-pressed", actorFilter === id ? "true" : "false")
    filters.append(node)
  }
  return filters
}

function roleTag(role: "player" | "pet" | "npc"): HTMLElement {
  const label = role === "player" ? "Player" : role === "pet" ? "Pet" : "NPC"
  return tag(label, role === "player" ? "good role" : "role")
}

function infoButton(text: string): HTMLButtonElement {
  const node = el("button", "info", "i") as HTMLButtonElement
  node.type = "button"
  node.title = text
  node.setAttribute("aria-label", "Details")
  return node
}

function tableCard(title: string, heads: string[], rows: string[][]): HTMLElement {
  const card = el("section", "card")
  card.append(el("p", "kicker", title))
  if (!rows.length) {
    card.append(el("p", "muted", "Nothing in this view yet."))
    return card
  }
  const table = document.createElement("table")
  const head = document.createElement("tr")
  heads.forEach((label, i) => {
    const cell = document.createElement("th")
    cell.textContent = label
    if (i > 0 && heads.length > 2) cell.className = "num"
    head.append(cell)
  })
  table.append(head)
  for (const row of rows.slice(0, 16)) {
    const tr = document.createElement("tr")
    row.forEach((value, i) => {
      const cell = document.createElement("td")
      cell.textContent = value
      if (i > 0) cell.className = "num"
      tr.append(cell)
    })
    table.append(tr)
  }
  card.append(table)
  return card
}

function spark(points: { t: number; dps: number }[]): SVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg")
  svg.setAttribute("viewBox", "0 0 360 72")
  svg.setAttribute("class", "spark")
  if (points.length < 2) return svg
  const max = Math.max(1, ...points.map((p) => p.dps))
  const d = points.map((p, i) => {
    const x = (i / (points.length - 1)) * 360
    const y = 68 - (p.dps / max) * 60
    return `${i === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`
  }).join(" ")
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path")
  path.setAttribute("d", d)
  svg.append(path)
  return svg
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

function fold(id: string, className = "fold"): HTMLDetailsElement {
  const node = el("details", className) as HTMLDetailsElement
  node.dataset.fold = id
  node.open = foldIsOpen(id, [...openFolds])
  node.addEventListener("toggle", () => {
    if (node.open) openFolds.add(id)
    else openFolds.delete(id)
  })
  return node
}

function el(tagName: string, className?: string, text?: string): HTMLElement {
  const node = document.createElement(tagName)
  if (className) node.className = className
  if (text) node.textContent = text
  return node
}

function labelName(name: string | null): string {
  if (!name) return ""
  return name.replace(/(^|\s)\S/g, (part) => part.toUpperCase())
}

function dps(n: number): string {
  if (!Number.isFinite(n)) return "0"
  if (n >= 100) return formatNumber(n)
  return n.toFixed(1)
}

function send(cmd: Command) {
  void api?.command(cmd)?.catch((reason) => {
    const message = reason instanceof Error ? reason.stack || reason.message : String(reason)
    reportRendererError(message)
  })
}

function chartCard(s: Snapshot): HTMLElement {
  const card = el("section", "card stack")
  card.id = "level-charts"
  card.append(el("p", "kicker", "Level and AA"))
  const stats = el("div", "stats")
  stats.append(statBox("AA earned", String(s.charts.earned)))
  stats.append(statBox("AA spent", String(s.charts.spent)))
  stats.append(statBox("AA unspent", s.charts.unspent == null ? "—" : String(s.charts.unspent)))
  card.append(stats)
  card.append(el("p", "kicker", "Level over time"))
  card.append(seriesChart(s.charts.levels.map((point) => ({ t: point.t, value: point.level, dashed: point.dashed })), "Level over time"))
  if (s.charts.levels.some((point) => point.dashed)) {
    card.append(el("p", "faint", "A dashed break is a class or loadout swap. The level change is not drawn as a loss."))
  }
  if (s.charts.levels.length < 2) card.append(el("p", "muted", "Level lines draw a chart once the log has two different levels."))
  card.append(el("p", "kicker", "AA over time"))
  card.append(seriesChart(s.charts.aa.map((point) => ({ t: point.t, value: point.earned })), "Cumulative AA earned"))
  if (s.charts.aa.length < 2) card.append(el("p", "muted", "Ability point lines draw a chart once two of them are in the log."))
  if (s.charts.listCount) card.append(el("p", "faint", `The wiki lists ${formatNumber(s.charts.listCount)} abilities. The log records points gained and spent, not which abilities you own.`))
  if (s.charts.notes.length) {
    const notes = fold("aa-notes")
    notes.append(el("summary", "", "AA notes from the wiki"))
    for (const line of s.charts.notes) notes.append(el("p", "faint", line))
    card.append(notes)
  }
  if (s.charts.credit) card.append(el("p", "faint", s.charts.credit))
  return card
}

function statBox(label: string, value: string): HTMLElement {
  const box = el("div", "stat")
  box.append(el("b", "", value))
  box.append(el("span", "", label))
  return box
}

function seriesChart(points: { t: number; value: number; dashed?: boolean }[], label: string): SVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg")
  svg.setAttribute("viewBox", "0 0 640 168")
  svg.setAttribute("class", "chart")
  svg.setAttribute("role", "img")
  svg.setAttribute("aria-label", label)
  if (!points.length) return svg
  const minT = points[0].t
  const maxT = points[points.length - 1].t
  const maxV = Math.max(1, ...points.map((point) => point.value))
  const xOf = (t: number) => (maxT === minT ? 32 : 32 + ((t - minT) / (maxT - minT)) * 580)
  const yOf = (value: number) => 136 - (value / maxV) * 112
  const axis = document.createElementNS("http://www.w3.org/2000/svg", "path")
  axis.setAttribute("d", "M32 136 H612")
  axis.setAttribute("class", "axis")
  svg.append(axis)
  const solid: string[] = []
  const dashed: string[] = []
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1]
    const point = points[i]
    const d = `M${xOf(prev.t).toFixed(1)} ${yOf(prev.value).toFixed(1)} L${xOf(point.t).toFixed(1)} ${yOf(point.value).toFixed(1)}`
    if (point.dashed) dashed.push(d)
    else solid.push(d)
  }
  for (const [cls, parts] of [["solid", solid], ["dashed", dashed]] as const) {
    if (!parts.length) continue
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path")
    path.setAttribute("d", parts.join(" "))
    path.setAttribute("class", cls)
    svg.append(path)
  }
  for (const point of points) {
    const dot = document.createElementNS("http://www.w3.org/2000/svg", "circle")
    dot.setAttribute("cx", xOf(point.t).toFixed(1))
    dot.setAttribute("cy", yOf(point.value).toFixed(1))
    dot.setAttribute("r", "3")
    dot.setAttribute("class", point.dashed ? "dot dash" : "dot")
    svg.append(dot)
  }
  const top = document.createElementNS("http://www.w3.org/2000/svg", "text")
  top.setAttribute("x", "8")
  top.setAttribute("y", "18")
  top.textContent = String(maxV)
  svg.append(top)
  const start = document.createElementNS("http://www.w3.org/2000/svg", "text")
  start.setAttribute("x", "32")
  start.setAttribute("y", "156")
  start.textContent = chartDate(minT)
  svg.append(start)
  if (maxT !== minT) {
    const end = document.createElementNS("http://www.w3.org/2000/svg", "text")
    end.setAttribute("x", "560")
    end.setAttribute("y", "156")
    end.textContent = chartDate(maxT)
    svg.append(end)
  }
  return svg
}

function chartDate(t: number): string {
  const date = new Date(t)
  if (Number.isNaN(date.getTime())) return ""
  const month = String(date.getUTCMonth() + 1).padStart(2, "0")
  const day = String(date.getUTCDate()).padStart(2, "0")
  return `${date.getUTCFullYear()}-${month}-${day}`
}

function skyPane(s: Snapshot): HTMLElement {
  const wrap = el("div", "stack")
  if (s.inventoryPrompt) wrap.append(note(s.inventoryPrompt, "warn"))
  else if (s.inventoryName) wrap.append(el("p", "muted", `${s.inventoryName} · ${formatNumber(s.inventoryCount)} items`))
  const controls = el("div", "row")
  controls.append(button("Your classes", () => {
    skyScope = "mine"
    render()
  }, skyScope === "mine" ? "primary" : "ghost"))
  controls.append(button("All classes", () => {
    skyScope = "all"
    render()
  }, skyScope === "all" ? "primary" : "ghost"))
  controls.append(button("Closest to done", () => {
    skyOrder = "closest"
    render()
  }, skyOrder === "closest" ? "primary" : "ghost"))
  controls.append(button("By class", () => {
    skyOrder = "class"
    render()
  }, skyOrder === "class" ? "primary" : "ghost"))
  wrap.append(controls)
  if (s.sky.note) wrap.append(el("p", "faint", s.sky.note))
  const mine = s.classes.filter((name) => name.length > 0)
  const tests = sortSky(filterSky(s.sky.tests, skyScope, mine), skyOrder)
  if (!tests.length) {
    wrap.append(el("p", "", skyScope === "mine" ? "None of your classes have a Plane of Sky test in the file, or classes are not set yet. Show all classes to see the full list." : "No Plane of Sky tests are loaded."))
    return wrap
  }
  wrap.append(el("p", "muted", `${tests.length} test${tests.length === 1 ? "" : "s"}`))
  let klass = ""
  for (const test of tests) {
    if (skyOrder === "class" && test.className !== klass) {
      klass = test.className
      wrap.append(el("h2", "", klass))
    }
    wrap.append(skyCard(test))
  }
  if (s.sky.credit) wrap.append(el("p", "faint", s.sky.credit))
  return wrap
}

function skyCard(test: Snapshot["sky"]["tests"][number]): HTMLElement {
  const card = el("article", "card sky-test")
  const head = el("div", "spread")
  head.append(el("h3", "", `${test.className} · ${test.quest}`))
  head.append(el("b", "", `${test.have}/${test.total} · ${test.pct}%`))
  card.append(head)
  const bar = el("div", "bar")
  const fill = document.createElement("i")
  fill.style.width = `${test.pct}%`
  bar.append(fill)
  card.append(bar)
  const where = [test.npc, test.trigger ? `say “${test.trigger}”` : ""].filter(Boolean).join(" · ")
  if (where) card.append(el("p", "faint", where))
  const chips = el("div", "chips")
  for (const item of [...test.items, ...test.rewards]) chips.append(skyChip(item))
  card.append(chips)
  return card
}

function skyChip(item: Snapshot["sky"]["tests"][number]["items"][number]): HTMLElement {
  const chip = el("span", item.role === "reward" ? "chip reward" : "chip")
  chip.tabIndex = 0
  const held = item.role === "turn-in" ? `${item.have}/${item.need} ` : ""
  chip.append(el("b", "", `${held}${item.name}`))
  const tip = el("span", "chip-tip")
  tip.append(el("b", "", item.name))
  if (item.role === "reward") tip.append(el("p", "faint", "Reward"))
  if (item.drops) tip.append(el("p", "", `Drops: ${item.drops}`))
  else tip.append(el("p", "faint", "The Plane of Sky table does not list a drop for this item."))
  if (item.pages.length) tip.append(el("p", "faint", item.pages.join(", ")))
  if (item.sourceCode) tip.append(el("p", "faint", `Table code: ${item.sourceCode}`))
  if (item.stats.length) {
    for (const line of item.stats) tip.append(el("p", "", line))
  } else tip.append(el("p", "faint", "The Plane of Sky table does not list stats for this item."))
  if (item.wikiUrl) {
    const link = el("button", "texty", "Wiki page") as HTMLButtonElement
    link.type = "button"
    link.addEventListener("click", (event) => {
      event.preventDefault()
      event.stopPropagation()
      send({ type: "open-external", url: item.wikiUrl || "" })
    })
    tip.append(link)
  }
  chip.append(tip)
  return chip
}

function raids(s: Snapshot): HTMLElement {
  const wrap = el("div", "stack")
  const head = el("section", "card raid-head")
  head.append(el("p", "kicker", "Raid targets"))
  head.append(el("h2", "", `${s.raids.defeated} / ${s.raids.total} defeated`))
  if (s.raids.miniTotal > 0) head.append(el("p", "", `${s.raids.miniDefeated} / ${s.raids.miniTotal} mini-bosses`))
  head.append(el("p", "faint", "The count above is main bosses. A slain log name that two targets share counts once. Mini-bosses are listed under their raid."))
  head.append(el("p", "faint", "Kunark zones come from the bundled zone list. Every other in-era target is grouped as Classic. Velious targets are not in this file."))
  if (s.raids.note) head.append(el("p", "faint", s.raids.note))
  if (s.raids.credit) head.append(el("p", "faint", s.raids.credit))
  wrap.append(head)
  wrap.append(raidWeekHeader(s, send, render, raidFilter, (next) => {
    raidFilter = next
  }))
  if (!s.raids.groups.length) {
    wrap.append(el("p", "", "No raid targets are loaded."))
    return wrap
  }
  for (const era of s.raids.groups) {
    const block = el("section", "stack")
    block.append(el("h2", "", era.era))
    let any = false
    for (const zone of era.zones) {
      const bosses = zone.targets.filter((target) => target.role !== "mini" && weekKeeps(s, target.id, raidFilter))
      const minis = zone.targets.filter((target) => target.role === "mini" && weekKeeps(s, target.id, raidFilter))
      if (!bosses.length && !minis.length) continue
      any = true
      const card = el("article", "card")
      const slain = slainNameCount(bosses)
      const marked = bosses.filter((target) => target.kills > 0).length
      const kicker = marked === slain ? `${zone.zone} · ${slain} / ${bosses.length}` : `${zone.zone} · ${slain} slain · ${bosses.length} targets`
      card.append(el("p", "kicker", kicker))
      for (const target of bosses) {
        card.append(raidRow(target))
        card.append(raidLockLine(s, target.id, send))
      }
      if (minis.length) {
        const miniSlain = slainNameCount(minis)
        card.append(el("p", "kicker", `Mini-bosses · ${miniSlain} / ${minis.length}`))
        for (const target of minis) {
          card.append(raidRow(target))
          card.append(raidLockLine(s, target.id, send))
        }
      }
      block.append(card)
    }
    if (any) wrap.append(block)
  }
  return wrap
}

function raidRow(target: Snapshot["raids"]["groups"][number]["zones"][number]["targets"][number]): HTMLElement {
  const row = el("div", "raid")
  if (target.kills > 0) row.dataset.defeated = "true"
  const head = el("div", "spread")
  const title = el("div", "")
  title.append(el("b", "", target.name))
  if (target.level) title.append(el("p", "faint", `Wiki level ${target.level}`))
  head.append(title)
  const tags = el("span", "raid-tags")
  if (target.tierBadge) tags.append(tag(target.tierBadge, "good"))
  if (target.triggered) tags.append(tag("Triggered", ""))
  tags.append(tag(target.logVerified ? "Log name verified" : "Log name inferred", target.logVerified ? "good" : ""))
  head.append(tags)
  row.append(head)
  const bits = [`${target.kills} kill${target.kills === 1 ? "" : "s"}`]
  if (target.first) bits.push(`first ${target.first}`)
  if (target.last && target.last !== target.first) bits.push(`last ${target.last}`)
  row.append(el("p", "faint", bits.join(" · ")))
  if (target.kills > 0 && target.ambiguous) row.append(el("p", "faint", "The zone did not match this target, so every target with this log name is counted."))
  else if (target.kills > 0 && target.shared) row.append(el("p", "faint", "This log name is shared, so the slain line is counted on each target that matches."))
  if (target.wikiUrl) {
    const link = el("button", "texty", "Wiki") as HTMLButtonElement
    link.type = "button"
    link.addEventListener("click", () => send({ type: "open-external", url: target.wikiUrl }))
    row.append(link)
  }
  return row
}

function characterSwitcher(s: Snapshot): HTMLElement {
  const wrap = el("div", "switcher")
  const current = s.logs.find((log) => log.path === s.logPath)
  const label = current ? `${current.character} · ${current.server}` : s.server ? `${s.character} · ${s.server}` : s.character || "Character"
  const toggle = button(label, () => {
    switcherOpen = !switcherOpen
    render()
  }, "ghost")
  toggle.id = "character-switch"
  toggle.setAttribute("aria-haspopup", "listbox")
  toggle.setAttribute("aria-expanded", switcherOpen ? "true" : "false")
  wrap.append(toggle)
  if (!switcherOpen) return wrap
  const back = el("button", "switcher-back") as HTMLButtonElement
  back.type = "button"
  back.setAttribute("aria-label", "Close the character list")
  back.addEventListener("click", () => {
    switcherOpen = false
    render()
  })
  const menu = el("div", "switcher-menu")
  menu.id = "character-menu"
  menu.setAttribute("role", "listbox")
  menu.setAttribute("aria-label", "Characters")
  if (!s.logs.length) menu.append(el("p", "faint", "No eqlog_Name_server.txt files in the log folder."))
  for (const log of s.logs) {
    const opt = document.createElement("button")
    opt.type = "button"
    opt.className = "switcher-option"
    opt.setAttribute("role", "option")
    opt.setAttribute("aria-selected", log.path === s.logPath ? "true" : "false")
    opt.textContent = `${log.character} · ${log.server}`
    opt.addEventListener("click", () => {
      switcherOpen = false
      if (log.path !== s.logPath) send({ type: "select-log", path: log.path })
      else render()
    })
    menu.append(opt)
  }
  wrap.append(back, menu)
  return wrap
}

function attachItemTip(node: HTMLElement, name: string) {
  node.dataset.item = name
  node.tabIndex = 0
  node.addEventListener("mouseenter", (event) => {
    if (!(event instanceof MouseEvent)) return
    openItemTip(name, event.clientX, event.clientY)
  })
  node.addEventListener("focus", () => {
    const rect = node.getBoundingClientRect()
    openItemTip(name, rect.left, rect.bottom + 6)
  })
  node.addEventListener("mouseleave", () => closeItemTip())
  node.addEventListener("blur", () => closeItemTip())
}

function openItemTip(name: string, x: number, y: number) {
  hoverName = name
  tipX = x
  tipY = y
  if (tipCache.has(normalizeItemName(name))) {
    paintTip()
    return
  }
  if (tipTimer) clearTimeout(tipTimer)
  tipTimer = setTimeout(() => {
    tipTimer = null
    if (hoverName !== name) return
    void requestItemTip(name)
  }, ITEM_HOVER_MS)
}

async function requestItemTip(name: string) {
  try {
    const note = await api?.lookupItem?.(name)
    if (!note || hoverName !== name) return
    rememberNote(note)
    paintTip()
  } catch (reason) {
    const message = reason instanceof Error ? reason.stack || reason.message : String(reason)
    reportRendererError(message)
  }
}

function closeItemTip() {
  if (tipTimer) {
    clearTimeout(tipTimer)
    tipTimer = null
  }
  if (rendering) return
  hoverName = null
  document.getElementById("item-tip")?.remove()
}

function rememberNote(note: ItemNote) {
  tipCache.set(normalizeItemName(note.query), note)
  tipCache.set(normalizeItemName(note.name), note)
}

function paintTip() {
  const existing = document.getElementById("item-tip")
  if (!hoverName) {
    existing?.remove()
    return
  }
  const note = tipCache.get(normalizeItemName(hoverName))
  if (!note) {
    existing?.remove()
    return
  }
  const tip = existing || el("div", "item-tip")
  tip.id = "item-tip"
  tip.setAttribute("role", "tooltip")
  tip.replaceChildren()
  tip.append(el("b", "", note.missing ? note.query : note.name))
  if (note.missing) tip.append(el("p", "", "This name is not in the item file."))
  else if (!note.quests.length && !note.recipes.length) tip.append(el("p", "", "The item file lists this name and no quest or recipe."))
  for (const quest of note.quests) {
    const line = el("p", "")
    line.append(el("b", "", quest.quest))
    const bits = [quest.role, quest.npc ? `NPC ${quest.npc}` : "", quest.zone, quest.velious ? "Velious" : "", quest.unimplemented ? "Unimplemented" : ""].filter(Boolean)
    if (bits.length) line.append(el("span", "faint", ` · ${bits.join(" · ")}`))
    tip.append(line)
  }
  if (note.moreQuests) tip.append(el("p", "faint", `${note.moreQuests} more quest mentions are on the wiki page.`))
  for (const recipe of note.recipes) {
    const trivial = recipe.trivial ? `, trivial ${recipe.trivial}` : ""
    tip.append(el("p", "", `${recipe.skill}: ${recipe.product} (${recipe.role}${trivial})`))
  }
  if (note.moreRecipes) tip.append(el("p", "faint", `${note.moreRecipes} more recipes.`))
  if (note.wikiUrl) {
    const link = el("button", "texty", "Wiki page") as HTMLButtonElement
    link.type = "button"
    link.addEventListener("click", () => send({ type: "open-external", url: note.wikiUrl || "" }))
    tip.append(link)
  }
  if (!existing) document.body.append(tip)
  const width = 320
  const left = Math.max(12, Math.min(tipX, window.innerWidth - width - 12))
  const top = Math.min(tipY, window.innerHeight - 40)
  tip.style.left = `${left}px`
  tip.style.top = `${top}px`
}

declare global {
  interface Window {
    lorekeeper?: {
      command: (message: Command) => Promise<CommandAck>
      onSnapshot: (cb: (snapshot: Snapshot) => void) => void
      onAlerts?: (cb: (pulse: Pick<Snapshot, "alertTick" | "alertQueue" | "speech">) => void) => void
      setMainDrawing?: (drawing: boolean) => void
      needDetail?: (need: DetailNeed) => void
      needProc?: (need: ProcNeed) => void
      createAlertFromLine?: (line: string) => Promise<CommandAck>
      lookupItem?: (name: string) => Promise<ItemNote | null>
      openFeedback?: (url: string) => Promise<boolean>
      system?: SystemInfo
    }
    __showTab?: (tab: string) => void
    __sidebar?: (mode: string) => void
    __setBreakdown?: (scope: string) => void
    __setProcScope?: (scope: string) => void
    __showEpicPane?: (pane: string) => void
    __openSwitcher?: (open?: boolean) => void
    __hoverItem?: (name: string) => Promise<boolean>
    __hideTip?: () => void
    __summary?: () => unknown
    __queueAlertImport?: (text: string) => Promise<CommandAck> | undefined
    __dismissAlertImport?: () => Promise<CommandAck> | undefined
    __queueSetupImport?: (text: string) => Promise<CommandAck> | undefined
  }
}
