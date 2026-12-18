import { mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { Host } from "../src/main/host"
import {
  exportOnLogClock,
  holdingsFor,
  lootCount,
  matchItemName,
  progressFor,
  progressWithLoot,
  stepReady,
  type EpicGuide,
  type EpicItem
} from "../src/shared/epics"
import { parseInventory, type InventoryItem } from "../src/shared/inventory"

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

describe("epic loot and inventory edge cases", () => {
  const pelt: EpicGuide = {
    class: "Shaman",
    epic_name: "Spear of Fate",
    final_reward: "Spear of Fate",
    source_urls: [],
    steps: [
      { n: 1, title: "Pelts", npc: "", zone: "", instructions: "", required_items: [need("Black Dire Pelt", 2)], verified: true, source_url: "" },
      {
        n: 2,
        title: "Boots",
        npc: "",
        zone: "",
        instructions: "",
        required_items: [need("Black Dire Pelt"), need("pelt", 1, true)],
        reward_items: ["Black Fur Boots"],
        verified: false,
        source_url: ""
      }
    ]
  }
  const bank = (name: string, count = 1, location = "Bank3"): InventoryItem => ({ name, id: 1, count, location, place: "In bank" })

  it("matches loot lines that keep the article", () => {
    expect(matchItemName("Black Dire Pelt", "a Black Dire Pelt")).toBe("exact")
    expect(matchItemName("Engraved Ring", "an Engraved Ring")).toBe("exact")
    expect(lootCount("Black Dire Pelt", [{ item: "a Black Dire Pelt", count: 1, disposition: "kept" }])).toBe(1)
  })

  it("ignores case, quote marks, and backticks", () => {
    expect(matchItemName("Neh`Ashiir's Diary", "neh'ashiir’s diary")).toBe("exact")
    expect(matchItemName("Marr's Promise", "MARR’S PROMISE")).toBe("exact")
    expect(matchItemName("Refined Mainsi Herb", "Refined Manisi Herb")).toBe("alias")
  })

  it("adds a drop looted after the export to copies already in the bank", () => {
    const exportAt = Date.UTC(2026, 11, 14, 11, 0, 0)
    const after = [{ item: "a Black Dire Pelt", count: 1, disposition: "kept" as const, t: exportAt + 60_000 }]
    const rows = progressWithLoot(pelt, [bank("Black Dire Pelt")], after, {}, {}, [], exportAt)
    expect(rows[0].items[0].have).toBe(2)
    expect(rows[0].items[0].places).toContain("Looted")
    expect(rows[0].done).toBe(true)
    const before = [{ item: "a Black Dire Pelt", count: 1, disposition: "kept" as const, t: exportAt - 60_000 }]
    const stale = progressWithLoot(pelt, [bank("Black Dire Pelt")], before, {}, {}, [], exportAt)
    expect(stale[0].items[0].have).toBe(1)
    expect(stale[0].done).toBe(false)
    const sold = progressWithLoot(pelt, [bank("Black Dire Pelt")], [{ ...after[0], disposition: "sold" as const }], {}, {}, [], exportAt)
    expect(sold[0].items[0].have).toBe(1)
  })

  it("does not double count when no export time is known", () => {
    const rows = progressWithLoot(pelt, [bank("Black Dire Pelt")], [{ item: "Black Dire Pelt", count: 1, disposition: "kept" }], {}, {}, [])
    expect(rows[0].items[0].have).toBe(1)
  })

  it("counts worn, bag, and bank stacks but not exaltation copies or key ring rows", () => {
    const file = parseInventory([
      "Location\tName\tID\tCount\tSlots",
      "Secondary\tBlack Dire Pelt\t5\t1\t0",
      "Secondary-Slot7\tBlack Dire Pelt (Exaltation)\t5\t1\t0",
      "General 2-Slot4\tBlack Dire Pelt\t5\t3\t0",
      "Bank7\tblack dire pelt\t5\t2\t0",
      "KeyRing\tName\tID",
      "Equipment\tBlack Dire Pelt\t5",
      "Augmentation\tBlack Dire Pelt (Exaltation)\t5"
    ].join("\n"))
    const hold = holdingsFor(need("Black Dire Pelt", 2), file.items)
    expect(hold.have).toBe(6)
    expect(hold.places.some((place) => place.startsWith("Worn"))).toBe(true)
    expect(hold.places.some((place) => place.startsWith("In bags"))).toBe(true)
    expect(hold.places.some((place) => place.startsWith("In bank"))).toBe(true)
    expect(hold.places.some((place) => /Equipment|Augmentation/.test(place))).toBe(false)
  })

  it("keeps an unnamed wiki item from ticking a step, but a reward in inventory still does", () => {
    const items = progressWithLoot(pelt, [bank("Black Dire Pelt", 5)], [], {}, {}, [])
    expect(items[1].ready).toBe(false)
    expect(items[1].done).toBe(false)
    const reward = progressWithLoot(pelt, [{ name: "Black Fur Boots", id: 9, count: 1, location: "Feet", place: "Worn (Feet)" }], [], {}, {}, [])
    expect(reward[1].ready).toBe(false)
    expect(reward[1].rewardHeld).toBe(true)
    expect(reward[1].auto).toBe(true)
    expect(reward[1].done).toBe(true)
    const heldOff = progressWithLoot(pelt, [{ name: "Black Fur Boots", id: 9, count: 1, location: "Feet", place: "Worn (Feet)" }], [], {}, { "2": true }, [])
    expect(heldOff[1].done).toBe(false)
    const keyring = progressWithLoot(pelt, [{ name: "Black Fur Boots", id: 9, count: 1, location: "Equipment", place: "Equipment" }], [], {}, {}, [])
    expect(keyring[1].done).toBe(false)
  })

  it("puts the export file time on the log clock", () => {
    const mtime = Date.UTC(2026, 11, 14, 19, 0, 0)
    expect(exportOnLogClock(mtime, 480)).toBe(Date.UTC(2026, 11, 14, 11, 0, 0))
    expect(exportOnLogClock(null)).toBeNull()
  })
})

describe("epic hold-off across characters and restarts", () => {
  it("keeps an unchecked inventory step held off per character and picks up loot after the export", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-epic-hold-"))
    const rahh = path.join(dir, "eqlog_Rahh_freeport.txt")
    const mira = path.join(dir, "eqlog_Mira_freeport.txt")
    writeFileSync(rahh, [
      "[Mon Dec 14 10:00:00 2026] --You have looted a Black Dire Pelt from Black Dire's corpse.--",
      "[Mon Dec 14 12:00:00 2026] --You have looted a Marr's Promise from Tabien the Goodly's corpse.--",
      ""
    ].join("\n"))
    writeFileSync(mira, "[Mon Dec 14 12:00:00 2026] You say, 'mira'\n")
    const rahhInv = path.join(dir, "Rahh_freeport-Inventory.txt")
    writeFileSync(rahhInv, "Location\tName\tID\tCount\tSlots\nBank1\tTiny Gem\t1\t1\t0\nBank2\tEnvy\t2\t1\t0\nGeneral 1-Slot2\tWoe\t3\t1\t0\n")
    const exportAt = new Date(2026, 11, 14, 11, 0, 0)
    utimesSync(rahhInv, exportAt, exportAt)
    writeFileSync(path.join(dir, "Mira_freeport-Inventory.txt"), "Location\tName\tID\tCount\tSlots\nBank1\tStone Amulet\t2\t1\t0\n")
    const userData = path.join(dir, "user")
    const shamanStep = (snap: Awaited<ReturnType<Host["command"]>>, n: number) =>
      snap.epics.classes.find((row) => row.className === "Shaman")?.steps.find((row) => row.n === n)
    const host = new Host({ userData, dataDir: path.resolve("data"), logPath: rahh, network: false })
    await host.start()
    await host.whenIdle()
    const first = host.snapshot()
    expect(shamanStep(first, 2)?.auto).toBe(true)
    expect(shamanStep(first, 1)?.rewardHeld).toBe(true)
    expect(shamanStep(first, 6)?.done).toBe(true)
    expect(shamanStep(first, 6)?.items.find((item) => item.name === "Marr's Promise")?.places).toContain("Looted")
    expect(shamanStep(first, 9)?.done).toBe(false)
    const off = await host.command({ type: "toggle-epic", className: "Shaman", step: 2, done: false })
    expect(shamanStep(off, 2)?.done).toBe(false)
    expect(shamanStep(off, 2)?.ready).toBe(true)
    const miraSnap = await host.command({ type: "select-log", path: mira })
    expect(shamanStep(miraSnap, 2)?.done).toBe(false)
    expect(shamanStep(miraSnap, 2)?.items[0].have).toBe(0)
    const back = await host.command({ type: "select-log", path: rahh })
    expect(shamanStep(back, 2)?.done).toBe(false)
    expect(shamanStep(back, 2)?.ready).toBe(true)
    await new Promise((resolve) => setTimeout(resolve, 1100))
    host.close()
    const again = new Host({ userData, dataDir: path.resolve("data"), logPath: rahh, network: false })
    await again.start()
    await again.whenIdle()
    expect(shamanStep(again.snapshot(), 2)?.done).toBe(false)
    const on = await again.command({ type: "toggle-epic", className: "Shaman", step: 2, done: true })
    expect(shamanStep(on, 2)?.done).toBe(true)
    await new Promise((resolve) => setTimeout(resolve, 1100))
    again.close()
    const saved = JSON.parse(readFileSync(path.join(userData, "settings.json"), "utf8"))
    expect(saved.characters.rahh_freeport.epicHoldOff.Shaman["2"]).toBeUndefined()
    expect(saved.characters.rahh_freeport.epicDone.Shaman["2"]).toBe(true)
    expect(saved.characters.mira_freeport.epicHoldOff.Shaman).toBeUndefined()
    rmSync(dir, { recursive: true, force: true })
  })
})
