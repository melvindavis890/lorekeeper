import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { CLASSES } from "../src/shared/spells"
import {
  DEFAULT_SCRAPE_CLASSES,
  EPIC_CLASS_REGISTRY,
  checklistIsThin,
  deferralUrl,
  eqlPageUrl,
  mergeScrapedGuides,
  parseEpicWikitext
} from "../src/shared/epicWiki"
import type { EpicGuide } from "../src/shared/epics"

function guide(page: string, className: string) {
  const wikitext = readFileSync(`data/epic-wiki/${page}.wiki`, "utf8")
  return parseEpicWikitext({
    className,
    pageUrl: eqlPageUrl(page),
    fetchedAt: "2026-12-18T17:50:00.000Z",
    wikitext
  })
}

function step(parsed: EpicGuide, title: string) {
  const found = parsed.steps.find((row) => row.title === title)
  expect(found, title).toBeTruthy()
  return found!
}

function itemNames(parsed: EpicGuide, title: string): string[] {
  return step(parsed, title).required_items.map((item) => item.name)
}

describe("epic wiki parser", () => {
  const shadow = guide("Shadow_Knight_Epic_Quest", "Shadow Knight")
  const necro = guide("Necromancer_Epic_Quest", "Necromancer")
  const shaman = guide("Shaman_Epic_Quest", "Shaman")

  it("reads the EQL checklist and does not invent a Project 1999 source", () => {
    expect(shadow.epic_name).toBe("Innoruuk's Curse")
    expect(necro.epic_name).toBe("Scythe of the Shadowed Soul")
    expect(shaman.epic_name).toBe("Spear of Fate")
    for (const parsed of [shadow, necro, shaman]) {
      expect(parsed.source_urls[0]).toMatch(/^https:\/\/eqlwiki\.com\//)
      expect(parsed.source_urls.join(" ")).not.toMatch(/project1999/)
      expect(parsed.deferred_url).toBeNull()
      expect(parsed.scraped_at).toBe("2026-12-18T17:50:00.000Z")
      expect(parsed.steps.length).toBeGreaterThan(0)
    }
    expect(shaman.eql_notes?.join(" ")).toMatch(/EverQuest Legends/)
    expect(shaman.eql_notes?.join(" ")).toMatch(/EQL/)
  })

  it("keeps Shadow Knight turn-ins and leaves the optional preface optional", () => {
    expect(shadow.steps.map((row) => row.title)).toEqual([
      "The Letter to Duriek",
      "The Dusty Tome",
      "The Corrupted Ghoulbane",
      "The Dark Shroud",
      "Lhranc's Coin"
    ])
    expect(step(shadow, "The Letter to Duriek").optional).toBe(true)
    expect(step(shadow, "The Dusty Tome").optional).toBe(true)
    expect(itemNames(shadow, "The Letter to Duriek")).toEqual([
      "Darkforge Breastplate",
      "Darkforge Greaves",
      "Darkforge Helm",
      "Letter to Duriek"
    ])
    expect(itemNames(shadow, "The Letter to Duriek").join(" ")).not.toMatch(/Platinum/)
    expect(itemNames(shadow, "The Corrupted Ghoulbane")).toEqual(expect.arrayContaining([
      "Ghoulbane",
      "Soul Leech, Dark Sword of Blood",
      "Blade of Abrogation",
      "Drake Spine",
      "Decrepit Hide",
      "Platinum Bar",
      "Enchanted Platinum Bar",
      "Decrepit Sheath"
    ]))
    expect(itemNames(shadow, "The Dark Shroud")).not.toContain("in.")
    expect(shadow.checklist_notes?.some((note) => /====/.test(note))).toBe(false)
    expect(shadow.checklist_notes?.some((note) => /not required/i.test(note))).toBe(true)
    expect(step(shadow, "The Corrupted Ghoulbane").reward_items).toContain("Corrupted Ghoulbane")
    expect(step(shadow, "Lhranc's Coin").reward_items).toContain("Innoruuk's Curse")
  })

  it("flags the unnamed necromancer head and keeps the linked reagents", () => {
    const head = step(necro, "Symbol of the Apprentice")
    expect(head.ambiguous).toBe(true)
    expect(head.required_items.map((item) => item.name)).toContain("his Head")
    expect(head.required_items.some((item) => /Sir Edwin Motte's Head/.test(item.name))).toBe(false)
    expect(itemNames(necro, "Symbol of the Serpent")).toEqual(expect.arrayContaining([
      "Flowing Black Robe",
      "Rolling Stone Moss",
      "Twisted Symbol of the Apprentice"
    ]))
    expect(step(necro, "Symbol of the Serpent").reward_items).toContain("Symbol of the Serpent")
    expect(itemNames(necro, "Symbol of Testing")).toEqual(expect.arrayContaining(["Manisi Herb", "Refined Mainsi Herb"]))
    expect(step(necro, "Symbol of Testing").notes).toMatch(/Mainsi/)
    expect(step(necro, "Symbol of Testing").notes).toMatch(/Manisi/)
    expect(step(necro, "Gzallk in a Box").notes).toMatch(/Regents/)
    const reagents = step(necro, "Gzallk in a Box")
    expect(itemNames(necro, "Gzallk in a Box")).toEqual(expect.arrayContaining([
      "Cloak of Spiroc Feathers",
      "Black Silk Cape",
      "Wind Rune Neza",
      "Eye of Innoruuk",
      "Slime Blood of Cazic Thule"
    ]))
    expect(reagents.required_items.find((item) => item.name === "Wind Rune Neza")?.count).toBe(1)
    expect(reagents.required_items.find((item) => item.name === "Journal")?.ambiguous).toBe(true)
    expect(step(necro, "Scythe of the Shadowed Soul").reward_items).toContain("Scythe of the Shadowed Soul")
  })

  it("names the shaman reports from the same page and leaves the three books unnamed", () => {
    expect(itemNames(shaman, "Collect 6 reports from the City of Mist for booklet")).toEqual([
      "Personal Diary Page",
      "Crier's Scroll",
      "Merchant's Letter",
      "Written Announcement",
      "Priest's Diary Page",
      "Student's Log"
    ])
    const books = shaman.steps.find((row) => /3 books/.test(row.bullets?.join(" ") || row.title))
    expect(books?.required_items.map((item) => item.name)).toContain("3x books")
    expect(books?.required_items.find((item) => item.name === "3x books")?.ambiguous).toBe(true)
    expect(books?.required_items.some((item) => item.name === "Historic Article")).toBe(false)
    const ring = shaman.steps.find((row) => row.required_items.some((item) => /ring/i.test(item.name)))
    expect(ring?.required_items.some((item) => item.name === "Engraved Ring" && !item.ambiguous)).toBe(true)
    expect(shaman.steps.some((row) => row.required_items.some((item) => item.name === "Neh`Ashiir's Diary" && !item.ambiguous))).toBe(true)
    const scale = shaman.steps.find((row) => /Take Scale/.test(row.title) || /Take Scale/.test(row.bullets?.join(" ") || ""))
    expect(scale?.required_items.some((item) => item.name === "Iksar Scale")).toBe(true)
    expect(scale?.required_items.some((item) => item.name === "Icon of the High Scale")).toBe(false)
    expect(shaman.steps.some((row) => row.required_items.some((item) => item.name === "Child's Tear"))).toBe(true)
    expect(shaman.steps.some((row) => row.required_items.some((item) => item.name === "Iksar Scale"))).toBe(true)
    expect(shaman.steps.some((row) => row.required_items.some((item) => item.name === "Tiny Gem"))).toBe(true)
  })

  it("follows a Project 1999 link only when the checklist is a pointer", () => {
    const thin = "== Checklist ==\nSee the Project 1999 wiki: https://wiki.project1999.com/Paladin_Epic\n"
    expect(deferralUrl(thin)).toBe("https://wiki.project1999.com/Paladin_Epic")
    expect(checklistIsThin(thin)).toBe(true)
    const parsed = parseEpicWikitext({
      className: "Paladin",
      pageUrl: "https://wiki.project1999.com/Paladin_Epic",
      fetchedAt: "2026-12-18T00:00:00.000Z",
      wikitext: thin,
      deferredUrl: "https://wiki.project1999.com/Paladin_Epic"
    })
    expect(parsed.steps).toEqual([])
    expect(parsed.deferred_url).toBe("https://wiki.project1999.com/Paladin_Epic")
    const full = "== Checklist ==\n* Kill [[A rat]] and loot [[A Bone]]\n* Give [[A Bone]] to [[A guard]]\n* Buy [[A torch]]\n"
    expect(checklistIsThin(full)).toBe(false)
    expect(deferralUrl("No outside wiki here.")).toBeNull()
  })

  it("registers every class and merges a scrape without dropping the others", () => {
    expect(EPIC_CLASS_REGISTRY.map((entry) => entry.class).sort()).toEqual(CLASSES.map((row) => row.name).sort())
    expect(DEFAULT_SCRAPE_CLASSES).toEqual(["Shadow Knight", "Necromancer", "Shaman"])
    for (const name of ["Paladin", "Monk", "Enchanter"]) {
      expect(EPIC_CLASS_REGISTRY.some((entry) => entry.class === name)).toBe(true)
    }
    const existing = [
      { class: "Bard", epic_name: "Keep", final_reward: "Keep", source_urls: [], steps: [] },
      { class: "Shaman", epic_name: "Old", final_reward: "Old", source_urls: [], steps: [] }
    ] as EpicGuide[]
    const merged = mergeScrapedGuides(existing, [shaman])
    expect(merged.find((row) => row.class === "Bard")?.epic_name).toBe("Keep")
    expect(merged.find((row) => row.class === "Shaman")?.epic_name).toBe("Spear of Fate")
  })
})
