import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { classifyBerserk } from "../src/shared/berserk"
import { DurationBook, applyCatalogLinks, buildBuffProcIndex } from "../src/shared/buffprocs"
import { Session } from "../src/shared/fold"
import { allBuffs, recipientLoadout, type SpellFile } from "../src/shared/loadout"
import { meleeSummary } from "../src/shared/melee"
import { parseLog } from "../src/shared/parse"
import { procCatalogFromJson } from "../src/shared/procdata"
import { rankIndexFromJson } from "../src/shared/ranks"

const catalog = procCatalogFromJson(JSON.parse(readFileSync("data/procs.json", "utf8")))
const spells = JSON.parse(readFileSync("data/spells.json", "utf8")) as SpellFile
const ranks = rankIndexFromJson(JSON.parse(readFileSync("data/ranks.json", "utf8")))

function withCatalog(character = "Rahh"): Session {
  const links = buildBuffProcIndex([])
  applyCatalogLinks(links, catalog.links)
  return new Session(character, catalog.rules, links, catalog.notProcs)
}

describe("proc catalog", () => {
  it("keeps earthquake inferred on both weapons and leaves reave off the proc list", () => {
    const quake = catalog.rules.find((rule) => rule.name === "Earthquake")
    expect(quake?.inferred).toBe(true)
    expect(quake?.sourceType).toBe("weapon")
    expect(quake?.trigger).toContain("Earthshaker")
    expect(quake?.trigger).toContain("Hierophant`s Crook")
    expect(catalog.notProcs.some((name) => name.includes("Reaving Strike"))).toBe(true)
    const spellblade = catalog.rules.find((rule) => rule.name === "Spellblade")
    expect(spellblade?.note).toContain("gem slot 1")
    const blessing = catalog.links.find((link) => link.buff === "Blessing of the Lord Commander")
    expect(blessing?.strikeHeal).toBe(true)
    expect(blessing?.castIsProcFire).toBe(false)

    const text = [
      readFileSync("fixtures/reaving-strike.log", "utf8"),
      "[Sun Dec 13 18:34:20 2026] You hit a goblin for 40 points of magic damage by Earthquake.",
      "[Sun Dec 13 18:34:21 2026] You begin reciting the overchannel invocation.",
      "[Sun Dec 13 18:34:22 2026] Your Earthshaker (Exaltation) feels alive with power."
    ].join("\n")
    const session = withCatalog()
    session.ingest(parseLog(text))
    const procs = session.detail("session").procs
    expect(procs.some((row) => row.name === "Reaving Strike")).toBe(false)
    const hit = procs.find((row) => row.name === "Earthquake")
    expect(hit?.inferred).toBe(true)
    expect(hit?.sourceType).toBe("weapon")
    expect(hit?.trigger).toContain("Hierophant`s Crook")
    expect(procs.find((row) => row.name === "Over Channel")?.sourceType).toBe("invocation")
    expect(procs.find((row) => row.name === "Earthshaker")?.note).toContain("Possibly a focus effect")
    const heal = procs.find((row) => row.name === "Blessing of the Lord Commander")
    expect(heal?.sourceType).toBe("buff")
    expect(heal?.healing).toBeGreaterThan(0)
  })
})

describe("ranks and melee classes", () => {
  it("prefers observed heals cast on you over the rank formula", () => {
    const book = new DurationBook()
    const celestial = book.resolve("Celestial Healing", 5, 24, ranks)
    expect(celestial.seconds).toBe(50)
    expect(celestial.detail).toContain("cast on you")
    expect(book.resolve("Sacred Echo", 5, 6, ranks).seconds).toBe(19)
  })

  it("shows skills for melee classes and an empty buff list for a melee trio", () => {
    const berserker = meleeSummary(spells, "Berserker", 55, new Map())
    expect(berserker?.discsUnverified).toBe(true)
    expect(berserker?.skills.length).toBeGreaterThan(0)
    expect(berserker?.disciplines.some((row) => row.name === "Tendon Slice")).toBe(true)
    expect(meleeSummary(spells, "Wizard", 10, new Map())).toBeNull()
    const strikes = new Map(ranks.roguePoisons.map((row) => [row.poison.toLowerCase(), row.strikes]))
    const rogue = meleeSummary(spells, "Rogue", 20, strikes)
    expect(rogue?.discsUnverified).toBe(false)
    expect(rogue?.poisons.find((row) => row.name === "Blood Siphon Venom")?.strikes).toContain("Blood Siphon Strike")
    const load = recipientLoadout(allBuffs(spells), ["Berserker", "Monk", "Warrior"], 55, null, null)
    expect(load.recommended).toEqual([])
    expect(load.stackingUnknown).toEqual([])
  })

  it("tells a shaman frenzy from a warrior berserk", () => {
    expect(classifyBerserk(["Shaman"], ["Frenzy"])).toEqual({ spell: "Frenzy" })
    expect(classifyBerserk(["Shaman", "Warrior"], [])).toBe("skip")
    expect(classifyBerserk(["Warrior"], [])).toBe("innate")
    expect(classifyBerserk(["Shaman"], ["Frenzy", "Fury"])).toBe("skip")
  })
})
