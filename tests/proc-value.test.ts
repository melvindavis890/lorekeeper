import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { Host } from "../src/main/host"
import { catalogFromJson, readGear } from "../src/shared/exaltations"
import { parseInventory } from "../src/shared/inventory"
import { dpsText, gearProcs, procRates, procValue, resistText, rowForGearProc } from "../src/shared/procValue"

const ROOT = path.join(__dirname, "..")
const DATA = path.join(ROOT, "data")
const LOG = readFileSync(path.join(ROOT, "fixtures", "raid-resists.log"), "utf8")
const INV = readFileSync(path.join(ROOT, "fixtures", "raid-inventory.txt"), "utf8")
const json = (name: string) => JSON.parse(readFileSync(path.join(DATA, name), "utf8"))
const CATALOG = catalogFromJson(json("exaltations.json"))
const RATES = procRates(json("procs.json"))
const gear = (text: string) => gearProcs(readGear(parseInventory(text).items), CATALOG, RATES)

async function run(text: string, use: (host: Host) => void | Promise<void>) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "chron-raid-"))
  mkdirSync(path.join(dir, "Logs"))
  const log = path.join(dir, "Logs", "eqlog_Rahh_freeport.txt")
  writeFileSync(log, text)
  writeFileSync(path.join(dir, "Rahh_freeport-Inventory.txt"), INV)
  const host = new Host({ userData: path.join(dir, "data"), dataDir: DATA, logPath: log, network: false })
  try {
    await host.start()
    await host.whenIdle()
    await use(host)
  } finally {
    host.close()
    rmSync(dir, { recursive: true, force: true })
  }
}

describe("proc value", () => {
  const row = { fires: 10, resists: 4, damage: 600, ppm: 6, bossFires: 5, bossResists: 4, bossDamage: 60 }

  it("counts a resist as zero and splits raid bosses from trash", () => {
    const value = procValue(row)
    expect(value.dps).toBeCloseTo(6)
    expect(value.bossDps).toBeCloseTo(1.2)
    expect(value.trashDps).toBeCloseTo(10.8)
    expect(value.lostDps).toBeCloseTo(4)
    expect(resistText(value.boss)).toBe("80% (4 of 5)")
    expect(resistText(value.trash)).toBe("0% (0 of 5)")
  })

  it("has no boss number without a boss, and no numbers from nothing", () => {
    expect(procValue({ ...row, bossFires: 0, bossResists: 0, bossDamage: 0 }).bossDps).toBeNull()
    expect(procValue({ fires: 0, resists: 0, damage: 0, ppm: 0, bossFires: 0, bossResists: 0, bossDamage: 0 })).toMatchObject({ dps: 0, lostDps: 0, trashDps: null })
    expect(procValue({ ...row, fires: 3, resists: 3, damage: 0 }).lostDps).toBe(0)
    expect(resistText({ fires: 0, resists: 0 })).toBe("—")
    expect([dpsText(null), dpsText(0), dpsText(1.26), dpsText(1234)]).toEqual(["—", "0", "1.3", "1,234"])
  })
})

describe("procs your gear carries", () => {
  it("lists the weapon once, a socketed exaltation, and a spare one", () => {
    const list = gear(INV)
    expect(list.map((proc) => [proc.effect, proc.source, proc.how, proc.on, proc.shared])).toEqual([
      ["Ykesha", "Short Sword of the Ykesha", "own", "Primary", 1],
      ["Ykesha", "Dragon Horn Ykesha", "socketed", "Training Blade +5", 1],
      ["Earthquake", "Earthshaker", "stored", "In bags (General 1)", 0]
    ])
  })

  it("reads the wiki's rate modifiers", () => {
    expect(RATES.size).toBeGreaterThan(3)
    expect([...RATES.values()]).toContain("+50%")
    expect(procRates(null).size).toBe(0)
  })

  it("does not credit you with a pet's proc", () => {
    const rows = [{ name: "Ykesha", ownerKind: "pet" }] as unknown as Parameters<typeof rowForGearProc>[1]
    expect(rowForGearProc({ effect: "Ykesha" }, rows)).toBeNull()
  })
})

describe("a raid boss and trash in one log", () => {
  it("splits resists, and rates procs over combat time", async () => {
    await run(LOG, async (host) => {
      const snap = await host.command({ type: "select-fight", id: "session" })
      const proc = snap.logProcs.find((row) => row.name === "Ykesha" && row.ownerKind === "you")!
      expect(proc).toMatchObject({ fires: 8, resists: 4, damage: 300, bossFires: 4, bossResists: 3, bossDamage: 60 })
      // Two 60 second fights, two minutes apart.
      expect(proc.ppm).toBeCloseTo(4, 1)
      const value = procValue(proc)
      expect(value.dps).toBeCloseTo(300 / 120, 1)
      expect(resistText(value.trash)).toBe("25% (1 of 4)")
      expect(snap.meter.spells.find((row) => row.name === "Venom Bolt")).toEqual({ name: "Venom Bolt", lands: 2, resists: 1, bossLands: 1, bossResists: 1 })
      expect(snap.gearProcs).toHaveLength(3)

      const boss = snap.fights.find((fight) => fight.label.includes("Trakanon"))!
      const one = await host.command({ type: "select-fight", id: boss.id })
      expect(one.meter.procs[0]).toMatchObject({ name: "Ykesha", fires: 4, bossFires: 4 })
      const without = await host.command({ type: "delete-fights", ids: [boss.id] })
      expect(without.logProcs.find((row) => row.name === "Ykesha")).toMatchObject({ fires: 4, bossFires: 0, bossDamage: 0, resists: 1 })
    })
  })

  it("does not count each tick of a proc as another fire", async () => {
    const lines = ["[Mon Dec 21 20:00:00 2026] You slash Trakanon for 100 points of damage."]
    for (let i = 0; i <= 60; i += 6) lines.push(`[Mon Dec 21 20:0${Math.floor(i / 60)}:${String(i % 60).padStart(2, "0")} 2026] Trakanon has taken 38 damage from your Affliction.`)
    await run(`${lines.join("\n")}\n`, (host) => {
      const row = host.snapshot().logProcs.find((proc) => proc.name === "Affliction")!
      expect(row).toMatchObject({ fires: 1, bossFires: 1, hits: 11, bossDamage: 418 })
      expect(row.ppm).toBeCloseTo(1)
      expect(procValue(row).dps).toBeCloseTo(418 / 60, 1)
    })
  })
})
