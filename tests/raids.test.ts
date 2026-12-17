import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { Session } from "../src/shared/fold"
import { parseLine } from "../src/shared/parse"
import { describeZone, preferZone } from "../src/shared/zones"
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
  it("loads the 45 main bosses and 13 mini-bosses", () => {
    expect(file.targets).toHaveLength(58)
    expect(file.targets.filter((target) => target.role === "boss")).toHaveLength(45)
    expect(file.targets.filter((target) => target.role === "mini")).toHaveLength(13)
    expect(file.targets.filter((target) => target.era === "Rulers of Kunark").map((target) => target.zone)).toContain("Veeshan's Peak")
    expect(eraForZone("Plane of Fear")).toBe("Classic")
    expect(eraForZone("Old Sebilis")).toBe("Rulers of Kunark")
    expect(file.note).toMatch(/not confirmed/i)
    const board = raidBoard(file.targets, [], file.credit, file.note)
    expect(board.total).toBe(45)
    expect(board.defeated).toBe(0)
    expect(board.miniTotal).toBe(13)
    expect(board.miniDefeated).toBe(0)
    expect(board.groups.map((group) => group.era)).toEqual(["Classic", "Rulers of Kunark"])
    const nagafen = board.groups.flatMap((group) => group.zones).find((zone) => zone.zone === "Nagafen's Lair")
    expect(nagafen?.targets.filter((target) => target.role === "mini").map((target) => target.name).sort()).toEqual([
      "King Tranix",
      "Magus Rokyl",
      "Warlord Skarlon"
    ])
    const hate = board.groups.flatMap((group) => group.zones).find((zone) => zone.zone === "Plane of Hate")
    expect(hate?.targets.filter((target) => target.role === "mini")).toHaveLength(10)
    expect(nagafen?.targets.findIndex((target) => target.role === "mini")).toBeGreaterThan(0)
  })

  it("counts a slain line on the zone suffix and shares a log name", () => {
    configureRaidNames(file.targets.map((target) => target.logName))
    expect(knownRaidName("Trakanon")).toBe(true)
    expect(knownRaidName("a moss snake")).toBe(false)
    const zone = describeZone("The Ruins of Sebilis 4 (Refined)")
    const marks: ZoneMark[] = [{ t: 1_000, base: zone.base, tier: zone.tier, difficulty: zone.difficulty, scope: zone.scope }]
    const hits = hitsFromTimeline(marks, [{ t: 2_000, victim: "Trakanon" }])
    expect(zonesMatch("Old Sebilis", zone.base)).toBe(true)
    expect(zonesMatch("Old Sebilis", "sebilis")).toBe(true)
    expect(describeZone("sebilis").base).toBe("The Ruins of Sebilis")
    const board = raidBoard(file.targets, hits, file.credit, file.note)
    const rows = board.groups.flatMap((group) => group.zones.flatMap((zoneGroup) => zoneGroup.targets)).filter((row) => row.name === "Trakanon")
    expect(rows).toHaveLength(2)
    expect(rows.every((row) => row.kills === 1 && row.tierBadge === "D4 Refined" && !row.ambiguous && row.shared)).toBe(true)
    expect(board.defeated).toBe(1)
    expect(board.total).toBe(45)
    const again = hitsFromTimeline(marks, [
      { t: 2_000, victim: "Trakanon" },
      { t: 2_000, victim: "Trakanon" }
    ])
    expect(again).toHaveLength(1)
    expect(again[0].count).toBe(1)
    const ev = parseLine("[Wed Dec 16 12:00:01 2026] Trakanon has been slain by Vaser!")
    expect(ev?.kind).toBe("death")
    const live = new Session("Rahh", [])
    const older = new Session("Rahh", [])
    if (ev) {
      live.apply(ev)
      older.apply(ev)
    }
    live.absorbHistory(older.exportHistory())
    expect(live.raidMentions).toHaveLength(1)
    expect(tierBadge(4, "Refined")).toBe("D4 Refined")
    expect(tierBadge(0, null)).toBe("D0")
  })

  it("matches a zone on its short name and on a different /who name", () => {
    expect(file.targets.every((target) => target.zoneShortName || target.zoneWhoName)).toBe(true)
    const bristlebane = file.targets.find((target) => target.id === "Bristlebane (God)")
    const cazic = file.targets.find((target) => target.name === "Cazic Thule")
    const trakanon = file.targets.find((target) => target.id === "Trakanon")
    expect(bristlebane?.zoneWhoName).toBe("mischiefplane")
    expect(bristlebane?.zoneShortName).toBeNull()
    expect(bristlebane?.wikiDisplayName).toBe("Bristlebane")
    expect(cazic?.zoneShortName).toBe("fearplane")
    expect(cazic?.zoneWhoName).toBeNull()
    expect(trakanon?.logEvidence).toMatchObject({ player_chat_mentions: 19 })
    expect(zonesMatch("Plane of Mischief", "mischiefplane")).toBe(true)
    expect(zonesMatch("Plane of Fear", "fearplane")).toBe(true)
    expect(zonesMatch("Karnor's Castle", "karnor")).toBe(true)
    expect(zonesMatch("Oasis of Marr", "oasis")).toBe(true)
    expect(zonesMatch("Oasis of Marr", "marr")).toBe(true)
    expect(zonesMatch("Oasis of Marr", "fearplane")).toBe(false)
    expect(describeZone("marr").base).toBe("Oasis of Marr")
    expect(describeZone("oasis").base).toBe("Oasis of Marr")
    expect(describeZone("cabeast").base).toBe("Cabilis")
    expect(preferZone("not a real zone", "marr")?.base).toBe("Oasis of Marr")
    expect(preferZone("Karnor's Castle", "karnor")?.base).toBe("Karnor's Castle")
    expect(preferZone("Oasis of Marr", "oasis")?.base).toBe("Oasis of Marr")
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
