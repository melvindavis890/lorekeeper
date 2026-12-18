import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { Host } from "../src/main/host"
import { prefixEpicNote } from "../src/shared/epics"
import { CLASSES } from "../src/shared/spells"
import type { Snapshot } from "../src/shared/view"

const WARRIOR_STEP = ["Unjeweled Dragon Head Hilt", "Diamond", "Jacinth", "Black Sapphire"]
const WIZARD_STEP = ["Blue Crystal Staff"]

function stamp(body: string): string {
  return `[Mon Dec 14 12:00:00 2026] ${body}\n`
}

function inventory(names: string[]): string {
  const rows = names.map((name, index) => `General${index + 1}\t${name}\t${index + 1}\t1\t0`)
  return ["Location\tName\tID\tCount\tSlots", ...rows, ""].join("\n")
}

function readyLines(snap: Snapshot): string[] {
  return snap.alerts.filter((line) => line.startsWith("All items for "))
}

describe("epic class scope", () => {
  it("lists every class, tracks a class that is not active, and alerts only for active classes", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-epics-"))
    const log = path.join(dir, "eqlog_Rahh_freeport.txt")
    writeFileSync(log, stamp("You say, 'ready'"))
    writeFileSync(path.join(dir, "Rahh_freeport-Inventory.txt"), inventory([...WARRIOR_STEP, ...WIZARD_STEP]))
    const host = new Host({ userData: path.join(dir, "user"), dataDir: path.resolve("data"), logPath: log, network: false })
    try {
      await host.start()
      await host.whenIdle()
      const snap = await host.command({ type: "set-classes", classes: ["Warrior", "Monk", "Rogue"] })
      const guideOrder = (JSON.parse(readFileSync("data/epics.json", "utf8")) as { class: string }[]).map((guide) => guide.class)
      const active = ["Warrior", "Monk", "Rogue"]
      expect(snap.classes).toEqual(active)
      expect(snap.epics.classes.map((guide) => guide.className)).toEqual(active)
      expect(snap.epics.classes.some((guide) => guide.className === "Wizard")).toBe(false)
      expect(snap.inventoryCount).toBe(WARRIOR_STEP.length + WIZARD_STEP.length)
      const cached = host.snapshot()
      expect(cached.epics).toBe(snap.epics)

      const all = await host.command({ type: "set-epic-scope", scope: "all" })
      expect(all.epics).not.toBe(snap.epics)
      expect(all.epics.classes.map((guide) => guide.className)).toEqual([
        ...active,
        ...guideOrder.filter((name) => !active.includes(name))
      ])
      expect(new Set(all.epics.classes.map((guide) => guide.className))).toEqual(new Set(CLASSES.map((row) => row.name)))
      expect(host.snapshot().epics).toBe(all.epics)

      const warrior = () => host.snapshot().epics.classes.find((guide) => guide.className === "Warrior")
      const wizard = () => host.snapshot().epics.classes.find((guide) => guide.className === "Wizard")
      expect(warrior()?.steps.find((step) => step.n === 1)).toMatchObject({ ready: true, done: true })
      expect(wizard()?.steps.find((step) => step.n === 3)).toMatchObject({ ready: true, done: true })
      expect(readyLines(host.snapshot())).toEqual([])

      const wizardHeld = await host.command({ type: "toggle-epic", className: "Wizard", step: 3, done: false })
      const wizardStep = wizardHeld.epics.classes.find((guide) => guide.className === "Wizard")?.steps.find((step) => step.n === 3)
      expect(wizardStep).toMatchObject({ ready: true, done: false })
      const afterWizard = host.snapshot()
      expect(readyLines(wizardHeld)).toEqual([])
      expect(readyLines(afterWizard)).toEqual([])

      const warriorHeld = await host.command({ type: "toggle-epic", className: "Warrior", step: 1, done: false })
      expect(warriorHeld.epics.classes.find((guide) => guide.className === "Warrior")?.steps.find((step) => step.n === 1)?.done).toBe(false)
      const afterWarrior = host.snapshot()
      const lines = [...readyLines(warriorHeld), ...readyLines(afterWarrior)]
      expect(lines).toContain("All items for Warrior step 1 are in hand: Jeweled Dragon Head Hilt.")
      expect(lines.some((line) => line.includes("Wizard"))).toBe(false)
      expect(lines.every((line) => /^(All items for )(Warrior|Monk|Rogue) step /.test(line))).toBe(true)

      const wizardDone = await host.command({ type: "toggle-epic", className: "Wizard", step: 3, done: true })
      expect(wizardDone.epics.classes.find((guide) => guide.className === "Wizard")?.steps.find((step) => step.n === 3)?.done).toBe(true)
      expect(readyLines(host.snapshot()).some((line) => line.includes("Wizard"))).toBe(false)

      const mine = await host.command({ type: "set-epic-scope", scope: "mine" })
      expect(mine.epics.classes.map((guide) => guide.className)).toEqual(active)
      expect(mine.epics.classes.find((guide) => guide.className === "Warrior")?.steps.find((step) => step.n === 1)?.done).toBe(false)
      expect(host.snapshot().epics).toBe(mine.epics)
    } finally {
      host.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("names the class on a wiki refresh note", () => {
    expect(prefixEpicNote("Wizard", "The wiki page had no Checklist section. The bundled steps are unchanged.")).toBe(
      "Wizard: The wiki page had no Checklist section. The bundled steps are unchanged."
    )
    expect(prefixEpicNote("Wizard", "Wizard: already named")).toBe("Wizard: already named")
  })
})
