import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { Host } from "../src/main/host"

let dir = ""
let host: Host
const log = (name: string) => path.join(dir, `eqlog_${name}_testserver.txt`)
const inventory = (name: string) => path.join(dir, `${name}_testserver-Inventory.txt`)
const items = (prefix: string, count: number) =>
  ["Location\tName\tID\tCount\tSlots", ...Array.from({ length: count }, (_, i) => `General${i + 1}\t${prefix} ${i + 1}\t${1000 + i}\t1\t0`), ""].join("\r\n")

interface Inside {
  inventoryItems: { name: string }[]
  inventoryPath: string | null
  gear: unknown
  inventoryText: string | null
  reloadInventory(): Promise<void>
  alerts: string[]
  announced: Set<string>
  epicNote: string | null
}
const inside = () => host as unknown as Inside

beforeEach(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "lk-switch-"))
  const user = path.join(dir, "user")
  mkdirSync(user)
  for (const name of ["Aaa", "Bbb"]) {
    writeFileSync(log(name), "[Sat Jan 02 10:00:00 2027] You have entered East Commonlands.\r\n")
    writeFileSync(inventory(name), items(`${name} item`, 3))
  }
  host = new Host({ userData: user, dataDir: path.resolve("data"), network: false, logPath: log("Aaa") })
  await host.start()
})

afterEach(() => {
  host.close()
  rmSync(dir, { recursive: true, force: true })
})

describe("switching characters", () => {
  it("drops an inventory read that began before the switch", async () => {
    writeFileSync(inventory("Aaa"), items("Aaa item", 400))
    const later = new Date(Date.now() + 5000)
    utimesSync(inventory("Aaa"), later, later)
    const reading = inside().reloadInventory()
    await host.command({ type: "select-log", path: log("Bbb") })
    await reading
    expect(inside().inventoryPath).toBe(inventory("Bbb"))
    expect(inside().inventoryItems.map((item) => item.name)).toEqual(["Bbb item 1", "Bbb item 2", "Bbb item 3"])
    expect(inside().inventoryText).not.toContain("Aaa")
    expect(JSON.stringify(inside().gear)).not.toContain("Aaa")
  })

  it("leaves the last character's notices behind", async () => {
    inside().alerts.unshift("All items for Shaman step 2 are in hand: Aaa only.")
    inside().announced.add("Shaman:2")
    inside().epicNote = "Shaman: Aaa only."
    await host.command({ type: "select-log", path: log("Aaa") })
    expect(host.snapshot().alerts.join()).toContain("Aaa only")
    const next = await host.command({ type: "select-log", path: log("Bbb") })
    expect(next.alerts.join()).not.toContain("Aaa only")
    expect(next.epics.note).toBeNull()
    // The same step coming ready for this character has to be announced again.
    expect(inside().announced.size).toBe(0)
  })
})
