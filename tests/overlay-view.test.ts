import { describe, expect, it } from "vitest"
import type { Detail, FightLine } from "../src/shared/fold"
import { BORDERLESS_NOTE, describeOverlay } from "../src/shared/overlayView"

function detail(partial: Partial<Detail>): Detail {
  return {
    scope: "fight",
    label: "a rat",
    zone: "West Karana",
    kunark: false,
    duration: 4000,
    dps: 25,
    damage: 100,
    healing: 40,
    incoming: 0,
    overheal: 0,
    absorbs: 0,
    xpPct: 0,
    kills: 1,
    actors: [],
    incomingActors: [],
    abilities: [],
    targets: [],
    lanes: { melee: 100, archery: 0, spells: 0, procs: 0, shields: 0, other: 0 },
    procs: [],
    procFires: 0,
    spellLands: 0,
    spellResists: 0,
    spells: [],
    bow: null,
    coverage: { fights: 0, detailed: 0, duration: 0 },
    recent: [],
    timeline: [],
    shield: 0,
    marks: [],
    lines: [],
    ...partial
  }
}

describe("overlay modes", () => {
  const fight = detail({})
  const zoneLines: FightLine[] = [{ t: 1, raw: "[Wed Dec 16 12:00:01 2026] You slash a bear for 7 points of damage.", who: "you" }]
  const zone = detail({ scope: "zone", label: "Zone overall · East Karana", damage: 16, healing: 80, dps: 4, duration: 4000, lines: zoneLines })

  it("switches damage, healing, and the event log between the fight and the zone", () => {
    const damage = describeOverlay(fight, zone, "damage", "fight")
    expect(damage.headline).toBe("25")
    expect(damage.unit).toBe("damage per second")
    expect(damage.note).toBe(BORDERLESS_NOTE)
    const healing = describeOverlay(fight, zone, "healing", "zone")
    expect(healing.headline).toBe("20")
    expect(healing.unit).toBe("healing per second")
    expect(healing.label).toContain("East Karana")
    const events = describeOverlay(fight, zone, "events", "zone")
    expect(events.lines).toEqual([zoneLines[0].raw])
    expect(events.note).toContain("borderless windowed mode")
  })
})
