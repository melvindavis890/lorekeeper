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
