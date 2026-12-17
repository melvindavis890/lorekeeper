import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { describeZone } from "../src/shared/zones"
import {
  configureRaidNames,
  eraForZone,
  hitsFromTimeline,
  knownRaidName,
  raidBoard,
  raidTargetsFromJson,
  tierBadge,
  zonesMatch,
  type ZoneMark
} from "../src/shared/raids"

const file = raidTargetsFromJson(JSON.parse(readFileSync("data/raid_targets.json", "utf8")))

describe("raid targets", () => {
  it("loads the 45 in-era targets and groups Kunark from the zone list", () => {
    expect(file.targets).toHaveLength(45)
    expect(file.targets.filter((target) => target.era === "Rulers of Kunark").map((target) => target.zone)).toContain("Veeshan's Peak")
    expect(eraForZone("Plane of Fear")).toBe("Classic")
    expect(eraForZone("Old Sebilis")).toBe("Rulers of Kunark")
    expect(file.note).toMatch(/not confirmed/i)
    const board = raidBoard(file.targets, [], file.credit, file.note)
    expect(board.total).toBe(45)
    expect(board.defeated).toBe(0)
    expect(board.groups.map((group) => group.era)).toEqual(["Classic", "Rulers of Kunark"])
  })

  it("counts a slain line on the zone suffix and shares a log name", () => {
    configureRaidNames(file.targets.map((target) => target.logName))
    expect(knownRaidName("Trakanon")).toBe(true)
    expect(knownRaidName("a moss snake")).toBe(false)
    const zone = describeZone("The Ruins of Sebilis 4 (Refined)")
    const marks: ZoneMark[] = [{ t: 1_000, base: zone.base, tier: zone.tier, difficulty: zone.difficulty, scope: zone.scope }]
    const hits = hitsFromTimeline(marks, [{ t: 2_000, victim: "Trakanon" }])
    expect(zonesMatch("Old Sebilis", zone.base)).toBe(true)
    const board = raidBoard(file.targets, hits, file.credit, file.note)
    const rows = board.groups.flatMap((group) => group.zones.flatMap((zoneGroup) => zoneGroup.targets)).filter((row) => row.name === "Trakanon")
    expect(rows).toHaveLength(2)
    expect(rows.every((row) => row.kills === 1 && row.tierBadge === "D4 Refined" && !row.ambiguous && row.shared)).toBe(true)
    expect(board.defeated).toBe(2)
    expect(tierBadge(4, "Refined")).toBe("D4 Refined")
    expect(tierBadge(0, null)).toBe("D0")
  })

  it("marks every same-name target when the zone matches none of them", () => {
    const common = describeZone("East Commonlands")
    const hits = hitsFromTimeline(
      [{ t: 1_000, base: common.base, tier: common.tier, difficulty: common.difficulty, scope: common.scope }],
      [{ t: 2_000, victim: "Faydedar" }]
    )
    const board = raidBoard(file.targets, hits, file.credit, file.note)
    const rows = board.groups.flatMap((group) => group.zones.flatMap((zoneGroup) => zoneGroup.targets)).filter((row) => row.name === "Faydedar")
    expect(rows.every((row) => row.kills === 1 && row.ambiguous)).toBe(true)
  })
})
