import { describe, expect, it } from "vitest"
import type { ProcRow } from "../src/shared/fold"
import { groupProcsByOwner, procAverage, timesText } from "../src/shared/procGroups"

function row(over: Partial<ProcRow>): ProcRow {
  return {
    name: "Puma Maw", owner: "Rahh", ownerKind: "you", sourceType: "buff", trigger: null, note: "",
    count: 1, hits: 1, fires: 0, resists: 0, bossFires: 0, bossResists: 0, bossDamage: 0, crits: 0, max: 0, recent: [], ranks: [], inferred: false,
    damage: 0, healing: 0, ppm: 0, damageShare: 0, healShare: 0, editable: false, ...over
  }
}

describe("procs grouped by owner", () => {
  it("puts you first, then pets with the most proc output", () => {
    const groups = groupProcsByOwner([
      row({ owner: "Xabeker", ownerKind: "pet", damage: 50 }),
      row({ owner: "Bonebiter", ownerKind: "pet", damage: 900 }),
      row({ damage: 10 })
    ])
    expect(groups.map((g) => g.owner)).toEqual(["Rahh", "Bonebiter", "Xabeker"])
  })

  it("adds up each owner's procs and sorts their rows by output", () => {
    const [you] = groupProcsByOwner([
      row({ name: "Tail Rake", count: 4, damage: 100, resists: 1 }),
      row({ name: "Puma Maw", count: 2, damage: 400 }),
      row({ name: "focus", count: 9, damage: 0 })
    ])
    expect(you.rows.map((r) => r.name)).toEqual(["Puma Maw", "Tail Rake", "focus"])
    expect(you).toMatchObject({ count: 15, damage: 500, resists: 1 })
  })

  it("keeps two pets with the same name in one group, whatever the case", () => {
    const groups = groupProcsByOwner([row({ owner: "Xabeker", ownerKind: "pet" }), row({ name: "Snare", owner: "xabeker", ownerKind: "pet" })])
    expect(groups).toHaveLength(1)
    expect(groups[0].rows).toHaveLength(2)
  })

  it("averages only the hits that landed", () => {
    expect(procAverage({ damage: 300, healing: 0, hits: 2 })).toBe(150)
    expect(procAverage({ damage: 0, healing: 0, hits: 0 })).toBe(0)
    expect(timesText(1)).toBe("1 time")
    expect(timesText(1200)).toBe("1,200 times")
  })
})
