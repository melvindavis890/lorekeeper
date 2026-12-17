import { describe, expect, it } from "vitest"
import type { TimelineMark } from "../src/shared/fold"
import { fitWindow, groupLanes, hitRadius, panWindow, zoomWindow } from "../src/shared/timeline"

function mark(partial: Partial<TimelineMark> & Pick<TimelineMark, "t" | "lane" | "kind">): TimelineMark {
  return { pet: false, amount: 0, raw: partial.lane, ...partial }
}

describe("fight timeline", () => {
  it("sizes hits and keeps misses hollow-sized", () => {
    expect(hitRadius(100, 100)).toBeCloseTo(10.5)
    expect(hitRadius(0, 100)).toBe(4)
    expect(hitRadius(25, 100)).toBeGreaterThan(4)
    expect(hitRadius(25, 100)).toBeLessThan(hitRadius(100, 100))
  })

  it("zooms around the cursor and pans without changing the span", () => {
    expect(zoomWindow(0, 1000, 500, 0.5)).toEqual({ start: 250, end: 750 })
    expect(panWindow(10, 40, 5)).toEqual({ start: 15, end: 45 })
    const fitted = fitWindow([mark({ t: 1000, lane: "Slash", kind: "hit", amount: 10 }), mark({ t: 5000, lane: "Slash", kind: "hit", amount: 20 })])
    expect(fitted.start).toBeLessThan(1000)
    expect(fitted.end).toBeGreaterThan(5000)
  })

  it("puts every pet hit on one lane", () => {
    const lanes = groupLanes([
      mark({ t: 1, lane: "Slash", kind: "hit", amount: 10 }),
      mark({ t: 2, lane: "Bite", kind: "hit", amount: 4, pet: true }),
      mark({ t: 3, lane: "Claw", kind: "miss", pet: true }),
      mark({ t: 4, lane: "Burst of Flame", kind: "resist" })
    ])
    expect(lanes.map((lane) => lane.name)).toEqual(["Slash", "Burst of Flame", "Pet"])
    expect(lanes.at(-1)?.marks).toHaveLength(2)
    expect(lanes.at(-1)?.pet).toBe(true)
  })
})
