import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { thinOverlaySnapshot } from "../src/main/overlaySnapshot"
import { emptyProgression } from "../src/shared/progression"
import type { LootRow } from "../src/shared/fold"
import type { Snapshot } from "../src/shared/view"

describe("overlay snapshot", () => {
  it("drops epic guides and loot, and keeps the main snapshot intact", () => {
    const loot: LootRow[] = [{
      item: "a Bone Chips",
      count: 2,
      disposition: "kept",
      from: "a rat",
      t: 1_700_000_000_000,
      zone: "Cabilis",
      sessionId: 1,
      sessionStart: 1_700_000_000_000
    }]
    const lines = Array.from({ length: 300 }, (_, index) => ({ raw: `line ${index}` }))
    const full = {
      character: "Rahh",
      loot,
      gear: { total: 4 },
      meter: { marks: [{ t: 1 }], lines },
      zoneDetail: { marks: [{ t: 2 }], lines: lines.slice(0, 3) },
      epics: {
        credit: "wiki",
        note: "Wizard: Checklist section missing",
        classes: [{ className: "Wizard", steps: [{ n: 1, title: "Staff" }] }]
      },
      progression: { revision: 4, motes: [{ name: "Mote of Potential", owned: 3 }] }
    } as unknown as Snapshot
    const thin = thinOverlaySnapshot(full)
    expect(thin.loot).toEqual([])
    expect(thin.epics).toEqual({ credit: "", note: null, classes: [] })
    expect(thin.gear).toBeNull()
    expect(thin.meter.marks).toEqual([])
    expect(thin.meter.lines).toHaveLength(240)
    expect(thin.meter.lines[0]).toEqual({ raw: "line 60" })
    expect(thin.zoneDetail.marks).toEqual([])
    expect(thin.zoneDetail.lines).toHaveLength(3)
    expect(full.loot).toHaveLength(1)
    expect(full.epics.classes).toHaveLength(1)
    expect(full.meter.lines).toHaveLength(300)
    expect(full.meter.marks).toEqual([{ t: 1 }])
    expect(thin.character).toBe("Rahh")
    expect(thin.progression).toEqual(emptyProgression())
    expect(full.progression.revision).toBe(4)
    expect(full.progression.motes).toHaveLength(1)
  })

  it("is unused by the overlay window", () => {
    const source = readFileSync("src/renderer/overlay.ts", "utf8")
    expect(source.includes("epics")).toBe(false)
    expect(source.includes("loot")).toBe(false)
    expect(source.includes("progression")).toBe(false)
  })
})
