import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import type { EpicGuide } from "../src/shared/epics"
import { lootCount, progressWithLoot } from "../src/shared/epics"
import type { InventoryItem } from "../src/shared/inventory"
import {
  questViews,
  questsFromJson,
  searchQuests,
  setQuestItem,
  togglePin,
  withKeyQuests,
  type QuestProgress
} from "../src/shared/quests"

const keys = JSON.parse(readFileSync("data/key_quests.json", "utf8")) as EpicGuide[]
const file = questsFromJson(JSON.parse(readFileSync("data/quests.json", "utf8")))

function item(name: string): InventoryItem {
  return { name, id: 1, count: 1, location: "General 1", place: "In bags" }
}

describe("quest browser and loot ticks", () => {
  const quests = withKeyQuests(file.quests, keys)

  it("indexes wiki quests and the Sebilis and Veeshan's Peak keys", () => {
    expect(file.quests.length).toBeGreaterThan(700)
    const seb = quests.find((quest) => quest.name === "Trakanon Idol")
    const peak = quests.find((quest) => quest.name === "Defiled Key to the Peak")
    expect(seb?.items.map((row) => row.name)).toContain("Medallion of the Kunzar")
    expect(seb?.zones.join(" ")).toMatch(/Trakanon's Teeth/)
    expect(peak?.items.map((row) => row.name)).toEqual(expect.arrayContaining(["Trakanon's Tooth", "Blackened Crystal Heart", "Defiled Key to the Peak"]))
    expect(seb?.url).toContain("eqlwiki.com")
    const found = searchQuests(quests, { text: "trakanon idol" })
    expect(found.some((quest) => quest.id === seb?.id)).toBe(true)
    const byGiver = searchQuests(quests, { giver: "emperor ganak", includeVelious: true })
    expect(byGiver.some((quest) => quest.name === "Trakanon Idol")).toBe(true)
    const byItem = searchQuests(quests, { item: "medallion of the nathsar" })
    expect(byItem.some((quest) => quest.name === "Trakanon Idol")).toBe(true)
    const zone = searchQuests(quests, { zone: "Trakanon's Teeth" })
    expect(zone.some((quest) => quest.name === "Trakanon Idol")).toBe(true)
  })

  it("pins a quest and ticks a looted item without counting a sale", () => {
    const seb = quests.find((quest) => quest.name === "Trakanon Idol")
    expect(seb).toBeTruthy()
    let progress: QuestProgress = { pins: [], done: {}, itemDone: {}, itemHold: {} }
    progress = togglePin(progress, seb!.id)
    expect(lootCount("Medallion of the Kunzar", [{ item: "Medallion of the Kunzar", count: 1, disposition: "sold" }])).toBe(0)
    const views = questViews([seb!], progress, [{ item: "Medallion of the Kunzar", count: 1, disposition: "kept" }], [])
    const medallion = views[0].items.find((row) => row.name === "Medallion of the Kunzar")
    expect(views[0].pinned).toBe(true)
    expect(medallion?.done).toBe(true)
    expect(medallion?.auto).toBe(true)
    const held = setQuestItem(progress, seb!.id, "Medallion of the Kunzar", false)
    const again = questViews([seb!], held, [{ item: "Medallion of the Kunzar", count: 1, disposition: "kept" }], [])
    expect(again[0].items.find((row) => row.name === "Medallion of the Kunzar")?.done).toBe(false)
  })

  it("marks an epic step from a loot line and leaves a held-off step alone", () => {
    const guide = keys[0]
    const open = progressWithLoot(guide, [], [{ item: "Medallion of the Kunzar", count: 1, disposition: "kept" }], {}, {}, [])
    expect(open[0].done).toBe(true)
    expect(open[0].auto).toBe(true)
    expect(open[0].items[0].places).toContain("Looted")
    const held = progressWithLoot(guide, [], [{ item: "Medallion of the Kunzar", count: 1, disposition: "kept" }], {}, { "1": true }, [])
    expect(held[0].done).toBe(false)
    expect(held[0].auto).toBe(false)
    const bag = progressWithLoot(guide, [item("Medallion of the Nathsar")], [], {}, {}, [])
    expect(bag[1].ready).toBe(true)
    expect(bag[1].done).toBe(true)
    const both = progressWithLoot(
      guide,
      [item("Medallion of the Kunzar")],
      [{ item: "Medallion of the Nathsar", count: 1, disposition: "depot" }],
      {},
      {},
      []
    )
    expect(both[2].done).toBe(true)
  })
})
