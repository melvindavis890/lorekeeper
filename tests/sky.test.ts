import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import type { InventoryItem } from "../src/shared/inventory"
import { filterSky, skyFileFromJson, skyViews, sortSky } from "../src/shared/sky"

const file = skyFileFromJson(JSON.parse(readFileSync("data/sky_tests.json", "utf8")))

function item(name: string): InventoryItem {
  return { name, id: null, count: 1, location: "Primary", place: "Worn (Primary)" }
}

describe("Plane of Sky tests", () => {
  it("lists every class test and matches inventory with the epic matcher", () => {
    expect(file.tests).toHaveLength(95)
    expect(new Set(file.tests.map((test) => test.class)).size).toBe(16)
    expect(file.note).toMatch(/inferred/i)
    const views = skyViews(file.tests, [item("Azure Ring"), item("Wind Rune Neza"), item("Stone Amulet")])
    const skill = views.find((test) => test.quest === "Warrior Test of Skill")
    const strength = views.find((test) => test.quest === "Warrior Test of Strength")
    expect(skill).toMatchObject({ have: 2, total: 2, pct: 100 })
    expect(strength).toMatchObject({ have: 1, total: 2, pct: 50 })
    const reward = skill?.rewards[0]
    expect(reward?.stats.length).toBeGreaterThan(0)
    expect(skill?.items[0].drops.length).toBeGreaterThan(0)
    const mine = sortSky(filterSky(views, "mine", ["Warrior", "Monk", "Rogue"]), "closest")
    expect(mine[0].quest).toBe("Warrior Test of Skill")
    expect(mine[1].quest).toBe("Warrior Test of Strength")
    expect(mine.every((test) => ["Warrior", "Monk", "Rogue"].includes(test.className))).toBe(true)
    expect(filterSky(views, "all", []).length).toBe(95)
  })

  it("counts a repeated item once per name instead of once per slot", () => {
    const copies = Array.from({ length: 20000 }, () => item("Azure Ring"))
    const started = Date.now()
    const views = skyViews(file.tests, copies)
    const elapsed = Date.now() - started
    const skill = views.find((test) => test.quest === "Warrior Test of Skill")
    const ring = skill?.items.find((chip) => chip.name === "Azure Ring")
    expect(ring?.have).toBe(20000)
    expect(elapsed).toBeLessThan(1500)
  })
})
