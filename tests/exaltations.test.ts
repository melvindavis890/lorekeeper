import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import type { InventoryItem } from "../src/shared/inventory"
import {
  buildFromPlan,
  catalogFromJson,
  chaseKey,
  classesCover,
  effectScore,
  missingClasses,
  planExaltations,
  slotFits,
  type ExaltCatalog
} from "../src/shared/exaltations"

const trio = ["Shadow Knight", "Necromancer", "Shaman"]

const catalog: ExaltCatalog = {
  credit: "test",
  rules: ["All three classes must still be able to wear the item."],
  slots: [],
  effects: [
    {
      id: "focus:improved-healing-iii",
      name: "Improved Healing III",
      kind: "focus",
      description: "Increases healing.",
      wiki: "https://eqlwiki.com/Improved_Healing_III",
      sources: [{ item: "Shroud of Veeshan", url: "https://eqlwiki.com/Shroud_of_Veeshan", zone: "Veeshan's Peak", classes: ["ALL"], slots: ["Back"] }]
    },
    {
      id: "focus:enhancement-haste-iii",
      name: "Enhancement Haste III",
      kind: "focus",
      description: "Haste.",
      wiki: "https://eqlwiki.com/Enhancement_Haste_III",
      sources: [{ item: "Yunnb's Earring", url: "https://eqlwiki.com/Yunnb%27s_Earring", zone: "Veeshan's Peak", classes: ["ALL"], slots: ["Ear"] }]
    },
    {
      id: "focus:minor-haste",
      name: "Enhancement Haste I",
      kind: "focus",
      description: "A smaller haste.",
      wiki: "https://eqlwiki.com/Enhancement_Haste_I",
      sources: [{ item: "Small Earring", url: "https://eqlwiki.com/Small_Earring", zone: "Unrest", classes: ["ALL"], slots: ["Ear"] }]
    },
    {
      id: "proc:earthquake",
      name: "Earthquake",
      kind: "proc",
      description: "Shakes the ground for 200 damage.",
      wiki: "https://eqlwiki.com/Earthquake",
      sources: [{ item: "Earthshaker", url: "https://eqlwiki.com/Earthshaker", zone: "Odus", classes: ["Warrior", "Paladin", "Ranger", "Shadow Knight"], slots: ["Primary"] }]
    },
    {
      id: "proc:lifetap",
      name: "Lifetap",
      kind: "proc",
      description: "Drains 80 damage as health.",
      wiki: "https://eqlwiki.com/Lifetap",
      sources: [{ item: "Soul Leech", url: "https://eqlwiki.com/Soul_Leech", zone: "Neriak", classes: ["ALL"], slots: ["Primary", "Secondary"] }]
    },
    {
      id: "click:boots",
      name: "JourneymanBoots",
      kind: "click",
      description: "Instant run speed.",
      wiki: "https://eqlwiki.com/Journeyman%27s_Boots",
      castTime: "Instant",
      sources: [{ item: "Journeyman's Boots", url: "https://eqlwiki.com/Journeyman%27s_Boots", zone: "Commonlands", classes: ["ALL"], slots: ["Feet"] }]
    },
    {
      id: "click:sow",
      name: "Spirit of Wolf",
      kind: "click",
      description: "Instant speed.",
      wiki: "https://eqlwiki.com/Spirit_of_Wolf",
      castTime: "Instant",
      sources: [{ item: "Black Fur Boots", url: "https://eqlwiki.com/Black_Fur_Boots", zone: "Everfrost", classes: ["Shaman"], slots: ["Feet"] }]
    },
    {
      id: "worn:ultravision",
      name: "Ultravision",
      kind: "worn",
      description: "See in the dark.",
      wiki: "https://eqlwiki.com/Ultravision",
      sources: [{ item: "Left Eye of Xygoz", url: "https://eqlwiki.com/Left_Eye_of_Xygoz", zone: "Veeshan's Peak", classes: ["ALL"], slots: ["Primary", "Secondary"] }]
    }
  ]
}

function row(location: string, name: string, count = 1): InventoryItem {
  return { location, name, id: 1, count, place: location }
}

const gear: InventoryItem[] = [
  row("Back", "Plain Cloak +4"),
  row("Back-Slot3", "Shroud of Veeshan (Exaltation)"),
  row("Ear", "Copper Hoop +1"),
  row("Ear", "Second Hoop +4"),
  row("Feet", "Travel Boots +4"),
  row("Primary", "Training Blade +5"),
  row("Secondary", "Shield +4"),
  row("Augmentation", "Journeyman's Boots (Exaltation)")
]

describe("exaltation restrictions", () => {
  it("keeps an effect only when every class in the trio can still wear it", () => {
    expect(classesCover(["ALL"], trio)).toBe(true)
    expect(classesCover(["Shadow Knight", "Necromancer", "Shaman"], ["Shadowknight", "NEC", "SHM"])).toBe(true)
    expect(classesCover(["Warrior", "Paladin", "Ranger", "Shadow Knight"], trio)).toBe(false)
    expect(missingClasses(["Warrior", "Paladin", "Ranger", "Shadow Knight"], trio)).toEqual(["Necromancer", "Shaman"])
    expect(slotFits(["Primary"], "Secondary")).toBe(false)
    expect(slotFits(["Primary", "Secondary"], "Secondary")).toBe(true)
    expect(slotFits(["Any Slot"], "Back")).toBe(true)
    expect(slotFits([], "Back")).toBe(false)
    expect(effectScore(catalog.effects[1])).toBeGreaterThan(effectScore(catalog.effects[2]))
  })

  it("sorts socketed, owned, and go-get, and refuses a proc that locks a class out", () => {
    const plan = planExaltations({ catalog, items: gear, classes: trio })
    const back = plan.picks.find((pick) => pick.slotKey === "Back#1" && pick.kind === "focus")
    expect(back?.effectName).toBe("Improved Healing III")
    expect(back?.status).toBe("socketed")
    const ear = plan.picks.find((pick) => pick.slotKey === "Ear#1" && pick.kind === "focus")
    expect(ear?.effectName).toBe("Enhancement Haste III")
    expect(ear?.status).toBe("get")
    expect(ear?.sourceUrl).toContain("eqlwiki.com")
    expect(ear?.lockedByLevel).toBe(false)
    const earProc = plan.picks.find((pick) => pick.slotKey === "Ear#1" && pick.kind === "proc")
    expect(earProc?.effectId).toBe("")
    expect(earProc?.lockedByLevel).toBe(true)
    const feet = plan.picks.find((pick) => pick.slotKey === "Feet#1" && pick.kind === "click")
    expect(feet?.effectName).toBe("JourneymanBoots")
    expect(feet?.status).toBe("owned")
    expect(feet?.effectName).not.toBe("Spirit of Wolf")
    const primary = plan.picks.find((pick) => pick.slotKey === "Primary#1" && pick.kind === "proc")
    expect(primary?.effectName).toBe("Lifetap")
    expect(primary?.status).toBe("get")
    const offhand = plan.picks.find((pick) => pick.slotKey === "Secondary#1" && pick.kind === "proc")
    expect(offhand?.effectName).toBe("Lifetap")
    expect(plan.picks.some((pick) => pick.effectName === "Earthquake")).toBe(false)
    expect(plan.chase.map((entry) => entry.item)).toEqual(expect.arrayContaining(["Yunnb's Earring", "Soul Leech"]))
    expect(plan.chase.map((entry) => entry.item)).not.toContain("Journeyman's Boots")
    expect(plan.counts.socketed).toBeGreaterThan(0)
    expect(plan.counts.owned).toBeGreaterThan(0)
    expect(plan.counts.get).toBeGreaterThan(0)
  })

  it("flags a saved pick that would make an item unwearable and can reset to current gear", () => {
    const current = planExaltations({ catalog, items: gear, classes: trio })
    const build = buildFromPlan(current, "DoT drain", ["Shadow Knight", "Necromancer", "Shaman"])
    build.picks.push({ slotKey: "Primary#1", kind: "proc", effectId: "proc:earthquake", sourceItem: "Earthshaker" })
    const forced = planExaltations({ catalog, items: gear, classes: trio, build })
    const quake = forced.picks.find((pick) => pick.slotKey === "Primary#1" && pick.kind === "proc")
    expect(quake?.effectName).toBe("Earthquake")
    expect(quake?.forced).toBe(true)
    expect(quake?.conflict).toMatch(/Necromancer/)
    expect(forced.build).toBe("DoT drain")
    const reset = planExaltations({ catalog, items: gear, classes: trio, build: null, dismissed: [chaseKey({ item: "Soul Leech", kind: "proc", slot: "Primary" })] })
    expect(reset.build).toBeNull()
    expect(reset.picks.find((pick) => pick.slotKey === "Primary#1" && pick.kind === "proc")?.effectName).toBe("Lifetap")
    expect(reset.chase.some((entry) => entry.item === "Soul Leech" && entry.slot === "Primary")).toBe(false)
  })
})

describe("bundled exaltation catalog", () => {
  const file = catalogFromJson(JSON.parse(readFileSync("data/exaltations.json", "utf8")))

  it("covers focus, click, worn, and proc effects from the wiki lists", () => {
    expect(file.effects.filter((effect) => effect.kind === "focus").length).toBeGreaterThan(40)
    expect(file.effects.filter((effect) => effect.kind === "click").length).toBeGreaterThan(40)
    expect(file.effects.filter((effect) => effect.kind === "worn").length).toBeGreaterThan(5)
    expect(file.effects.filter((effect) => effect.kind === "proc").length).toBeGreaterThan(100)
    const healing = file.effects.find((effect) => effect.name === "Improved Healing III")
    const shroud = healing?.sources.find((source) => source.item === "Shroud of Veeshan")
    expect(shroud?.classes).toContain("ALL")
    expect(shroud?.slots).toContain("Back")
    expect(shroud?.url).toContain("eqlwiki.com")
    const quake = file.effects.find((effect) => effect.name === "Earthquake" && effect.kind === "proc")
    const earthshaker = quake?.sources.find((source) => source.item === "Earthshaker")
    expect(earthshaker?.slots).toContain("Primary")
    expect(classesCover(earthshaker?.classes || [], trio)).toBe(false)
    const plan = planExaltations({
      catalog: file,
      items: [row("Primary", "Training Blade +5"), row("Back", "Plain Cloak +4")],
      classes: trio
    })
    expect(plan.picks.find((pick) => pick.slotKey === "Primary#1" && pick.kind === "proc")?.effectName).not.toBe("Earthquake")
    expect(plan.picks.find((pick) => pick.slotKey === "Back#1" && pick.kind === "focus")?.effectName).toBe("Improved Healing III")
    expect(file.credit).toMatch(/CC BY-SA 4.0/)
    expect(file.credit).toMatch(/Daybreak|unofficial/i)
  })
})
