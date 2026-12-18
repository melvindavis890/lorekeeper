import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { Host } from "../src/main/host"

function stamp(body: string, when: string): string {
  return `[${when}] ${body}\n`
}

describe("character switcher", () => {
  it("keeps classes, the level override, and epic checkmarks on each character and re-reads inventory", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-chars-"))
    const rahh = path.join(dir, "eqlog_Rahh_freeport.txt")
    const mira = path.join(dir, "eqlog_Mira_freeport.txt")
    writeFileSync(rahh, stamp("[44 WAR] Rahh (Barbarian) ZONE: East Commonlands (ecommons)", "Mon Dec 14 12:00:00 2026"))
    writeFileSync(mira, stamp("You say, 'mira'", "Mon Dec 14 12:00:00 2026"))
    writeFileSync(path.join(dir, "Rahh_freeport-Inventory.txt"), "Location\tName\tID\tCount\tSlots\nPrimary\tAzure Ring\t1\t1\t0\n")
    writeFileSync(path.join(dir, "Mira_freeport-Inventory.txt"), "Location\tName\tID\tCount\tSlots\nPrimary\tStone Amulet\t2\t1\t0\n")
    const userData = path.join(dir, "user")
    const host = new Host({ userData, dataDir: path.resolve("data"), logPath: rahh, network: false })
    await host.start()
    await host.whenIdle()
    await host.command({ type: "set-classes", classes: ["Warrior", "Monk", "Rogue"] })
    await host.command({ type: "set-level", level: 12 })
    await host.command({ type: "toggle-epic", className: "Warrior", step: 1, done: true })
    const miraSnap = await host.command({ type: "select-log", path: mira })
    expect(miraSnap.character).toBe("Mira")
    expect(miraSnap.classSource).toBe("auto")
    expect(miraSnap.classes[0]).toBe("Shadow Knight")
    expect(miraSnap.levelUsed).toBe(55)
    expect(miraSnap.epics.classes.some((guide) => guide.className === "Warrior")).toBe(false)
    const miraAll = await host.command({ type: "set-epic-scope", scope: "all" })
    expect(miraAll.epics.classes).toHaveLength(16)
    expect(miraAll.epics.classes.find((guide) => guide.className === "Warrior")?.steps.find((step) => step.n === 1)?.done).toBe(false)
    await host.command({ type: "set-epic-scope", scope: "mine" })
    expect(miraSnap.gear?.total).toBe(1)
    expect(miraSnap.inventoryName).toMatch(/Mira_freeport-Inventory/)
    const back = await host.command({ type: "select-log", path: rahh })
    expect(back.character).toBe("Rahh")
    expect(back.classSource).toBe("manual")
    expect(back.classes).toEqual(["Warrior", "Monk", "Rogue"])
    expect(back.levelUsed).toBe(12)
    expect(back.epics.classes.find((guide) => guide.className === "Warrior")?.steps.find((step) => step.n === 1)?.done).toBe(true)
    expect(back.inventoryName).toMatch(/Rahh_freeport-Inventory/)
    await new Promise((resolve) => setTimeout(resolve, 1000))
    host.close()
    const saved = JSON.parse(readFileSync(path.join(userData, "settings.json"), "utf8"))
    expect(saved.characters.rahh_freeport.classes).toEqual(["Warrior", "Monk", "Rogue"])
    expect(saved.characters.rahh_freeport.levelOverride).toBe(12)
    expect(saved.characters.mira_freeport.classSource).toBe("auto")
    expect(saved.characters.mira_freeport.epicDone.Warrior).toBeUndefined()
    rmSync(dir, { recursive: true, force: true })
  })
})
