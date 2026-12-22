import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { Host } from "../src/main/host"
import { parseInventory } from "../src/shared/inventory"
import { buildUpgrades, defaultUpgradeState, materialKey, readPieces, readUpgradeState, saveWornSet, splitTier, upgradeTable, type UpgradeState } from "../src/shared/upgrades"

const DATA = path.join(__dirname, "..", "data")
const RAW = JSON.parse(readFileSync(path.join(DATA, "upgrades.json"), "utf8"))
const TABLE = upgradeTable(RAW)!
const TEXT = readFileSync(path.join(__dirname, "..", "fixtures", "upgrade-inventory.txt"), "utf8")
const ITEMS = parseInventory(TEXT).items
const inv = (...rows: [string, string, number?][]) => parseInventory(rows.map(([at, name, count = 1]) => `${at}\t${name}\t1\t${count}\t0`).join("\n")).items
const plan = (state: Partial<UpgradeState> = {}, items = ITEMS) => buildUpgrades(TABLE, items, { ...defaultUpgradeState(), ...state })
const row = (view: ReturnType<typeof plan>, slot: string) => view.rows.find((item) => item.slot === slot)!

describe("the wiki file", () => {
  it("carries its credit and the whole cost table", () => {
    expect(RAW.meta).toMatchObject({ license: "CC BY-SA 4.0" })
    expect(TABLE.next).toEqual([1, 2, 4, 8, 16, 32, 64, 128, 256, 512])
    expect(TABLE.next.reduce((sum, n) => sum + n)).toBe(1023)
    expect(TABLE.materials.filter((item) => item.kind === "mote").map((item) => [item.maxTier, item.points])).toEqual([[0, 1], [1, 1], [2, 2], [3, 4], [4, 5], [5, 6], [6, 7], [7, 8], [8, 9], [9, 10]])
    expect(upgradeTable({})).toBeNull()
  })

  it("needs the motes the wiki's own table lists from +0 to +10", () => {
    const { missingTarget } = plan({}, inv(["Head", "Iron Visor"])).rows[0]
    expect(missingTarget.map((item) => item.count)).toEqual([1, 2, 2, 2, 4, 5, 9, 16, 29, 51])
  })
})

describe("reading the export", () => {
  it("takes worn gear and spare copies, not augments, ammunition, or the key ring", () => {
    const { worn, spare } = readPieces(ITEMS)
    expect(worn.map((piece) => [piece.slot, piece.base, piece.tier])).toEqual([["Primary", "Training Blade", 5], ["Ear", "Copper Hoop", 0], ["Ear 2", "Copper Hoop", 2], ["Head", "Iron Visor", 10], ["Chest", "Iron Tunic", 3]])
    expect(spare.map((piece) => piece.base)).toContain("Training Blade")
    expect(spare.map((piece) => piece.base)).not.toContain("Practice Sword")
  })

  it("counts materials in bags, bank, and shared bank, and not a quest scrap", () => {
    const view = plan()
    expect(view.held.map((item) => [item.name, item.count])).toEqual([["Mote of Infinitesimal Potential", 3], ["Mote of Potential", 2], ["Fragment of Potential", 1], ["Mote of Major Potential", 4]])
    expect(view.advance.count).toBe(1)
    expect(view.beyond.map((item) => item.count)).toEqual([1, 1])
  })

  it("reads names", () => {
    expect(splitTier("Training Blade +5")).toEqual({ base: "Training Blade", tier: 5 })
    expect(splitTier("Crown +")).toEqual({ base: "Crown +", tier: 0 })
    expect(materialKey("Motes of Major Potential")).toBe(materialKey("a Mote of Major Potential"))
  })
})

describe("one item", () => {
  it("uses a mote only up to its tier limit", () => {
    const blade = row(plan(), "Primary")
    // Only the spare +4 blade (16 points) works at +5. Sixteen more is three Greater motes at 6.
    expect(blade).toMatchObject({ nextCost: 32, nextHave: 16, reach: 5, copies: 1, missingNext: [{ name: "Mote of Greater Potential", count: 3 }] })
    const chest = row(plan(), "Chest")
    expect(chest).toMatchObject({ nextCost: 8, nextHave: 8, reach: 5, missingNext: [] })
  })

  it("carries points past a tier", () => {
    // One spare +5 copy is 32 points: +0 to +5 takes 31.
    expect(plan({}, inv(["Head", "Iron Visor"], ["Bank1", "Iron Visor +5"])).rows[0].reach).toBe(5)
    // Four Infinite motes: 40 points, and +5 needs 31 of them.
    expect(plan({}, inv(["Head", "Iron Visor"], ["Bank1", "Mote of Infinite Potential", 4])).rows[0].reach).toBe(5)
  })

  it("takes +10 to +11 with the two raid items and nothing else", () => {
    expect(row(plan({ wornTarget: 11 }), "Head")).toMatchObject({ tier: 10, reach: 11, planTo: 11, spend: [{ name: "Void-Touched Potential", count: 1 }, { name: "Void Fragment of the Beyond", count: 1 }] })
    const poor = plan({ wornTarget: 11 }, inv(["Head", "Iron Visor +10"], ["Bank1", "Void-Touched Potential"], ["Bank2", "Mote of Infinite Potential", 500])).rows[0]
    expect(poor).toMatchObject({ reach: 10, missingNext: [{ name: "Void Fragment of the Beyond", count: 1 }] })
    expect(row(plan(), "Head")).toMatchObject({ reach: 10, missingTarget: [] })
  })
})

describe("the plan for a loadout", () => {
  it("never spends a material twice, and takes the cheapest tiers first", () => {
    const view = plan()
    const spent = new Map<string, number>()
    for (const item of view.rows) for (const { name, count } of item.spend) spent.set(name, (spent.get(name) || 0) + count)
    for (const item of view.held) expect(spent.get(item.name) || 0).toBeLessThanOrEqual(item.count)
    // Both low motes that work only at +0 go before the spare copy.
    expect(row(view, "Ear").spend[0].name).toBe("Mote of Infinitesimal Potential")
    expect(row(view, "Ear").planTo).toBeGreaterThanOrEqual(2)
    expect(view.sets[0]).toMatchObject({ name: "Worn now", items: 5, done: 1 })
    expect(view.sets[0].gains).toBe(view.rows.reduce((sum, item) => sum + item.planTo - item.tier, 0))
  })

  it("counts leftovers toward what is missing", () => {
    // 100 of the 512 points for +9 to +10 are held, so 412 are missing.
    const view = plan({}, inv(["Head", "Iron Visor +9"], ["Bank1", "Mote of Infinite Potential", 10]))
    expect(view.sets[0].missing).toEqual([{ name: "Mote of Infinite Potential", count: 42 }])
    expect(view.sets[0].gains).toBe(0)
  })

  it("leaves out what you leave out", () => {
    const view = plan({ skip: ["training blade", "copper hoop"] })
    expect(row(view, "Ear")).toMatchObject({ skipped: true, planTo: 0, spend: [] })
    expect(view.sets[0].items).toBe(2)
  })

  it("compares a saved loadout with what you wear, and finds its items in the bank", () => {
    let state = saveWornSet(defaultUpgradeState(), " Melee ", ITEMS)
    expect(state.view).toBe("set1")
    expect(saveWornSet(state, "melee", ITEMS).sets).toHaveLength(1)
    state = { ...state, sets: [{ ...state.sets[0], target: 11 }] }
    const moved = inv(["Head", "Iron Visor +10"], ["Bank1", "Training Blade +6"], ["Bank2", "Copper Hoop"])
    const view = buildUpgrades(TABLE, moved, state)
    expect(view.sets.map((set) => [set.name, set.items, set.notFound])).toEqual([["Worn now", 1, 0], ["Melee", 5, 2]])
    expect(row(view, "Primary")).toMatchObject({ tier: 6, found: true, worn: false, copies: 0 })
    expect(row(view, "Chest")).toMatchObject({ tier: 3, found: false, planTo: 3 })
  })

  it("stays quick with a full bank", () => {
    const rows: [string, string, number?][] = Array.from({ length: 23 }, (_, i) => [`Head`, `Thing ${i}`])
    for (const material of TABLE.materials) rows.push(["Bank1", material.name, 1000])
    for (let i = 0; i < 600; i++) rows.push([`Bank${i}`, `Thing ${i % 40} +${i % 10}`])
    const items = inv(...rows)
    const state = saveWornSet(defaultUpgradeState(), "a", items)
    const start = performance.now()
    buildUpgrades(TABLE, items, state)
    expect(performance.now() - start).toBeLessThan(400)
  })
})

it("drops saved state that makes no sense", () => {
  expect(readUpgradeState({ sets: [{ id: 1 }, { id: "a", name: "A", target: 99, items: [{ slot: "Head", name: "X", tier: 1 }, null] }], view: "gone", skip: [1, "x"], wornTarget: "no" })).toEqual({
    sets: [{ id: "a", name: "A", target: 11, items: [{ slot: "Head", name: "X", tier: 1 }] }], view: "worn", skip: ["x"], wornTarget: 10
  })
})

describe("the host", () => {
  const dirs: string[] = []
  const hosts: Host[] = []
  afterEach(() => {
    for (const host of hosts.splice(0)) host.close()
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  })
  async function boot(dir: string) {
    const host = new Host({ userData: path.join(dir, "data"), dataDir: DATA, logPath: path.join(dir, "Logs", "eqlog_Rahh_freeport.txt"), network: false })
    hosts.push(host)
    await host.start()
    await host.whenIdle()
    return host
  }

  it("plans from the export and keeps loadouts over a restart", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "chron-upgrade-"))
    dirs.push(dir)
    mkdirSync(path.join(dir, "Logs"))
    writeFileSync(path.join(dir, "Logs", "eqlog_Rahh_freeport.txt"), "")
    expect((await boot(dir)).snapshot().upgrades.ready).toBe(false)
    writeFileSync(path.join(dir, "Rahh_freeport-Inventory.txt"), TEXT)
    const host = await boot(dir)
    expect(host.snapshot().upgrades).toMatchObject({ ready: true, selected: "worn" })
    await host.command({ type: "upgrade-save", name: "Melee" })
    await host.command({ type: "upgrade-target", id: "set1", target: 11 })
    await host.command({ type: "upgrade-skip", item: "Iron Tunic", on: true })
    host.flushSettings()
    host.close()
    const again = await boot(dir)
    expect(again.snapshot().upgrades).toMatchObject({ selected: "set1", sets: [{ id: "worn", target: 10, items: 4 }, { id: "set1", name: "Melee", target: 11, items: 4 }] })
    const after = await again.command({ type: "upgrade-delete", id: "set1" })
    expect(after.upgrades).toMatchObject({ selected: "worn" })
    expect(after.upgrades.sets).toHaveLength(1)
  })
})
