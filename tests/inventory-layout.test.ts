import { existsSync, readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import type { EpicGuide } from "../src/shared/epics"
import { annotateInventory, flattenGear, layoutInventory, wikiItemUrl } from "../src/shared/inventoryLayout"
import { parseInventory } from "../src/shared/inventory"

const sample = readFileSync("fixtures/inventory-sample.txt", "utf8")

describe("inventory layout", () => {
  const layout = layoutInventory(sample)

  it("keeps duplicate worn slots distinct and nests sockets", () => {
    const ears = layout.worn.filter((slot) => slot.label === "Ear")
    expect(ears[0].item?.name).toBe("Copper Hoop")
    expect(ears[1].empty).toBe(true)
    expect(ears[0].sockets.map((socket) => socket.name)).toContain("Copper Hoop (Exaltation)")
    expect(ears[0].sockets[0].whereLabel).toMatch(/Worn · Ear/)
    const head = layout.worn.find((slot) => slot.label === "Head")
    expect(head?.empty).toBe(true)
    expect(head?.item).toBeNull()
    const band = layout.worn.find((slot) => slot.label === "Any Slot")
    expect(band?.item?.name).toBe("Plain Band")
    expect(band?.sockets.map((socket) => socket.name)).toContain("Plain Band (Exaltation)")
  })

  it("always shows general bags and bank slots, including a slotted bank item", () => {
    expect(layout.bags.map((bag) => bag.label)).toEqual(Array.from({ length: 12 }, (_, i) => `General ${i + 1}`))
    const bag = layout.bags[0]
    expect(bag.container?.name).toBe("Travel Satchel")
    expect(bag.items.map((item) => item.name)).toEqual(expect.arrayContaining(["River Pebble", "Ghoulbane +2"]))
    expect(bag.items[0].sockets.map((socket) => socket.name)).toContain("River Pebble (Exaltation)")
    expect(layout.bank.slice(0, 16).map((slot) => slot.label)).toEqual(Array.from({ length: 16 }, (_, i) => `Bank ${i + 1}`))
    const bank1 = layout.bank.find((slot) => slot.label === "Bank 1")
    expect(flattenGear({ ...layout, worn: [], bags: [], other: [], bank: bank1 ? [bank1] : [] }).map((item) => item.name)).toContain("Bucket of Pure Water")
    expect(layout.bank.some((slot) => slot.label.startsWith("Shared bank") && flattenGear({ total: 0, worn: [], bags: [], other: [], bank: [slot] }).some((item) => item.name === "Shared Token"))).toBe(true)
  })

  it("groups equipment, personal, augmentation, and hoard without dropping them", () => {
    const names = (group: string) => layout.other.filter((row) => row.group === group).flatMap((row) => [row.container?.name, ...row.items.map((item) => item.name)]).filter(Boolean)
    const equipment = layout.other.find((row) => row.group === "Equipment")
    expect(equipment?.items.map((item) => item.name)).toContain("Practice Sword +1")
    expect(equipment?.items.some((item) => item.sockets.some((socket) => socket.name === "Practice Sword (Ornamentation)"))).toBe(true)
    expect(names("Personal")).toContain("Blue Flower")
    expect(names("Augmentation")).toContain("Soft Cloak (Exaltation)")
    expect(names("Hoard")).toContain("Old Coin")
  })

  it("counts the same items the epic matcher sees, and links real names", () => {
    const parsed = parseInventory(sample)
    const flat = flattenGear(layout)
    expect(flat.length).toBe(parsed.items.length)
    expect(new Set(flat.map((item) => item.name))).toEqual(new Set(parsed.items.map((item) => item.name)))
    expect(wikiItemUrl("Plain Band (Exaltation)")).toBe("https://eqlwiki.com/Plain_Band")
    expect(wikiItemUrl("Empty")).toBeNull()
    expect(wikiItemUrl("Tobrin's Mystical Eyepatch (Exaltation)")).toContain("eqlwiki.com")
    expect(wikiItemUrl("Tobrin's Mystical Eyepatch (Exaltation)")).not.toContain("Exaltation")
    const marked = annotateInventory(layoutInventory(sample), [{
      class: "Shaman",
      epic_name: "Test",
      final_reward: "",
      source_urls: [],
      steps: [{ n: 1, title: "A step", npc: "", zone: "", instructions: "", verified: true, source_url: "", required_items: [{ name: "River Pebble", count: 1 }] }]
    } as EpicGuide])
    const pebble = flattenGear(marked).find((item) => item.name === "River Pebble")
    expect(pebble?.epic).toBe(true)
    expect(flattenGear(marked).find((item) => item.name === "Plain Band")?.epic).toBe(false)
  })
})

describe("real inventory export", () => {
  const candidates = [
    "/home/ubuntu/.cursor/projects/agent/uploads/Rahh_freeport-Inventory_84fe.txt",
    "/agent/uploads/Rahh_freeport-Inventory_84fe.txt"
  ]
  const file = candidates.find((candidate) => existsSync(candidate))

  it("builds the worn doll, bags, bank, and other groups from the export", () => {
    if (!file) return
    const text = readFileSync(file, "utf8")
    const layout = layoutInventory(text)
    const parsed = parseInventory(text)
    const flat = flattenGear(layout)
    expect(flat.length).toBe(parsed.items.length)
    const ears = layout.worn.filter((slot) => slot.label === "Ear" && slot.item)
    expect(ears.map((slot) => slot.item?.name)).toEqual(["Earring of Displacement +3", "Ivandyr's Hoop +5"])
    const face = layout.worn.find((slot) => slot.label === "Face")
    expect(face?.sockets.some((socket) => socket.slot === "Slot9" && socket.name.includes("Tobrin"))).toBe(true)
    const any = layout.worn.find((slot) => slot.label === "Any Slot")
    expect(any?.sockets.some((socket) => socket.name.includes("McVaxius"))).toBe(true)
    expect(layout.bags).toHaveLength(12)
    expect(layout.bank.filter((slot) => /^Bank \d+$/.test(slot.label)).length).toBeGreaterThanOrEqual(16)
    expect(layout.other.some((group) => group.group === "Equipment" && group.items.length > 10)).toBe(true)
    expect(layout.other.some((group) => group.group === "Personal" && group.items.some((item) => item.name === "Imp Blood"))).toBe(true)
    expect(layout.other.some((group) => group.group === "Augmentation" && group.items.length > 0)).toBe(true)
    expect(layout.other.some((group) => group.group === "Hoard")).toBe(true)
    const guides = JSON.parse(readFileSync("data/epics.json", "utf8")) as EpicGuide[]
    const marked = annotateInventory(layout, guides)
    expect(flattenGear(marked).some((item) => item.epic)).toBe(true)
    expect(flattenGear(marked).every((item) => item.wiki === null || item.wiki.startsWith("https://eqlwiki.com/"))).toBe(true)
  })
})
