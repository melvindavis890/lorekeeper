import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { aaTemplatesFromJson, configureAaTemplates } from "../src/shared/aa"
import { Session } from "../src/shared/fold"
import { parseInventory } from "../src/shared/inventory"
import { layoutInventory } from "../src/shared/inventoryLayout"
import { Host } from "../src/main/host"
import { parseLine } from "../src/shared/parse"
import {
  buildEquipIndex,
  buildGearBoard,
  currencyKind,
  holdingPlace,
  localDay,
  logDay,
  matchesQuery,
  ownedCurrencies,
  ProgressionBook,
  sortProgressRows,
  type ProgressRow
} from "../src/shared/progression"

function at(body: string, stamp: string) {
  const ev = parseLine(`[${stamp}] ${body}`)
  if (!ev) throw new Error(`did not parse: ${body}`)
  return ev
}

function feed(book: ProgressionBook, rows: [string, string][]) {
  for (const [stamp, body] of rows) book.note(at(body, stamp))
}

const DAY = "Fri Dec 18 21:00:00 2026"

describe("progress log lines", () => {
  it("parses solo, party, and raid experience, including a trailing percent", () => {
    expect(at("You gain experience!!", DAY)).toMatchObject({ kind: "xp", party: false, raid: false, pct: undefined })
    expect(at("You gain party experience!!", DAY)).toMatchObject({ kind: "xp", party: true, raid: false })
    expect(at("You gain raid experience!!", DAY)).toMatchObject({ kind: "xp", party: false, raid: true })
    expect(at("You gain experience! (4%)", DAY)).toMatchObject({ kind: "xp", party: false, pct: 4 })
    expect(at("You gain party experience! (1.5%)", DAY)).toMatchObject({ kind: "xp", party: true, pct: 1.5 })
    expect(at("You have lost experience.", DAY)).toMatchObject({ kind: "xp", lost: true })
    expect(at("You have gained a level! Welcome to level 12!", DAY)).toMatchObject({ kind: "level", level: 12 })
    expect(at("You have lost a level! You are now level 11!", DAY)).toMatchObject({ kind: "level-down", level: 11 })
    expect(at("You have become better at Jewelry Making! (125)", DAY)).toMatchObject({ kind: "skill", skill: "Jewelry Making", level: 125 })
    expect(at("You have become better at Make Poison! (20)", DAY)).toMatchObject({ kind: "skill", skill: "Make Poison", level: 20 })
    expect(at("You gained reward experience from a quest!", DAY)).toMatchObject({ kind: "xp", reward: "a quest" })
  })

  it("does not treat a death level loss as reincarnation", () => {
    const session = new Session("Rahh", [])
    session.ingest([
      at("You have gained a level! Welcome to level 10!", "Fri Dec 18 10:00:00 2026"),
      at("You have lost a level! You are now level 9!", "Fri Dec 18 10:05:00 2026")
    ])
    expect(session.level).toBe(9)
    expect(session.reincarnated).toBe(false)
  })
})

describe("progress totals", () => {
  it("buckets XP, AA, levels, and active time by day and zone", () => {
    const book = new ProgressionBook("Rahh")
    feed(book, [
      ["Fri Dec 18 21:00:00 2026", "You have entered Cabilis."],
      ["Fri Dec 18 21:01:00 2026", "You gain experience!!"],
      ["Fri Dec 18 21:01:30 2026", "You gain party experience!!"],
      ["Fri Dec 18 21:02:00 2026", "You gain raid experience!!"],
      ["Fri Dec 18 21:02:30 2026", "You gain experience! (4%)"],
      ["Fri Dec 18 21:03:00 2026", "You have gained an ability point! You now have 3 ability points."],
      ["Fri Dec 18 21:03:10 2026", "You have gained 2 ability point(s)! You now have 5 ability point(s)."],
      ["Fri Dec 18 21:03:20 2026", "You have gained a level! Welcome to level 12!"],
      ["Fri Dec 18 21:03:30 2026", "You have lost experience."],
      ["Fri Dec 18 21:03:40 2026", "You have lost a level! You are now level 11!"],
      ["Fri Dec 18 21:03:50 2026", "You gained reward experience from a quest!"],
      ["Fri Dec 18 21:04:00 2026", "You have entered The Field of Bone."],
      ["Fri Dec 18 21:05:00 2026", "You gain experience! (2%)"]
    ])
    book.sealLeading()
    const view = book.view(emptyInput("2026-12-18"))
    expect(view.all).toMatchObject({ xpEvents: 5, xpPct: 6, xpLosses: 1, aa: 3, levelUps: 1, levelDowns: 1, activeMs: 300_000 })
    expect(view.today).toEqual(view.all)
    expect(view.session.xpEvents).toBe(5)
    const cabilis = view.zones.find((row) => row.label === "Cabilis")
    const field = view.zones.find((row) => row.label === "The Field of Bone")
    expect(cabilis).toMatchObject({ xpEvents: 4, xpPct: 4, aa: 3, levelUps: 1, levelDowns: 1, activeMs: 240_000 })
    expect(field).toMatchObject({ xpEvents: 1, xpPct: 2, activeMs: 60_000 })
    expect(view.days.map((row) => row.label)).toEqual(["2026-12-18"])
    const again = book.view(emptyInput("2026-12-18"))
    expect(again).toBe(view)
  })

  it("starts a new session after 30 minutes and keeps the earlier lines in the full total", () => {
    const book = new ProgressionBook("Rahh")
    feed(book, [
      ["Fri Dec 18 10:00:00 2026", "You have entered Cabilis."],
      ["Fri Dec 18 10:00:30 2026", "You gain experience!!"],
      ["Fri Dec 18 10:31:30 2026", "You gain experience! (8%)"]
    ])
    book.sealLeading()
    const view = book.view(emptyInput("2026-12-18"))
    expect(view.all.xpEvents).toBe(2)
    expect(view.all.xpPct).toBe(8)
    expect(view.all.activeMs).toBe(30_000)
    expect(view.session).toMatchObject({ xpEvents: 1, xpPct: 8, activeMs: 0 })
  })

  it("sorts and filters breakdown rows without changing the source", () => {
    const rows: ProgressRow[] = [
      { key: "a", label: "Cabilis", xpEvents: 1, xpPct: 0, xpLosses: 0, aa: 4, levelUps: 0, levelDowns: 0, activeMs: 10 },
      { key: "b", label: "Field", xpEvents: 3, xpPct: 9, xpLosses: 1, aa: 1, levelUps: 2, levelDowns: 0, activeMs: 50 }
    ]
    expect(sortProgressRows(rows, "xp", -1).map((row) => row.label)).toEqual(["Field", "Cabilis"])
    expect(sortProgressRows(rows, "aa", -1)[0].label).toBe("Cabilis")
    expect(matchesQuery("The Field of Bone", "field")).toBe(true)
    expect(matchesQuery("Cabilis", "field")).toBe(false)
    expect(logDay("Fri Dec 18 21:00:00 2026")).toBe("2026-12-18")
    expect(localDay(Date.UTC(2026, 11, 18, 12))).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it("moves leading lines onto the zone the older pass ended in", () => {
    const older = new ProgressionBook("Rahh")
    feed(older, [
      ["Fri Dec 18 20:00:00 2026", "You have entered Cabilis."],
      ["Fri Dec 18 20:01:00 2026", "You gain experience! (1%)"]
    ])
    const live = new ProgressionBook("Rahh")
    feed(live, [
      ["Fri Dec 18 20:02:00 2026", "You gain party experience!!"],
      ["Fri Dec 18 20:03:00 2026", "You have entered The Field of Bone."],
      ["Fri Dec 18 20:04:00 2026", "You gain raid experience!!"]
    ])
    live.absorb(older, live.continuousWith(older))
    const view = live.view(emptyInput("2026-12-18"))
    expect(view.zones.find((row) => row.label === "Cabilis")?.xpEvents).toBe(2)
    expect(view.zones.find((row) => row.label === "The Field of Bone")?.xpEvents).toBe(1)
    expect(view.session.xpEvents).toBe(3)
  })
})

describe("motes, fragments, and tradeskills", () => {
  it("groups exact names and ignores words that only contain the letters", () => {
    expect(currencyKind("Mote of Potential")).toBe("mote")
    expect(currencyKind("Glowing Mote")).toBe("mote")
    expect(currencyKind("Fragment of the Beyond")).toBe("fragment")
    expect(currencyKind("Fragments of Potential")).toBe("fragment")
    expect(currencyKind("Remote Control")).toBeNull()
    expect(currencyKind("Smote")).toBeNull()
    expect(holdingPlace("Ear")).toBe("worn")
    expect(holdingPlace("General 1-Slot1")).toBe("bags")
    expect(holdingPlace("Bank1")).toBe("bank")
    expect(holdingPlace("SharedBank1")).toBe("bank")
    expect(holdingPlace("Personal-Depot1")).toBeNull()
    expect(holdingPlace("Hoard 1")).toBeNull()
    const items = parseInventory([
      "Location\tName\tID\tCount\tSlots",
      "Ear\tMote of Potential\t1\t3\t11",
      "General 1-Slot1\tMote of Potential\t1\t5\t11",
      "Bank1\tFragment of the Beyond\t4\t4\t11",
      "Personal-Depot1\tMote of Potential\t1\t9\t11",
      "Hoard 1\tFragment of the Beyond\t8\t8\t11",
      "General 1-Slot2\tRemote Control\t5\t1\t11"
    ].join("\n")).items
    expect(ownedCurrencies(items).get("Mote of Potential")).toEqual({ worn: 3, bags: 5, bank: 0 })
    expect(ownedCurrencies(items).get("Fragment of the Beyond")).toEqual({ worn: 0, bags: 0, bank: 4 })
    expect(ownedCurrencies(items).has("Remote Control")).toBe(false)

    const book = new ProgressionBook("Rahh")
    feed(book, [
      ["Fri Dec 18 21:00:00 2026", "You have entered Cabilis."],
      ["Fri Dec 18 21:00:10 2026", "--You have looted Mote of Potential from a goblin's corpse.--"],
      ["Fri Dec 18 21:00:20 2026", "--You have looted 2 Fragments of Potential from a goblin's corpse.--"],
      ["Fri Dec 18 21:00:30 2026", "You have become better at Baking! (15)"],
      ["Fri Dec 18 21:00:40 2026", "You have become better at Baking! (16)"],
      ["Fri Dec 18 21:00:50 2026", "You have become better at 1H Blunt! (40)"],
      ["Fri Dec 18 21:01:00 2026", "You have entered The Field of Bone."],
      ["Fri Dec 18 21:01:10 2026", "--You have looted Mote of Potential from a bat's corpse.--"]
    ])
    book.sealLeading()
    const view = book.view({ ...emptyInput("2026-12-18"), inventory: items })
    const mote = view.motes.find((row) => row.name === "Mote of Potential")
    const fragment = view.motes.find((row) => row.name === "Fragments of Potential")
    const beyond = view.motes.find((row) => row.name === "Fragment of the Beyond")
    expect(mote).toMatchObject({ kind: "mote", owned: 8, worn: 3, bags: 5, bank: 0, session: 2, today: 2, total: 2 })
    expect(mote?.zones).toEqual([
      { zone: "Cabilis", count: 1 },
      { zone: "The Field of Bone", count: 1 }
    ])
    expect(fragment).toMatchObject({ kind: "fragment", owned: 0, session: 2, total: 2 })
    expect(beyond).toMatchObject({ kind: "fragment", owned: 4, session: 0, total: 0 })
    expect(view.motes.some((row) => row.name === "Remote Control")).toBe(false)
    const baking = view.skills.find((row) => row.name === "Baking")
    expect(baking).toMatchObject({ highest: 16, session: 2, today: 2 })
    expect(baking?.recent.map((gain) => gain.level)).toEqual([16, 15])
    expect(view.skills.find((row) => row.name === "Blacksmithing")?.highest).toBeNull()
    expect(view.skills.some((row) => row.name === "1H Blunt")).toBe(false)
  })

  it("trusts the AA template once and does not add the loose reading on top", () => {
    configureAaTemplates(aaTemplatesFromJson(JSON.parse(readFileSync("data/aa.json", "utf8"))))
    const book = new ProgressionBook("Rahh")
    feed(book, [
      ["Fri Dec 18 21:00:00 2026", "You have entered Cabilis."],
      ["Fri Dec 18 21:00:10 2026", "You have gained an ability point!  You now have 4 ability points."],
      ["Fri Dec 18 21:00:20 2026", "You have gained the ability to act as a Living Shield for others!"]
    ])
    expect(book.view(emptyInput("2026-12-18")).all.aa).toBe(1)
  })
})

describe("gear from inventory and the catalog", () => {
  it("shows empty slots and only catalog items the classes can wear", () => {
    const gear = layoutInventory([
      "Location\tName\tID\tCount\tSlots",
      "General 1\tPouch\t2\t1\t40",
      "General 1-Slot1\tOrnate Velium Pendant\t3\t1\t11",
      "General 1-Slot2\tWarrior Only Blade\t4\t1\t11"
    ].join("\n"))
    const hints = buildEquipIndex([
      { sources: [{ item: "Ornate Velium Pendant", classes: ["ALL"], slots: ["Neck"], url: "https://eqlwiki.com/Ornate_Velium_Pendant" }] },
      { sources: [{ item: "Warrior Only Blade", classes: ["Warrior"], slots: ["Primary"], url: "https://eqlwiki.com/Warrior_Only_Blade" }] }
    ])
    const board = buildGearBoard({
      gear,
      loot: [{
        item: "Ornate Velium Pendant",
        count: 1,
        disposition: "kept",
        from: "a goblin",
        t: 50,
        zone: "Cabilis",
        sessionId: 1,
        sessionStart: 1
      }],
      classes: ["Shadow Knight", "Necromancer", "Shaman"],
      hints,
      sessionStart: 1,
      inventoryPrompt: null
    })
    expect(board.slots.find((slot) => slot.label === "Head")?.empty).toBe(true)
    expect(board.slots.find((slot) => slot.label === "Neck")?.empty).toBe(true)
    expect(board.bagged.map((row) => row.name)).toEqual(["Ornate Velium Pendant"])
    expect(board.fresh[0]).toMatchObject({ name: "Ornate Velium Pendant", slots: ["Neck"], openSlot: true, inSession: true, zone: "Cabilis" })
    expect(board.bagged.some((row) => row.name === "Warrior Only Blade")).toBe(false)
  })
})

describe("progress on a loaded log", () => {
  it("reads the tail, inventory export, and catalog together", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-progress-"))
    const log = path.join(dir, "eqlog_Rahh_freeport.txt")
    const inventory = path.join(dir, "Rahh_freeport-Inventory.txt")
    writeFileSync(log, [
      stamp("You have entered Cabilis.", "Fri Dec 18 21:00:00 2026"),
      stamp("You gain experience!!", "Fri Dec 18 21:00:30 2026"),
      stamp("You gain party experience!!", "Fri Dec 18 21:01:00 2026"),
      stamp("You gain raid experience!!", "Fri Dec 18 21:01:30 2026"),
      stamp("You gain experience! (4%)", "Fri Dec 18 21:02:00 2026"),
      stamp("You have gained an ability point! You now have 3 ability points.", "Fri Dec 18 21:02:10 2026"),
      stamp("You have gained a level! Welcome to level 12!", "Fri Dec 18 21:02:20 2026"),
      stamp("You have lost experience.", "Fri Dec 18 21:02:30 2026"),
      stamp("You have lost a level! You are now level 11!", "Fri Dec 18 21:02:40 2026"),
      stamp("You have become better at Tailoring! (40)", "Fri Dec 18 21:02:50 2026"),
      stamp("--You have looted Mote of Potential from a goblin's corpse.--", "Fri Dec 18 21:03:00 2026"),
      stamp("--You have looted 2 Fragments of Potential from a goblin's corpse.--", "Fri Dec 18 21:03:10 2026"),
      stamp("--You have looted Ornate Velium Pendant from a goblin's corpse.--", "Fri Dec 18 21:03:20 2026")
    ].join(""))
    writeFileSync(inventory, [
      "Location\tName\tID\tCount\tSlots",
      "Ear\tMote of Potential\t1\t3\t11",
      "General 1\tPouch\t2\t1\t40",
      "General 1-Slot1\tMote of Potential\t1\t5\t11",
      "General 1-Slot2\tOrnate Velium Pendant\t3\t1\t11",
      "Bank1\tFragment of the Beyond\t4\t4\t11",
      "Personal-Depot1\tMote of Potential\t1\t9\t11"
    ].join("\n"))
    const host = new Host({
      userData: path.join(dir, "user"),
      dataDir: path.resolve("data"),
      logPath: log,
      inventoryPath: inventory,
      network: false
    })
    await host.start()
    await host.whenIdle()
    const snap = host.snapshot()
    expect(snap.level).toBe(11)
    expect(snap.progression.all).toMatchObject({ xpEvents: 4, xpPct: 4, xpLosses: 1, aa: 1, levelUps: 1, levelDowns: 1 })
    expect(snap.progression.all.activeMs).toBe(200_000)
    const mote = snap.progression.motes.find((row) => row.name === "Mote of Potential")
    expect(mote).toMatchObject({ owned: 8, worn: 3, bags: 5, session: 1, total: 1 })
    expect(snap.progression.motes.find((row) => row.name === "Fragments of Potential")).toMatchObject({ kind: "fragment", session: 2, owned: 0 })
    expect(snap.progression.motes.find((row) => row.name === "Fragment of the Beyond")).toMatchObject({ owned: 4, bank: 4, total: 0 })
    expect(snap.progression.skills.find((row) => row.name === "Tailoring")).toMatchObject({ highest: 40, session: 1 })
    expect(snap.progression.gear.slots.find((slot) => slot.label === "Head")?.empty).toBe(true)
    expect(snap.progression.gear.fresh.some((row) => row.name === "Ornate Velium Pendant" && row.slots.includes("Neck"))).toBe(true)
    expect(snap.progression.gear.bagged.some((row) => row.name === "Ornate Velium Pendant")).toBe(true)
    if (localDay(Date.now()) === "2026-12-18") expect(snap.progression.today.xpEvents).toBe(4)
    host.close()
    rmSync(dir, { recursive: true, force: true })
  })
})

function emptyInput(today: string) {
  return {
    today,
    inventory: [],
    gear: null,
    loot: [],
    classes: ["Shadow Knight"],
    hints: new Map(),
    inventoryPrompt: null
  }
}

function stamp(body: string, when: string): string {
  return `[${when}] ${body}\n`
}
