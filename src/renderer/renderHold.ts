import type { FocusZone } from "./sections"

export const ITEM_HOVER_MS = 80

export interface CaretMark {
  start: number
  end: number
}

/** Snapshot redraws wait while the user is in a field or dragging a control. */
export function focusBlocksSnapshot(zone: FocusZone): boolean {
  return zone === "typing" || zone === "editable"
}

export function caretWithin(mark: CaretMark | null, length: number): CaretMark | null {
  if (!mark) return null
  const start = clamp(mark.start, length)
  const end = clamp(mark.end, length)
  return { start, end }
}

/** Open `<details>` folds survive a rebuild when their ids are remembered. */
export function foldIsOpen(id: string, open: readonly string[]): boolean {
  return open.includes(id)
}

/** Virtual log scroll is restored, clamped to the new list. */
export function nextVlogScroll(previous: number, max: number): number {
  if (!Number.isFinite(previous) || previous <= 0) return 0
  const cap = Number.isFinite(max) && max > 0 ? max : 0
  return Math.min(previous, cap)
}

function clamp(value: number, length: number): number {
  if (!Number.isFinite(value) || value < 0) return 0
  if (value > length) return length
  return value
}

/** The bar of sub-tabs. Its sideways scroll belongs to the section, not to the sub-tab. */
export const SUB_BAR = ".tabs"

/**
 * Scroll boxes besides `#main` that a redraw rebuilds. Their offsets are kept by position.
 * The sidebar section list is not here because a redraw never rebuilds it.
 */
export const KEPT_SCROLLERS = [".table-scroll", ".feedback-text", ".switcher-menu", ".tell-threads", ".tell-log", SUB_BAR] as const

/**
 * Give focus back after a redraw. A plain focus() scrolls the control into view, which
 * throws away the scroll offsets that were just restored.
 */
export function refocus(field: { focus(options?: { preventScroll?: boolean }): void }): void {
  field.focus({ preventScroll: true })
}

interface Span {
  top: number
  bottom: number
}

/** The smallest scroll that shows an item. An item already in view does not move the box. */
export function revealTop(scrollTop: number, box: Span, item: Span): number {
  if (item.top < box.top) return scrollTop - (box.top - item.top)
  if (item.bottom > box.bottom) return scrollTop + (item.bottom - box.bottom)
  return scrollTop
}

export interface ScrollMark {
  selector: string
  index: number
  top: number
  left: number
}

interface ScrollBox {
  scrollTop: number
  scrollLeft: number
}

interface ScrollRoot {
  querySelectorAll(selector: string): ArrayLike<ScrollBox>
}

/** Remember where each kept scroll box was before the DOM is replaced. */
export function rememberScroll(root: ScrollRoot, selectors: readonly string[] = KEPT_SCROLLERS): ScrollMark[] {
  const marks: ScrollMark[] = []
  for (const selector of selectors) {
    const boxes = root.querySelectorAll(selector)
    for (let index = 0; index < boxes.length; index++) {
      const { scrollTop: top, scrollLeft: left } = boxes[index]
      if (top > 0 || left > 0) marks.push({ selector, index, top, left })
    }
  }
  return marks
}

/** Put kept scroll boxes back where they were. A box that is gone is skipped. */
export function restoreScroll(root: ScrollRoot, marks: readonly ScrollMark[]): void {
  for (const mark of marks) {
    const box = root.querySelectorAll(mark.selector)[mark.index]
    if (!box) continue
    box.scrollTop = mark.top
    box.scrollLeft = mark.left
  }
}

/** Offsets only carry over while the same view stays on screen. The bar's also survives a sub-tab change. */
export function scrollKeptFor(marks: readonly ScrollMark[], sameView: boolean, sameBar = sameView): ScrollMark[] {
  return marks.filter((mark) => (mark.selector === SUB_BAR ? sameBar : sameView))
}

/** The main pane keeps its offset on a live redraw. A different view opens at the top. */
export function mainScrollAfter(previous: number, sameView: boolean): number {
  return sameView ? previous : 0
}

export interface SelectionMark {
  /** No text is highlighted, only a caret or nothing. */
  collapsed: boolean
  /** The highlight starts or ends inside the app's own page. */
  inApp: boolean
}

/** A live redraw would replace highlighted text and drop the selection, so it waits. */
export function selectionBlocksSnapshot(mark: SelectionMark | null): boolean {
  return Boolean(mark && !mark.collapsed && mark.inApp)
}
