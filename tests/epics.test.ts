import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { Host } from "../src/main/host"
import { holdingsFor, progressFor, stepReady, type EpicGuide, type EpicItem } from "../src/shared/epics"
import { parseInventory } from "../src/shared/inventory"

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
