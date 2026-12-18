import type { TimelineMark } from "./fold"

export interface TimelineLane {
  name: string
  pet: boolean
  marks: TimelineMark[]
}

/** One lane per skill or spell. Every pet hit, including a charmed NPC, shares the pet lane. */
export function groupLanes(marks: TimelineMark[]): TimelineLane[] {
  const map = new Map<string, TimelineLane>()
  for (const mark of marks) {
    const name = mark.pet ? "Pet" : mark.lane || "Hit"
    let lane = map.get(name)
    if (!lane) {
      lane = { name, pet: Boolean(mark.pet), marks: [] }
      map.set(name, lane)
    }
    if (mark.pet) lane.pet = true
    lane.marks.push(mark)
  }
  return [...map.values()].sort((a, b) => {
    if (a.pet !== b.pet) return a.pet ? 1 : -1
    const damage = (lane: TimelineLane) => lane.marks.reduce((sum, mark) => sum + mark.amount, 0)
    return damage(b) - damage(a) || a.name.localeCompare(b.name)
  })
}

/** Filled hits grow with damage. Misses and resists keep a fixed hollow size. */
export function hitRadius(amount: number, maxAmount: number): number {
  if (amount <= 0) return 4
  const scale = maxAmount > 0 ? amount / maxAmount : 1
  return 3.5 + Math.sqrt(Math.min(1, scale)) * 7
}

export function fitWindow(marks: { t: number }[]): { start: number; end: number } {
  if (!marks.length) return { start: 0, end: 1000 }
  let start = marks[0].t
  let end = marks[0].t
  for (const mark of marks) {
    if (mark.t < start) start = mark.t
    if (mark.t > end) end = mark.t
  }
  if (end <= start) end = start + 1000
  const pad = (end - start) * 0.04
  return { start: start - pad, end: end + pad }
}

/** Zoom around the cursor. Factor below 1 zooms in. The window stays at least 200ms wide. */
export function zoomWindow(start: number, end: number, cursor: number, factor: number): { start: number; end: number } {
  const span = Math.max(1, end - start)
  const next = Math.min(Math.max(200, span * factor), 1000 * 60 * 60 * 6)
  const ratio = (cursor - start) / span
  const nextStart = cursor - next * ratio
  return { start: nextStart, end: nextStart + next }
}

export function panWindow(start: number, end: number, deltaMs: number): { start: number; end: number } {
  return { start: start + deltaMs, end: end + deltaMs }
}

/** Axis labels use the computer's local clock. `t` is a unix millisecond stamp. */
export function formatTimelineClock(t: number): string {
  const d = new Date(t)
  if (Number.isNaN(d.getTime())) return ""
  const hh = String(d.getHours()).padStart(2, "0")
  const mm = String(d.getMinutes()).padStart(2, "0")
  const ss = String(d.getSeconds()).padStart(2, "0")
  return `${hh}:${mm}:${ss}`
}
