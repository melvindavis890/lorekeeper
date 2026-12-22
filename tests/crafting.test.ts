import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { Host } from "../src/main/host"
import { buildCrafting, CRAFT_CAP, looseItems, recipeBook } from "../src/shared/crafting"
import { parseInventory } from "../src/shared/inventory"

const DATA = path.join(__dirname, "..", "data")
const RAW = JSON.parse(readFileSync(path.join(DATA, "recipes.json"), "utf8"))
const BOOK = recipeBook(RAW)
const TEXT = readFileSync(path.join(__dirname, "..", "fixtures", "craft-inventory.txt"), "utf8")
const inv = (...rows: [string, string, number?][]) => parseInventory(rows.map(([at, name, count = 1]) => `${at}\t${name}\t1\t${count}\t0`).join("\n")).items

const part = (any: string | string[], count = 1, more = {}) => ({ any: [any].flat(), count, ...more })
const small = (recipes: object[], items = {}) => recipeBook({ recipes: recipes.map((row) => ({ product: "Pie", skill: "Baking", trivial: 10, yields: 1, in: ["Oven"], ...row })), items })

describe("the wiki recipes", () => {
  it("carry their credit and read cleanly", () => {
    expect(RAW.meta).toMatchObject({ license: "CC BY-SA 4.0" })
    expect(BOOK.recipes.length).toBeGreaterThan(2000)
    for (const recipe of BOOK.recipes) {
      expect(recipe.yields).toBeGreaterThan(0)
      expect(recipe.parts.length).toBeLessThanOrEqual(10)
      for (const row of recipe.parts) expect(row.any.length && row.count > 0 && row.any.every((name) => name && !/[[\]{}|]/.test(name)), recipe.product).toBeTruthy()
    }
  })

  it("keep every choice and every unlinked component", () => {
    const find = (name: string) => BOOK.recipes.find((recipe) => recipe.product === name)!
    expect(find("Ale")).toMatchObject({ skill: "Brewing", trivial: 68, yields: 3, in: ["Brew Barrel"] })
    expect(find("Unfired Lined Poison Vial").parts.find((row) => row.any.includes("Zombie Skin"))!.any).not.toContain("Low Quality Cat Pelt")
    expect(find("Clump of Dough").parts.at(-1)!.any).toContain("Griffon Eggs")
    expect(find("Fading Soul Orb").parts[0].any).toEqual(["Any Fading Shadow Weapon"])
    expect(BOOK.tools.has("smithy hammer")).toBe(true)
  })
})

describe("your bags", () => {
  it("offers loose items only", () => {
    const held = looseItems(parseInventory(TEXT).items)
    expect([held.has("mortar and pestle"), held.has("iron visor"), held.has("frosting")]).toEqual([false, false, false])
    expect([...held.get("lactera")!.places]).toEqual(["Tradeskill depot"])
  })

  it("sorts recipes into craftable and one away", () => {
    const view = buildCrafting(BOOK, parseInventory(TEXT).items)
    expect(view.now.map((row) => [row.product, row.times])).toEqual([["Ale", 1]])
    const beer = view.away.find((row) => row.product === "Batwing Crunchies")!
    expect(beer.missing).toMatchObject({ name: "Frosting", short: 1 })
    expect(beer.missing!.sold.length).toBeGreaterThan(0)
    expect(view.away.every((row) => row.missing && row.times === 0)).toBe(true)
    expect(view.away.find((row) => row.product === "Mechanized Lockpicks")!.warnings[0]).toMatch(/can be attuned/)
  })

  it("counts combines by the scarcest component, and never by a tool", () => {
    const book = small([{ parts: [part("Apple", 2), part("Flour"), part("Rolling Pin", 1, { kept: "always" })] }])
    const items = inv(["General 1-Slot1", "Apple", 7], ["Bank1", "Flour", 9], ["General 1-Slot2", "Rolling Pin"])
    expect(buildCrafting(book, items).now[0].times).toBe(3)
  })

  it("adds stacks together, and says how many are short", () => {
    const book = small([{ parts: [part("Apple", 5), part("Flour")] }], { Apple: { drops: ["a tree (Qeynos)"], drops_total: 6, no_trade: true, url: "https://evil.example/x" } })
    const items = inv(["General 1-Slot1", "Apple", 1], ["Bank2-Slot3", "Apple", 2], ["Bank1", "Flour"])
    expect(buildCrafting(book, items).away[0].missing).toMatchObject({ name: "Apple", short: 2, moreDrops: 5, noTrade: true, url: null })
  })

  it("does not use one item for two parts", () => {
    const book = small([{ parts: [part(["Trout", "Bass"]), part("Trout")] }])
    expect(buildCrafting(book, inv(["Bank1", "Trout"])).now).toEqual([])
    expect(buildCrafting(book, inv(["Bank1", "Trout"], ["Bank2", "Bass"])).now).toHaveLength(1)
  })

  it("leaves out recipes two short, ones you hold nothing for, and later eras", () => {
    const tool = part("Pan", 1, { kept: "always" })
    const book = small([{ parts: [part("Apple"), part("Flour"), part("Salt")] }, { product: "Tart", parts: [part("Jam"), tool] }, { product: "Ice", era: "Velious", parts: [part("Apple")] }])
    const view = buildCrafting(book, inv(["Bank1", "Apple"], ["Bank2", "Pan"]))
    expect([view.nowTotal, view.awayTotal]).toEqual([0, 0])
  })

  it("says when you can make the missing part", () => {
    const book = small([{ parts: [part("Dough"), part("Apple")] }, { product: "Dough", parts: [part("Flour")] }])
    const view = buildCrafting(book, inv(["Bank1", "Apple"], ["Bank2", "Flour"]))
    expect(view.away[0].missing).toMatchObject({ name: "Dough", craftable: true })
  })

  it("warns about No Trade and attunable items", () => {
    const book = small([{ parts: [part("Rusty Axe"), part("Relic")] }], { "Rusty Axe": { attunable: true }, Relic: { no_trade: true }, Pie: { no_trade: true } })
    const { warnings } = buildCrafting(book, inv(["Bank1", "Rusty Axe"], ["Bank2", "Relic"])).now[0]
    expect(warnings).toHaveLength(3)
    expect(warnings.join(" ")).toMatch(/Pie is No Trade.*Rusty Axe can be attuned.*Relic is No Trade/)
  })

  it("stays quick and bounded when you own everything", () => {
    const items = inv(...Object.keys(RAW.items).map((name, i): [string, string, number] => [`Bank${i}`, name, 20]))
    const start = performance.now()
    const view = buildCrafting(BOOK, items)
    expect(performance.now() - start).toBeLessThan(1000)
    expect(view.now).toHaveLength(CRAFT_CAP)
    expect(view.nowTotal).toBeGreaterThan(1500)
    expect(new Set(view.now.map((row) => row.id)).size).toBe(CRAFT_CAP)
  })
})

it("the host reads the export, and shows nothing without one", async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "chron-craft-"))
  mkdirSync(path.join(dir, "Logs"))
  const logPath = path.join(dir, "Logs", "eqlog_Rahh_freeport.txt")
  writeFileSync(logPath, "")
  const boot = async (name: string) => {
    const host = new Host({ userData: path.join(dir, name), dataDir: DATA, logPath, network: false })
    try {
      await host.start()
      await host.whenIdle()
      return host.snapshot().crafting
    } finally {
      host.close()
    }
  }
  try {
    expect((await boot("a")).ready).toBe(false)
    writeFileSync(path.join(dir, "Rahh_freeport-Inventory.txt"), TEXT)
    expect((await boot("b")).now.map((row) => row.product)).toEqual(["Ale"])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
