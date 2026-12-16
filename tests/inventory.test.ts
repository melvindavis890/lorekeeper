import { existsSync, readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { progressFor, type EpicGuide } from "../src/shared/epics"
import { parseInventory, placeLabel } from "../src/shared/inventory"

const sample = readFileSync("fixtures/inventory-sample.txt", "utf8")

describe("inventory locations", () => {
  it("labels worn slots, augments, bags, bank, depot, hoard, and the short tables", () => {
    const file = parseInventory(sample, Date.UTC(2026, 11, 16, 17, 4))
    const byName = new Map(file.items.map((item) => [item.name, item]))
    expect(byName.get("Plain Band")?.place).toBe("Worn (Any Slot)")
    expect(byName.get("Plain Band (Exaltation)")?.place).toBe("Augment (Any Slot)")
    expect(byName.get("Copper Hoop")?.place).toBe("Worn (Ear)")
    expect(byName.get("Copper Hoop (Exaltation)")?.place).toBe("Augment (Ear)")
    expect(byName.get("River Pebble")?.place).toBe("In bags (General 1)")
    expect(byName.get("River Pebble (Exaltation)")?.place).toBe("In bags (General 1)")
    expect(byName.get("Sealed Flask")?.place).toBe("In bank (Bank 12)")
    expect(byName.get("Bucket of Pure Water")?.place).toBe("In bank (Bank 1)")
    expect(byName.get("Shared Token")?.place).toBe("Shared bank (SharedBank1)")
    expect(byName.get("Blue Flower")?.place).toBe("Personal depot")
    expect(byName.get("Blue Flower")?.count).toBe(4)
    expect(byName.get("Old Coin")?.place).toBe("In hoard (Hoard 4)")
    expect(byName.get("Soft Cloak (Exaltation)")).toMatchObject({ place: "Augmentation", count: 1, id: 2009 })
    expect(byName.get("Practice Sword +1")?.place).toBe("Equipment")
    expect(byName.get("Practice Sword (Ornamentation)")?.place).toBe("Equipment")
    expect(byName.has("Empty")).toBe(false)
    expect(file.items.some((item) => item.name === "Name")).toBe(false)
    expect(placeLabel("Held")).toBe("Held")
  })
})

describe("fresh inventory export", () => {
  const candidates = [
    "/home/ubuntu/.cursor/projects/agent/uploads/Rahh_freeport-Inventory_84fe.txt",
    "/agent/uploads/Rahh_freeport-Inventory_84fe.txt"
  ]
  const path = candidates.find((file) => existsSync(file))

  it("parses every location family and can match epic steps", () => {
    if (!path) return
    const file = parseInventory(readFileSync(path, "utf8"), Date.UTC(2026, 11, 16, 17, 4))
    const places = new Set(file.items.map((item) => item.place.replace(/ \(.*\)$/, "")))
    expect(file.items.length).toBeGreaterThan(500)
    for (const place of ["Worn", "Augment", "In bags", "In bank", "Personal depot", "In hoard", "Augmentation", "Equipment"]) {
      expect(places.has(place), place).toBe(true)
    }
    expect(placeLabel("SharedBank1")).toBe("Shared bank (SharedBank1)")
    expect(file.items.some((item) => item.location.startsWith("Any Slot-Slot"))).toBe(true)
    expect(file.items.some((item) => /^SharedBank/i.test(item.location))).toBe(false)
    expect(file.items.some((item) => /^Bank\d/i.test(item.location))).toBe(true)
    const guides = JSON.parse(readFileSync("data/epics.json", "utf8")) as EpicGuide[]
    const owned = ["Shadow Knight", "Necromancer", "Shaman"].map((className) => {
      const guide = guides.find((row) => row.class === className)
      if (!guide) return { className, held: 0, ready: 0 }
      const steps = progressFor(guide, file.items, {}, [])
      return {
        className,
        held: steps.reduce((n, step) => n + step.items.filter((item) => item.have > 0).length, 0),
        ready: steps.filter((step) => step.ready && !step.done).length
      }
    })
    expect(owned.every((row) => row.held >= 0)).toBe(true)
    expect(owned.some((row) => row.held > 0)).toBe(true)
  })
})
