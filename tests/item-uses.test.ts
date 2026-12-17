import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { Host } from "../src/main/host"
import { ItemUseBook } from "../src/shared/itemUses"

describe("item uses", () => {
  it("does not read the file until load, then matches the wiki name and a leading article", () => {
    const book = new ItemUseBook()
    expect(book.loaded).toBe(false)
    expect(book.lookup("Bone Chips").missing).toBe(true)
    book.loadJson({
      items: [
        {
          name: "Bone Chips",
          wiki_url: "https://eqlwiki.com/Bone_Chips",
          quest_uses: [{ quest: "Cures", quest_url: "https://eqlwiki.com/Cures", quest_giver: ["Mystic Dovan"], start_zone: "North Karana", role: "mentioned_on_quest_page" }],
          tradeskill_uses: [{ skill: "Brewing", role: "ingredient", product: "Legion Lager", trivial: "36", source: "https://eqlwiki.com/Skill_Brewing" }]
        }
      ]
    })
    const note = book.lookup("a Bone Chips")
    expect(note.missing).toBe(false)
    expect(note.name).toBe("Bone Chips")
    expect(note.wikiUrl).toBe("https://eqlwiki.com/Bone_Chips")
    expect(note.quests[0]).toMatchObject({ quest: "Cures", npc: "Mystic Dovan", zone: "North Karana", role: "Mentioned on the quest page" })
    expect(note.recipes[0]).toMatchObject({ skill: "Brewing", product: "Legion Lager", trivial: "36" })
  })

  it("indexes the researched file and answers from the host on demand", async () => {
    const book = new ItemUseBook()
    book.loadJson(JSON.parse(readFileSync("data/item_uses.json", "utf8")))
    expect(book.size).toBe(3668)
    const raw = JSON.parse(readFileSync("data/item_uses.json", "utf8")) as { items: { name: string; item_ids?: string[] }[] }
    const pipe = raw.items.find((item) => item.name === "A Metal Pipe")
    expect(pipe?.item_ids).toEqual(["12979", "12980"])
    expect(book.lookup("A Metal Pipe").missing).toBe(false)
    const mask = book.lookup("Light Woolen Mask")
    expect(mask.wikiUrl).toBe("https://eqlwiki.com/Light_Woolen_Mask")
    expect(mask.quests.some((quest) => quest.quest.includes("Bard"))).toBe(true)
    expect(book.lookup("Not A Real Item XYZ").missing).toBe(true)

    const dir = mkdtempSync(path.join(tmpdir(), "lk-items-"))
    const log = path.join(dir, "eqlog_Rahh_freeport.txt")
    writeFileSync(log, "[Mon Dec 14 12:00:00 2026] You say, 'ready'\n")
    const host = new Host({ userData: path.join(dir, "user"), dataDir: path.resolve("data"), logPath: log, network: false })
    await host.start()
    await host.whenIdle()
    expect(host.snapshot().itemNote).toBeNull()
    const next = await host.command({ type: "lookup-item", name: "A Giant Blood Sac" })
    expect(next.itemNote?.name).toBe("A Giant Blood Sac")
    expect(next.itemNote?.quests.length).toBeGreaterThan(0)
    expect(next.itemNote?.recipes.some((recipe) => recipe.product === "Legion Lager")).toBe(true)
    expect(next.itemNote?.wikiUrl).toContain("eqlwiki.com")
    host.close()
    rmSync(dir, { recursive: true, force: true })
  })
})
