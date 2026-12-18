import { describe, expect, it } from "vitest"
import { thinOverlaySnapshot } from "../src/main/overlaySnapshot"
import type { LootRow } from "../src/shared/fold"
import type { Snapshot } from "../src/shared/view"

describe("thin overlay snapshot", () => {
  it("strips loot so the overlay payload does not carry the loot history", () => {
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
    const lines = Array.from({ length: 241 }, (_, i) => ({ t: i, raw: `line ${i}`, who: "you" as const }))
    const full = {
      character: "Rahh",
      loot,
      gear: { worn: [] },
      meter: { lines, marks: [{ t: 1 }] },
      zoneDetail: { lines: [{ t: 2, raw: "zone", who: "you" }], marks: [{ t: 3 }] }
    } as unknown as Snapshot
    const thin = thinOverlaySnapshot(full)
    expect(thin.loot).toEqual([])
    expect(full.loot).toHaveLength(1)
    expect(thin.gear).toBeNull()
    expect(thin.meter.marks).toEqual([])
    expect(thin.meter.lines).toHaveLength(240)
    expect(thin.meter.lines[0].raw).toBe("line 1")
    expect(thin.zoneDetail.marks).toEqual([])
    expect(thin.zoneDetail.lines).toHaveLength(1)
    expect(thin.character).toBe("Rahh")
  })
})
