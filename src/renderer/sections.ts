import type { Snapshot } from "../shared/view"

/** A view inside a section, picked from the bar at the top of the page. */
export interface SubTab {
  id: string
  label: string
}

/**
 * One entry per section. Lane branches add or replace an entry here.
 * A placeholder has no view; the shell shows `placeholder` until that lane sets `view`.
 * The character switcher is not a section. Call setCharacterSwitcher from the lane that owns it.
 */
export interface Section {
  id: string
  label: string
  /** SVG path data in a 24px view box. Separate paths with a pipe. */
  icon: string
  /** Drawn in the bottom pin, after the scrolling section list. */
  pinned?: boolean
  /** Views that share this section. A section without them is one view, with the section's own id. */
  subs?: SubTab[]
  /** Copy shown until the owning lane sets `view` and removes this note. */
  placeholder?: string
  view?: (snap: Snapshot) => unknown
}

export const SIDEBAR_STORAGE_KEY = "lorekeeper-sidebar"

export const SECTIONS: Section[] = [
  { id: "combat", label: "Combat", icon: "M5 19 V11|M10 19 V6|M15 19 V13|M20 19 V8",
    subs: [
      { id: "meter", label: "Meter" },
      { id: "breakdown", label: "Breakdown" },
      { id: "procs", label: "Procs" },
      { id: "compare", label: "Compare" },
      { id: "bows", label: "Bows" },
      { id: "deaths", label: "Deaths" }
    ]
  },
  { id: "progress", label: "Progress", icon: "M4 16 l4 -5 4 3 6 -8|M4 20 h16",
    subs: [
      { id: "leveling", label: "Leveling" },
      { id: "xp", label: "XP & AA" },
      { id: "motes", label: "Motes" },
      { id: "tradeskills", label: "Tradeskills" }
    ]
  },
  { id: "farm", label: "Farm", icon: "M12 4 a8 8 0 1 0 .01 0|M12 8 v4 l3 2",
    subs: [
      { id: "rates", label: "Rates" },
      { id: "drops", label: "Drops" }
    ]
  },
  { id: "gear", label: "Gear", icon: "M6 8 h12 v12 H6 z|M9 8 V7 a3 3 0 0 1 6 0 v1",
    subs: [
      { id: "inventory", label: "Inventory" },
      { id: "worn", label: "Worn & looted" },
      { id: "upgrades", label: "Upgrades +11" },
      { id: "exaltations", label: "Exaltations" },
      { id: "crafting", label: "Crafting" }
    ]
  },
  { id: "quests", label: "Quests", icon: "M7 3 h8 l3 3 v15 H7 z|M10 9 h5|M10 13 h5",
    subs: [
      { id: "quests", label: "Quests" },
      { id: "epics", label: "Epics" },
      { id: "races", label: "Races" }
    ]
  },
  { id: "raids", label: "Raids", icon: "M6 4 v16|M6 4 h11 l-2 3 2 3 H6" },
  { id: "spawns", label: "Spawns", icon: "M7 3 h10|M7 21 h10|M8 3 c0 6 8 6 8 9 s-8 3 -8 9|M16 3 c0 6 -8 6 -8 9 s8 3 8 9" },
  { id: "alerts", label: "Alerts", icon: "M6 16 h12 l-1.4 -2.2 V10 a4.6 4.6 0 0 0 -9.2 0 v3.8 z|M10 16.5 a2 2 0 0 0 4 0" },
  { id: "patches", label: "Patch Notes", icon: "M7 3 h7 l5 5 v13 H7 z|M14 3 v5 h5" },
  { id: "tells", label: "Tells", icon: "M5 6 h14 v9 H10 l-3 3 v-3 H5 z|M8 10 h8|M8 13 h5" },
  { id: "feedback", label: "Feedback", icon: "M4 5 h16 v11 H11 l-4 4 v-4 H4 z|M8 9 h8|M8 12 h5", pinned: true },
  { id: "settings", label: "Settings", icon: "M12 8 a4 4 0 1 0 0.01 0|M12 3 v2.5|M12 18.5 V21|M3 12 h2.5|M18.5 12 H21|M5.8 5.8 l1.8 1.8|M16.4 16.4 l1.8 1.8|M18.2 5.8 l-1.8 1.8|M7.6 16.4 l-1.8 1.8", pinned: true }
]

/** Old section ids whose view now has another id. The other old ids are still view ids. */
const OLD_IDS = new Map([
  ["loot", "drops"],
  ["farm", "rates"],
  ["progress", "xp"]
])

/** The views a section holds: its sub-tabs, or itself. View ids are unique across sections. */
export function viewsOf(section: Section): string[] {
  return section.subs ? section.subs.map((sub) => sub.id) : [section.id]
}

/** The section that holds a view. */
export function sectionOf(view: string): Section {
  return SECTIONS.find((section) => viewsOf(section).includes(view)) ?? SECTIONS[0]
}

/**
 * The view an id opens. Old section ids win, so a saved jump lands where it always did;
 * then view ids; then a section id, which opens its first sub-tab.
 */
export function resolveView(id: string): string | null {
  const view = OLD_IDS.get(id) ?? id
  if (SECTIONS.some((section) => viewsOf(section).includes(view))) return view
  const section = SECTIONS.find((item) => item.id === id)
  return section ? viewsOf(section)[0] : null
}

let characterSwitcher: ((snap: Snapshot) => unknown) | null = null

/** Lane C fills this. The shell calls it on every render into #character-switcher. */
export function setCharacterSwitcher(view: (snap: Snapshot) => unknown) {
  characterSwitcher = view
}

export function characterSwitcherView(): ((snap: Snapshot) => unknown) | null {
  return characterSwitcher
}

/** Scrolling sections first, then the pinned ones, top to bottom. */
export function navOrder(sections: Section[] = SECTIONS): Section[] {
  return [...sections.filter((section) => !section.pinned), ...sections.filter((section) => section.pinned)]
}

/** Ctrl+1 through Ctrl+9 select the first nine sections that are not pinned. */
export function shortcutSectionId(key: string, sections: Section[] = SECTIONS): string | null {
  if (!/^[1-9]$/.test(key)) return null
  const index = Number(key) - 1
  const main = sections.filter((section) => !section.pinned)
  return main[index]?.id ?? null
}

export type FocusZone = "page" | "typing" | "button" | "scrollable" | "editable" | "control"

/** Arrow keys change sections on the page, including the sidebar section buttons. */
export function arrowMovesSection(key: string, zone: FocusZone): boolean {
  if (key !== "ArrowUp" && key !== "ArrowDown") return false
  return zone === "page"
}

/**
 * Live snapshots pause while a text, search, or number field is being edited.
 * A focused select does not pause them; only an open menu does.
 */
export function holdsTyping(tag: string, type?: string): boolean {
  if (tag === "TEXTAREA") return true
  if (tag !== "INPUT") return false
  const kind = (type || "text").toLowerCase()
  return kind === "text" || kind === "search" || kind === "number"
}

/** Select, range, and checkbox keep their own arrow keys. They are not the page. */
export function isArrowControl(tag: string, type?: string): boolean {
  if (tag === "SELECT") return true
  if (tag !== "INPUT") return false
  const kind = (type || "").toLowerCase()
  return kind === "range" || kind === "checkbox"
}

export interface SelectUi {
  open: boolean
  pending: boolean
}

export type SelectEvent =
  | { type: "pointerdown"; tag: string }
  | { type: "keydown"; tag: string; key: string; altKey?: boolean }
  | { type: "pointermove" }
  | { type: "change"; tag: string }
  | { type: "blur"; tag: string }
  | { type: "focusout"; tag: string }
  | { type: "timeout" }
  | { type: "snapshot" }

/** A silent Escape still releases the hold after the pointer has been still this long. */
export const SELECT_OPEN_MS = 2500

/** Space, F4, and Alt+Arrow open a native select menu. */
export function opensSelectMenu(key: string, altKey = false): boolean {
  if (key === " " || key === "Spacebar" || key === "F4") return true
  return altKey && (key === "ArrowDown" || key === "ArrowUp")
}

/**
 * An open menu holds live redraws. Choosing a value, leaving the control,
 * any later key, or any pointer press closes it and flushes a skipped snapshot.
 * Moving the pointer does not close it; it only restarts the safety timer.
 */
export function stepSelectUi(state: SelectUi, event: SelectEvent): { state: SelectUi; flush: boolean; armTimer: boolean } {
  const keep = { state, flush: false, armTimer: false }
  if (event.type === "snapshot") {
    if (!state.open) return keep
    return { state: { open: true, pending: true }, flush: false, armTimer: false }
  }
  if (event.type === "pointerdown") {
    if (state.open) return closeSelect(state)
    if (event.tag === "SELECT") return openSelect(state)
    return keep
  }
  if (event.type === "keydown" && event.tag === "SELECT" && opensSelectMenu(event.key, event.altKey)) {
    return openSelect(state)
  }
  if (event.type === "keydown" && state.open) return closeSelect(state)
  if (event.type === "pointermove" && state.open) {
    return { state, flush: false, armTimer: true }
  }
  if (event.type === "timeout" && state.open) return closeSelect(state)
  const closes =
    (event.type === "change" || event.type === "blur" || event.type === "focusout") && event.tag === "SELECT"
  if (closes && state.open) return closeSelect(state)
  return keep
}

function openSelect(state: SelectUi): { state: SelectUi; flush: boolean; armTimer: boolean } {
  return { state: { open: true, pending: state.pending }, flush: false, armTimer: true }
}

function closeSelect(state: SelectUi): { state: SelectUi; flush: boolean; armTimer: boolean } {
  return { state: { open: false, pending: false }, flush: state.pending, armTimer: false }
}

export interface PointerCatch {
  pointerDown: boolean
  afterPointer: boolean
}

/** A redraw during a press must wait until after click. A keyboard blur does not. */
export type CatchRedraw = "now" | "after-click" | "none"

export function notePointerDown(state: PointerCatch): PointerCatch {
  return { ...state, pointerDown: true }
}

export function noteFocusOut(state: PointerCatch, catches: boolean): { state: PointerCatch; redraw: CatchRedraw } {
  if (!catches) return { state, redraw: "none" }
  if (state.pointerDown) return { state: { ...state, afterPointer: true }, redraw: "none" }
  return { state, redraw: "now" }
}

/** Tab moves focus after focusout returns, so a keyboard catch-up is a macrotask. */
export function focusCatchSchedule(redraw: CatchRedraw): "timeout" | "none" {
  return redraw === "now" ? "timeout" : "none"
}

/** A live snapshot during a press must not replace the click target. */
export function noteLiveRedraw(state: PointerCatch): { state: PointerCatch; paint: boolean } {
  if (!state.pointerDown) return { state, paint: true }
  return { state: { ...state, afterPointer: true }, paint: false }
}

/** The select hold flushed by the pointer press itself must not replace the click target. */
export function noteSelectFlush(state: PointerCatch, flush: boolean): { state: PointerCatch; redraw: CatchRedraw } {
  if (!flush) return { state, redraw: "none" }
  if (state.pointerDown) return { state: { ...state, afterPointer: true }, redraw: "none" }
  return { state, redraw: "now" }
}

export function notePointerUp(state: PointerCatch): { state: PointerCatch; redraw: CatchRedraw } {
  const redraw = state.afterPointer ? "after-click" : "none"
  return { state: { pointerDown: false, afterPointer: false }, redraw }
}

export function zoneForField(input: {
  tag: string
  type?: string
  editable?: boolean
  nav?: boolean
  button?: boolean
  scrollable?: boolean
}): FocusZone {
  if (input.editable) return "editable"
  if (input.nav) return "page"
  if (holdsTyping(input.tag, input.type)) return "typing"
  if (isArrowControl(input.tag, input.type)) return "control"
  if (input.button) return "button"
  if (input.scrollable) return "scrollable"
  return "page"
}

/** A pointer-up redraws only after a slider or timeline drag, not after every click. */
export function pointerReleaseRenders(dragged: boolean): boolean {
  return dragged
}

/** Leaving a text field or a menu catches the snapshots that waited. */
export function blurCatchesUp(tag: string, type?: string): boolean {
  if (tag === "SELECT") return true
  return holdsTyping(tag, type)
}

export function focusZoneOf(target: EventTarget | null): FocusZone {
  if (!(target instanceof HTMLElement)) return "page"
  const tag = target.tagName
  const type = target instanceof HTMLInputElement ? target.type : undefined
  return zoneForField({
    tag,
    type,
    editable: target.isContentEditable,
    nav: Boolean(target.closest(".nav-btn")),
    button: target instanceof HTMLButtonElement || Boolean(target.closest("button, a")),
    scrollable: Boolean(target.closest(".vlog, .switcher-menu, [role='listbox'], [role='list']"))
  })
}

export function moveSectionId(currentId: string, direction: -1 | 1, sections: Section[] = SECTIONS): string {
  const order = navOrder(sections)
  if (!order.length) return currentId
  const index = order.findIndex((section) => section.id === currentId)
  const start = index < 0 ? 0 : index
  return order[(start + direction + order.length) % order.length].id
}
