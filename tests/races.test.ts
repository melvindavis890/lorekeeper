import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import {
  applyFactionLines,
  factionPercent,
  factionStanding,
  raceComplete,
  raceViews,
  racesFromJson,
  setFaction,
  setRaceStep,
  setRaceUnlocked
} from "../src/shared/races"

const file = racesFromJson(JSON.parse(readFileSync("data/races.json", "utf8")))

describe("race unlocks", () => {
  it("lists all 17 unlocks with faction bars and wiki links", () => {
    expect(file.races).toHaveLength(17)
    expect(file.races.map((race) => race.name)).toEqual([
      "Barbarian",
      "Dark Elf",
      "Half Dark Elf",
      "Dwarf",
      "Erudite",
      "Froglok",
      "Gnome",
      "Half Elf",
      "Halfling",
      "High Elf",
      "Human (Freeport)",
      "Human (Qeynos)",
      "Iksar",
      "Ogre",
      "Troll",
      "Kerran",
      "Wood Elf"
    ])
    const barb = file.races.find((race) => race.id === "barbarian")
    expect(barb?.factions.map((row) => row.name)).toEqual([
      "Rogues of the White Rose",
      "Wolves of the North",
      "Merchants of Halas"
    ])
    expect(barb?.handIns.some((row) => row.item === "Lion Delight")).toBe(true)
    expect(barb?.mobs.length).toBeGreaterThan(0)
    expect(barb?.url).toContain("eqlwiki.com")
    expect(file.credit).toMatch(/CC BY-SA 4.0/)
    expect(factionStanding(2000)).toBe("Ally")
    expect(factionStanding(0)).toBe("Indifferent")
    expect(factionStanding(-2000)).toBe("Ready to attack")
    expect(factionPercent(-2000)).toBe(0)
    expect(factionPercent(2000)).toBe(100)
    expect(factionPercent(0)).toBe(50)
  })

  it("applies log faction lines unless a manual value is set", () => {
    const lines = [
      "[Wed Dec 16 12:00:01 2026] Your faction standing with Merchants of Halas has been adjusted by 10.",
      "Your faction standing with Wolves of the North has increased by 7.",
      "Your faction standing with Rogues of the White Rose could not possibly get any better."
    ]
    let book = applyFactionLines({}, file.races, lines)
    let view = raceViews(file.races, book).find((race) => race.id === "barbarian")
    expect(view?.factions.find((row) => row.name === "Merchants of Halas")?.value).toBe(10)
    expect(view?.factions.find((row) => row.name === "Wolves of the North")?.value).toBe(7)
    expect(view?.factions.find((row) => row.name === "Rogues of the White Rose")?.value).toBe(2000)
    expect(view?.complete).toBe(false)
    book = setFaction(book, "barbarian", "Merchants of Halas", 50, true)
    book = applyFactionLines(book, file.races, ["Your faction standing with Merchants of Halas has been adjusted by 10."])
    view = raceViews(file.races, book).find((race) => race.id === "barbarian")
    expect(view?.factions.find((row) => row.name === "Merchants of Halas")?.value).toBe(50)
    expect(view?.factions.find((row) => row.name === "Merchants of Halas")?.manual).toBe(true)
    book = setFaction(book, "barbarian", "Merchants of Halas", 2000, false)
    book = setFaction(book, "barbarian", "Wolves of the North", 2000, false)
    expect(raceComplete(file.races[0], book.barbarian)).toBe(true)
  })

  it("unlocks from an achievement line and from the quest-only checklists", () => {
    const book = applyFactionLines({}, file.races, ["You have completed the achievement Unlock: Barbarian."])
    expect(raceViews(file.races, book).find((race) => race.id === "barbarian")?.complete).toBe(true)
    const held = setRaceUnlocked(book, "barbarian", false)
    const stuck = applyFactionLines(held, file.races, ["You have earned the achievement Barbarian."])
    expect(stuck.barbarian.unlocked).toBe(false)
    const half = file.races.find((race) => race.id === "half-elf")
    expect(half?.factions).toHaveLength(0)
    let steps: Parameters<typeof setRaceStep>[0] = {}
    for (const step of half?.steps || []) steps = setRaceStep(steps, "half-elf", step.id, true)
    expect(raceComplete(half!, steps["half-elf"])).toBe(true)
    const kerran = file.races.find((race) => race.id === "kerran")
    expect(kerran?.factions.every((row) => row.optional)).toBe(true)
    expect(raceComplete(kerran!, { unlocked: false, unlockManual: false, factions: { "Kerra Isle": { value: 2000, manual: false } }, steps: {} })).toBe(false)
  })
})
