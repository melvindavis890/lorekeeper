import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { thinOverlaySnapshot } from "../src/main/overlaySnapshot"
import type { Snapshot } from "../src/shared/view"

describe("overlay snapshot", () => {
  it("keeps only the fields the overlay draws", () => {
    const lines = Array.from({ length: 300 }, (_, index) => ({ raw: `line ${index}` }))
    const full = {
      theme: "dark",
      overlayLocked: false,
      fileLive: true,
      berserk: null,
      character: "Rahh",
      loot: [{ item: "a Bone Chips", count: 2 }],
      gear: { total: 4 },
      meter: { marks: [{ t: 1 }], lines, actors: [{ name: "Rahh" }], dps: 12 },
      zoneDetail: { marks: [{ t: 2 }], lines: lines.slice(0, 3), actors: [] },
      epics: {
        credit: "wiki",
        note: "Wizard: Checklist section missing",
        classes: [{ className: "Wizard", steps: [{ n: 1, title: "Staff" }] }]
      },
      progression: { revision: 4, motes: [{ name: "Mote of Potential", owned: 3 }] },
      sky: { tests: [{ name: "Sky" }] },
      leveling: { current: [{ name: "Heal" }] },
      buffs: [],
      debuffs: [],
      spawns: { timers: [], recent: [{ mob: "a rat" }], learned: [{ mob: "a rat" }], crawl: { on: false } }
    } as unknown as Snapshot
    const thin = thinOverlaySnapshot(full)
    expect(thin).not.toHaveProperty("loot")
    expect(thin).not.toHaveProperty("epics")
    expect(thin).not.toHaveProperty("sky")
    expect(thin).not.toHaveProperty("leveling")
    expect(thin.meter.marks).toEqual([])
    expect(thin.meter.actors).toEqual([])
    expect(thin.meter.lines).toHaveLength(240)
    expect(thin.meter.lines[0]).toEqual({ raw: "line 60" })
    expect(thin.zoneDetail.marks).toEqual([])
    expect(thin.zoneDetail.lines).toHaveLength(3)
    expect(thin.spawns.recent).toEqual([])
    expect(thin.spawns.learned).toEqual([])
    expect(thin.spawns.crawl.records).toEqual([])
    expect(full.meter.lines).toHaveLength(300)
    expect(full.meter.marks).toEqual([{ t: 1 }])
    expect(thin.theme).toBe("dark")
  })

  it("is unused by the overlay window", () => {
    const source = readFileSync("src/renderer/overlay.ts", "utf8")
    expect(source.includes("epics")).toBe(false)
    expect(source.includes("loot")).toBe(false)
    expect(source.includes("progression")).toBe(false)
    expect(source.includes("sky")).toBe(false)
    expect(source.includes("leveling")).toBe(false)
  })
})
