import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { Host } from "../src/main/host"
import { readFileSync } from "node:fs"
import { epicBundleRevision, guidesFromRefresh, holdingsFor, lootCount, matchItemName, parseWikiChecklist, progressFor, progressWithLoot, rewardInHand, stepReady, type EpicGuide, type EpicItem } from "../src/shared/epics"
import { parseInventory } from "../src/shared/inventory"
import { parseTimestamp } from "../src/shared/text"
import { EPIC_CLASS_REGISTRY, eqlPageUrl, guideFromWikiSources } from "../src/shared/epicWiki"

function need(name: string, count = 1, ambiguous = false): EpicItem {
  return { name, count, ambiguous }
}

const guide: EpicGuide = {
  class: "Necromancer",
  epic_name: "Scythe of the Shadowed Soul",
  final_reward: "Scythe of the Shadowed Soul",
  source_urls: ["https://eqlwiki.com/Necromancer_Epic_Quest"],
  steps: [
    {
      n: 1,
      title: "Reagents",
      npc: "",
      zone: "",
      instructions: "",
      required_items: [need("Flowing Black Robe"), need("Manisi Herb", 25), need("Prepared Regents Box")],
      verified: true,
      source_url: "https://eqlwiki.com/Necromancer_Epic_Quest"
    },
    {
      n: 2,
      title: "Unnamed",
      npc: "",
      zone: "",
      instructions: "",
      required_items: [need("his Head", 1, true)],
      verified: false,
      ambiguous: true,
      source_url: "https://eqlwiki.com/Necromancer_Epic_Quest"
    }
  ]
}

describe("epic inventory matching", () => {
  const file = parseInventory([
    "Location\tName\tID\tCount\tSlots",
    "General1-Slot1\tFlowing Black Robe\t10\t1\t0",
    "General2-Slot3\tflowing black robe\t10\t2\t0",
    "Bank12\tManisi Herb\t11\t20\t0",
    "Bank3\tmanisi herb\t11\t5\t0",
    "SharedBank1\tPrepared Reagents Box\t12\t1\t0",
    "Primary\tGhoulbane\t13\t1\t0"
  ].join("\n"))

  it("sums stacks across bags and bank and ignores case", () => {
    const robe = holdingsFor(need("Flowing Black Robe"), file.items)
    expect(robe.have).toBe(3)
    expect(robe.match).toBe("exact")
    expect(robe.places.some((place) => place.startsWith("In bags"))).toBe(true)
    const herb = holdingsFor(need("Manisi Herb", 25), file.items)
    expect(herb.have).toBe(25)
    expect(herb.places.some((place) => place.startsWith("In bank"))).toBe(true)
    expect(herb.have >= herb.need).toBe(true)
  })

  it("matches a wiki spelling alias and a similar longer name", () => {
    const box = holdingsFor(need("Prepared Regents Box"), file.items)
    expect(box.have).toBe(1)
    expect(box.match).toBe("alias")
    expect(box.places.some((place) => place.startsWith("Shared bank"))).toBe(true)
    const fuzzy = holdingsFor(need("Ghoulbane"), [
      { name: "Ghoulbane of the Night", id: 14, count: 1, location: "Bank1", place: "In bank (Bank 1)" }
    ])
    expect(fuzzy.match).toBe("fuzzy")
    expect(fuzzy.have).toBe(1)
    const twisted = holdingsFor(need("Twisted Symbol of the Apprentice"), file.items)
    expect(twisted.have).toBe(0)
    expect(twisted.match).toBe("none")
    const steps = progressFor(guide, file.items, {}, [])
    expect(steps[0].ready).toBe(true)
    expect(steps[0].items.every((item) => item.have >= item.need)).toBe(true)
    expect(stepReady(steps[1].items)).toBe(false)
  })
})

describe("live loot beside an inventory export", () => {
  const exportedAt = parseTimestamp("Fri Dec 18 18:00:00 2026", 0)
  const pelt = need("Black Dire Pelt")
  const items = [{ name: "Black Dire Pelt", id: 1, count: 1, location: "General1", place: "In bags (General 1)" }]

  it("strips a leading article and adds only loot from after the export", () => {
    expect(matchItemName("Black Dire Pelt", "a Black Dire Pelt")).toBe("exact")
    expect(parseTimestamp("Fri Dec 18 18:00:00 2026", 300)).toBe(Date.UTC(2026, 11, 18, 23, 0, 0))
    expect(parseTimestamp("Fri Dec 18 18:00:00 2026", -120)).toBe(Date.UTC(2026, 11, 18, 16, 0, 0))
    const before = lootCount("Black Dire Pelt", [{ item: "a Black Dire Pelt", count: 1, disposition: "kept", t: exportedAt - 1000 }], exportedAt)
    const after = lootCount("Black Dire Pelt", [{ item: "a Black Dire Pelt", count: 2, disposition: "kept", t: exportedAt + 1000 }], exportedAt)
    expect(before).toBe(0)
    expect(after).toBe(2)
    expect(lootCount("Prepared Reagents", [{ item: "Prepared Regents", count: 4, disposition: "kept" }])).toBe(4)
    expect(lootCount("Prepared Reagents", [{ item: "Prepared Regents", count: 4, disposition: "sold" }])).toBe(0)
    const peltGuide: EpicGuide = {
      ...guide,
      steps: [{ ...guide.steps[0], required_items: [pelt], reward_items: [] }]
    }
    const added = progressWithLoot(peltGuide, items, [{ item: "a Black Dire Pelt", count: 2, disposition: "kept", t: exportedAt + 5000 }], {}, {}, [], exportedAt)
    expect(added[0].items[0].have).toBe(3)
    expect(added[0].items[0].places).toContain("Looted")
  })

  it("ignores exaltation copies and key-ring rows, and checks a step from its reward", () => {
    const mixed = parseInventory([
      "Location\tName\tID\tCount\tSlots",
      "General1\tBlack Dire Pelt\t1\t1\t0",
      "General2\tBlack Dire Pelt (Exaltation)\t2\t1\t0",
      "KeyRing\tBlack Dire Pelt\t3\t1",
      "Augmentation\tBlack Dire Pelt\t4\t1",
      "Equipment\tBlack Dire Pelt\t5\t1",
      "Bank1\tCorrupted Ghoulbane\t6\t1\t0"
    ].join("\n"))
    expect(holdingsFor(need("Black Dire Pelt"), mixed.items).have).toBe(1)
    const rewarded: EpicGuide = {
      ...guide,
      steps: [{
        ...guide.steps[0],
        required_items: [need("Ghoulbane"), need("Decrepit Sheath")],
        reward_items: ["Corrupted Ghoulbane"]
      }]
    }
    const open = progressWithLoot(rewarded, mixed.items, [], {}, {}, [])
    expect(open[0].done).toBe(true)
    expect(open[0].autoReason).toBe("reward")
    expect(rewardInHand(rewarded.steps[0], mixed.items)).toBe(true)
    const held = progressWithLoot(rewarded, mixed.items, [], {}, { "1": true }, [])
    expect(held[0].done).toBe(false)
    expect(held[0].auto).toBe(false)
  })

  it("parses checklist headings from all three heading styles and scopes a refresh to its bundle", () => {
    const sk = readFileSync("data/epic-wiki/Shadow_Knight_Epic_Quest.wiki", "utf8")
    const nec = readFileSync("data/epic-wiki/Necromancer_Epic_Quest.wiki", "utf8")
    const shm = readFileSync("data/epic-wiki/Shaman_Epic_Quest.wiki", "utf8")
    expect(parseWikiChecklist(sk).map((step) => step.title)).toContain("The Letter to Duriek")
    expect(parseWikiChecklist(nec).some((step) => step.title === "Symbol of the Serpent" && step.bullets.length > 0)).toBe(true)
    expect(parseWikiChecklist(shm).length).toBeGreaterThan(10)
    const bundled = [guide]
    const revision = epicBundleRevision(bundled)
    expect(guidesFromRefresh({ bundledRevision: "nope", guides: [{ ...guide, epic_name: "Stale" }] }, bundled)[0].epic_name).toBe(guide.epic_name)
    expect(guidesFromRefresh({ bundledRevision: revision, guides: [{ ...guide, epic_name: "Fresh" }] }, bundled)[0].epic_name).toBe("Fresh")
    expect(guidesFromRefresh([{ ...guide, epic_name: "Old array" }], bundled)[0].epic_name).toBe(guide.epic_name)
  })

  it("rebuilds every class from the cached wiki text", () => {
    const bundled = JSON.parse(readFileSync("data/epics.json", "utf8")) as EpicGuide[]
    expect(bundled.map((row) => row.class).sort()).toEqual(EPIC_CLASS_REGISTRY.map((entry) => entry.class).sort())
    for (const entry of EPIC_CLASS_REGISTRY) {
      const saved = bundled.find((row) => row.class === entry.class)
      expect(saved, entry.class).toBeTruthy()
      const eqlText = readFileSync(`data/epic-wiki/${entry.eqlPage}.wiki`, "utf8")
      let deferredText: string | null = null
      try {
        deferredText = readFileSync(`data/epic-wiki/${entry.eqlPage}.deferred.wiki`, "utf8")
      } catch {
        deferredText = null
      }
      const parsed = guideFromWikiSources({
        className: entry.class,
        pageUrl: eqlPageUrl(entry.eqlPage),
        eqlText,
        fetchedAt: saved!.scraped_at || "",
        deferredText
      })
      expect(parsed.epic_name, entry.class).toBe(saved!.epic_name)
      expect(parsed.steps.length, entry.class).toBeGreaterThan(0)
      expect(parsed.steps.map((step) => step.title), entry.class).toEqual(saved!.steps.map((step) => step.title))
      expect(parsed.steps.map((step) => step.required_items.map((item) => `${item.name}x${item.count}`)), entry.class)
        .toEqual(saved!.steps.map((step) => step.required_items.map((item) => `${item.name}x${item.count}`)))
    }
  })
})

describe("epic checklist persistence", () => {
  it("keeps a checked step on that character across a restart", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-epic-"))
    const log = path.join(dir, "eqlog_Rahh_freeport.txt")
    writeFileSync(log, "[Mon Dec 14 12:00:00 2026] You say, 'rah'\n")
    writeFileSync(path.join(dir, "Rahh_freeport-Inventory.txt"), "Location\tName\tID\tCount\tSlots\nBank1\tFlowing Black Robe\t10\t1\t0\n")
    const userData = path.join(dir, "user")
    const host = new Host({ userData, dataDir: path.resolve("data"), logPath: log, network: false })
    await host.start()
    await host.whenIdle()
    const first = await host.command({ type: "toggle-epic", className: "Necromancer", step: 1, done: true })
    const nec = first.epics.classes.find((row) => row.className === "Necromancer")
    expect(nec?.steps.find((row) => row.n === 1)?.done).toBe(true)
    expect(nec?.sourceUrl).toMatch(/eqlwiki\.com/)
    const shaman = first.epics.classes.find((row) => row.className === "Shaman")
    expect(shaman?.steps.find((row) => row.n === 1)?.done).toBe(false)
    await new Promise((resolve) => setTimeout(resolve, 1100))
    host.close()
    const again = new Host({ userData, dataDir: path.resolve("data"), logPath: log, network: false })
    await again.start()
    await again.whenIdle()
    const snap = again.snapshot()
    expect(snap.epics.classes.find((row) => row.className === "Necromancer")?.steps.find((row) => row.n === 1)?.done).toBe(true)
    expect(snap.epics.classes.find((row) => row.className === "Shaman")?.steps.find((row) => row.n === 1)?.done).toBe(false)
    const saved = JSON.parse(readFileSync(path.join(userData, "settings.json"), "utf8"))
    expect(saved.characters.rahh_freeport.epicDone.Necromancer["1"]).toBe(true)
    again.close()
    rmSync(dir, { recursive: true, force: true })
  })
})
