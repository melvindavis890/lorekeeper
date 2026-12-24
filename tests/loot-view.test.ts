import { describe, expect, it } from "vitest"
import { Session } from "../src/shared/fold"
import type { LootRow } from "../src/shared/fold"
import {
  buildLootView,
  formatLootTime,
  formatSessionStart,
  lootGroupShowsZone,
  lootZoneLabel
} from "../src/shared/lootView"
import { parseLine, parseLog, type LogEvent } from "../src/shared/parse"
import { describeZone } from "../src/shared/zones"

const DAY = 24 * 60 * 60 * 1000
const GAP = 30 * 60 * 1000

function drop(item: string, t: number, count = 1): LogEvent {
  return { kind: "loot", item, count, from: "a rat", disposition: "kept", t, stamp: "", raw: item }
}

function line(when: string, body: string): string {
  return `[${when}] ${body}`
}

function play(lines: string[]): Session {
  const session = new Session("Rahh", [])
  session.ingest(parseLog(lines.join("\n")))
  return session
}

function row(partial: Partial<LootRow> & Pick<LootRow, "item" | "t" | "zone" | "sessionId" | "sessionStart" | "count">): LootRow {
  return { disposition: "kept", from: "a rat", ...partial }
}

describe("loot rows carry zone and play session", () => {
  it("parses a login line without swallowing a level-up or a tell", () => {
    expect(parseLine("[Mon Dec 14 10:00:00 2026] Welcome to EverQuest!")?.kind).toBe("login")
    expect(parseLine("[Mon Dec 14 10:00:00 2026] Welcome to EverQuest! You last logged in on Sunday.")?.kind).toBe("login")
    expect(parseLine("[Mon Dec 14 10:00:00 2026] Welcome to EverQuest Legends!")?.kind).toBe("login")
    expect(parseLine("[Mon Dec 14 10:00:00 2026] You have gained a level! Welcome to level 10!")?.kind).toBe("level")
    expect(parseLine("[Mon Dec 14 10:00:00 2026] Bob tells you, 'Welcome to EverQuest!'")?.kind).toBe("tell")
  })

  it("stamps the zone that was current when the drop landed", () => {
    const session = play([
      line("Mon Dec 14 10:00:00 2026", "--You have looted a Bone Chips from a rat's corpse.--"),
      line("Mon Dec 14 10:00:05 2026", "You have entered Cabilis."),
      line("Mon Dec 14 10:00:08 2026", "--You have looted a Spider Silk from a spider's corpse.--"),
      line("Mon Dec 14 10:01:00 2026", "You have entered The Field of Bone."),
      line("Mon Dec 14 10:01:04 2026", "--You have looted 3 Spiderling Silk from a spiderling's corpse.--")
    ])
    expect(session.loot.map((entry) => entry.zone)).toEqual(["", "Cabilis", "The Field of Bone"])
    expect(session.loot.map((entry) => entry.item)).toEqual(["a Bone Chips", "a Spider Silk", "Spiderling Silk"])
    expect(session.loot[2].count).toBe(3)
    expect(new Set(session.loot.map((entry) => entry.sessionId)).size).toBe(1)
    expect(session.loot[0].sessionStart).toBe(session.loot[2].sessionStart)
    expect(session.loot[0].sessionStart).toBeGreaterThan(0)
  })

  it("keeps Dungeon Crawl Reward Chest loot with the chest as the source", () => {
    const session = play([
      line("Thu Dec 24 16:34:50 2026", "You have entered Lower Guk."),
      line("Thu Dec 24 16:34:53 2026", "You looted 4 Mote of Major Potential from Reward Chest and stored it in your currency"),
      line("Thu Dec 24 16:34:53 2026", "You looted a Fine Steel Dagger +4 from Reward Chest and sold it for 3 platinum, 2 gold, 1 silver and 4 copper."),
      line("Thu Dec 24 16:34:53 2026", "--You have looted 2 Dust of Decay from Reward Chest.--"),
      line("Thu Dec 24 16:34:53 2026", "You looted an Elder Spiritist's Gauntlets +4 from Reward Chest and merged it in your collections to create an Elder Spiritist's Gauntlets +6"),
      line("Thu Dec 24 16:35:10 2026", "You looted a Mrylokar's Boots +4 from Reward Chest and stored it in your collections"),
      line("Thu Dec 24 16:35:13 2026", "You have looted a Shining Metallic Robes from Reward Chest.")
    ])
    expect(session.loot.map((entry) => [entry.item, entry.count, entry.from, entry.disposition, entry.zone])).toEqual([
      ["Mote of Major Potential", 4, "Reward Chest", "depot", "Lower Guk"],
      ["a Fine Steel Dagger +4", 1, "Reward Chest", "sold", "Lower Guk"],
      ["Dust of Decay", 2, "Reward Chest", "kept", "Lower Guk"],
      ["an Elder Spiritist's Gauntlets +4", 1, "Reward Chest", "collections", "Lower Guk"],
      ["a Mrylokar's Boots +4", 1, "Reward Chest", "collections", "Lower Guk"],
      ["a Shining Metallic Robes", 1, "Reward Chest", "kept", "Lower Guk"]
    ])
  })

  it("opens a new play session on a login line", () => {
    const welcome = parseLine("[Mon Dec 14 10:05:00 2026] Welcome to EverQuest!")!
    const session = play([
      line("Mon Dec 14 10:00:00 2026", "Welcome to EverQuest!"),
      line("Mon Dec 14 10:00:02 2026", "--You have looted a Bone Chips from a rat's corpse.--"),
      line("Mon Dec 14 10:05:00 2026", "Welcome to EverQuest!"),
      line("Mon Dec 14 10:05:02 2026", "--You have looted a Spider Silk from a spider's corpse.--")
    ])
    expect(session.exportHistory().playOpenedBy).toBe("login")
    expect(session.loot[0].sessionId).not.toBe(session.loot[1].sessionId)
    expect(session.loot[0].sessionStart).toBe(parseLine("[Mon Dec 14 10:00:00 2026] Welcome to EverQuest!")!.t)
    expect(session.loot[1].sessionStart).toBe(welcome.t)
    expect(session.playSessionId).toBe(session.loot[1].sessionId)
    expect(session.playSessionStart).toBe(welcome.t)
  })

  it("opens a new play session after 30 minutes without a log line, and not a millisecond sooner", () => {
    const t0 = 1_700_000_000_000
    const inside = new Session("Rahh", [])
    inside.apply(drop("Bone", t0))
    inside.apply(drop("Silk", t0 + GAP - 1))
    expect(inside.loot[0].sessionId).toBe(inside.loot[1].sessionId)
    expect(inside.loot[1].sessionStart).toBe(t0)

    const split = new Session("Rahh", [])
    split.apply(drop("Bone", t0))
    split.apply(drop("Silk", t0 + GAP))
    expect(split.loot[1].sessionId).not.toBe(split.loot[0].sessionId)
    expect(split.loot[0].sessionStart).toBe(t0)
    expect(split.loot[1].sessionStart).toBe(t0 + GAP)
  })

  it("counts unparsed lines toward the idle gap", () => {
    const t0 = 1_700_000_000_000
    const bridged = new Session("Rahh", [])
    bridged.apply(drop("Bone", t0))
    bridged.noteStamp(t0 + 20 * 60 * 1000)
    bridged.apply(drop("Silk", t0 + 40 * 60 * 1000))
    expect(bridged.loot[0].sessionId).toBe(bridged.loot[1].sessionId)
    expect(bridged.loot[1].sessionStart).toBe(t0)

    const quiet = new Session("Rahh", [])
    quiet.apply(drop("Bone", t0))
    quiet.noteStamp(t0 + GAP + 60_000)
    quiet.apply(drop("Silk", t0 + GAP + 120_000))
    expect(quiet.loot[1].sessionId).not.toBe(quiet.loot[0].sessionId)
    expect(quiet.loot[1].sessionStart).toBe(t0 + GAP + 60_000)
  })

  it("keeps 5000 loot rows and the zone stamped on the ones that remain", () => {
    const t0 = 1_700_000_000_000
    const session = new Session("Rahh", [])
    session.apply({ kind: "zone", t: t0, stamp: "", raw: "Cabilis", zone: describeZone("Cabilis") })
    for (let i = 0; i < 5001; i++) session.apply(drop(`Item ${i}`, t0 + i * 1000))
    expect(session.loot).toHaveLength(5000)
    expect(session.loot[0].item).toBe("Item 1")
    expect(session.loot[4999].item).toBe("Item 5000")
    expect(session.loot.every((entry) => entry.zone === "Cabilis" && entry.sessionId === 1)).toBe(true)
  })
})

describe("older history prepend", () => {
  it("joins a play session that crosses the history cut and keeps each row's zone", () => {
    const older = play([
      line("Mon Dec 14 10:00:00 2026", "You have entered Cabilis."),
      line("Mon Dec 14 10:05:00 2026", "--You have looted a Bone Chips from a rat's corpse.--"),
      line("Mon Dec 14 12:00:00 2026", "Welcome to EverQuest!"),
      line("Mon Dec 14 12:00:01 2026", "You have entered The Field of Bone."),
      line("Mon Dec 14 12:02:00 2026", "--You have looted a Spider Silk from a spider's corpse.--")
    ])
    const live = play([
      line("Mon Dec 14 12:08:00 2026", "You have entered The Emerald Jungle."),
      line("Mon Dec 14 12:10:00 2026", "--You have looted a Spiderling Pelt from a spiderling's corpse.--")
    ])
    const silkBefore = older.loot.find((entry) => entry.item === "a Spider Silk")!
    const boneBefore = older.loot.find((entry) => entry.item === "a Bone Chips")!
    live.absorbHistory(older.exportHistory())
    const bone = live.loot.find((entry) => entry.item === "a Bone Chips")!
    const silk = live.loot.find((entry) => entry.item === "a Spider Silk")!
    const pelt = live.loot.find((entry) => entry.item === "a Spiderling Pelt")!
    expect(bone.zone).toBe("Cabilis")
    expect(silk.zone).toBe("The Field of Bone")
    expect(pelt.zone).toBe("The Emerald Jungle")
    expect(bone.zone).toBe(boneBefore.zone)
    expect(silk.zone).toBe(silkBefore.zone)
    expect(bone.sessionId).not.toBe(silk.sessionId)
    expect(silk.sessionId).toBe(pelt.sessionId)
    expect(silk.sessionStart).toBe(pelt.sessionStart)
    expect(silk.sessionStart).toBe(parseLine("[Mon Dec 14 12:00:00 2026] Welcome to EverQuest!")!.t)
    expect(bone.sessionStart).toBe(parseLine("[Mon Dec 14 10:00:00 2026] You have entered Cabilis.")!.t)
    expect(new Set(live.loot.map((entry) => entry.sessionId)).size).toBe(2)
  })

  it("does not collide session ids when the tail starts a new login", () => {
    const older = play([
      line("Mon Dec 14 10:00:00 2026", "You have entered Cabilis."),
      line("Mon Dec 14 10:05:00 2026", "--You have looted a Bone Chips from a rat's corpse.--")
    ])
    const live = play([
      line("Mon Dec 14 14:00:00 2026", "Welcome to EverQuest!"),
      line("Mon Dec 14 14:00:02 2026", "You have entered The Emerald Jungle."),
      line("Mon Dec 14 14:00:04 2026", "--You have looted a Spiderling Pelt from a spiderling's corpse.--")
    ])
    expect(older.loot[0].sessionId).toBe(live.loot[0].sessionId)
    expect(live.exportHistory().playOpenedBy).toBe("login")
    live.absorbHistory(older.exportHistory())
    const bone = live.loot.find((entry) => entry.item === "a Bone Chips")!
    const pelt = live.loot.find((entry) => entry.item === "a Spiderling Pelt")!
    expect(bone.zone).toBe("Cabilis")
    expect(pelt.zone).toBe("The Emerald Jungle")
    expect(bone.sessionId).not.toBe(pelt.sessionId)
    expect(pelt.sessionStart).toBe(parseLine("[Mon Dec 14 14:00:00 2026] Welcome to EverQuest!")!.t)
    expect(bone.sessionStart).toBe(parseLine("[Mon Dec 14 10:00:00 2026] You have entered Cabilis.")!.t)
  })

  it("fills empty zones at the start of the live tail from the older pass, and stops at a login", () => {
    const older = play([
      line("Mon Dec 14 10:00:00 2026", "You have entered Cabilis."),
      line("Mon Dec 14 10:20:00 2026", "--You have looted a Bone Chips from a rat's corpse.--")
    ])
    const live = play([
      line("Mon Dec 14 10:25:00 2026", "--You have looted a Spider Silk from a spider's corpse.--"),
      line("Mon Dec 14 10:30:00 2026", "You have entered The Field of Bone."),
      line("Mon Dec 14 10:31:00 2026", "--You have looted a Spiderling Pelt from a spiderling's corpse.--"),
      line("Mon Dec 14 10:40:00 2026", "Welcome to EverQuest!"),
      line("Mon Dec 14 10:40:04 2026", "--You have looted a Fresh Drop from a rat's corpse.--")
    ])
    expect(live.loot[0].zone).toBe("")
    live.absorbHistory(older.exportHistory())
    expect(live.loot.find((entry) => entry.item === "a Bone Chips")!.zone).toBe("Cabilis")
    expect(live.loot.find((entry) => entry.item === "a Spider Silk")!.zone).toBe("Cabilis")
    expect(live.loot.find((entry) => entry.item === "a Spiderling Pelt")!.zone).toBe("The Field of Bone")
    expect(live.loot.find((entry) => entry.item === "a Fresh Drop")!.zone).toBe("The Field of Bone")

    const relog = play([
      line("Mon Dec 14 10:25:00 2026", "--You have looted a Spider Silk from a spider's corpse.--"),
      line("Mon Dec 14 10:40:00 2026", "Welcome to EverQuest!"),
      line("Mon Dec 14 10:40:04 2026", "--You have looted a Fresh Drop from a rat's corpse.--")
    ])
    relog.absorbHistory(older.exportHistory())
    expect(relog.loot.find((entry) => entry.item === "a Spider Silk")!.zone).toBe("Cabilis")
    expect(relog.loot.find((entry) => entry.item === "a Fresh Drop")!.zone).toBe("")
  })
})

describe("loot grouping and timeframes", () => {
  const now = new Date(2026, 11, 18, 15, 0, 0, 0).getTime()
  const todayStart = new Date(2026, 11, 18, 9, 0, 0, 0).getTime()
  const morning = new Date(2026, 11, 18, 9, 30, 0, 0).getTime()
  const afternoon = new Date(2026, 11, 18, 14, 15, 0, 0).getTime()
  const yesterdayStart = new Date(2026, 11, 17, 20, 0, 0, 0).getTime()
  const yesterday = new Date(2026, 11, 17, 21, 0, 0, 0).getTime()
  const rows: LootRow[] = [
    row({ item: "Old Bone", t: now - 40 * DAY, zone: "Cabilis", sessionId: 1, sessionStart: now - 40 * DAY, count: 1 }),
    row({ item: "Ten Day Silk", t: now - 10 * DAY, zone: "Cabilis", sessionId: 2, sessionStart: now - 10 * DAY, count: 2 }),
    row({ item: "Three Day Pelt", t: now - 3 * DAY, zone: "The Field of Bone", sessionId: 3, sessionStart: now - 3 * DAY, count: 4 }),
    row({ item: "Yesterday Pelt", t: yesterday, zone: "The Field of Bone", sessionId: 4, sessionStart: yesterdayStart, count: 1 }),
    row({ item: "Morning Chips", t: morning, zone: "Cabilis", sessionId: 5, sessionStart: todayStart, count: 2 }),
    row({ item: "Afternoon Silk", t: afternoon, zone: "The Emerald Jungle", sessionId: 5, sessionStart: todayStart, count: 3 })
  ]

  it("filters the current session, today, 7 days, 30 days, and everything loaded", () => {
    const names = (timeframe: "session" | "today" | "7d" | "30d" | "all", currentSessionId?: number) =>
      buildLootView(rows, "flat", timeframe, { now, currentSessionId }).groups[0]?.rows.map((entry) => entry.item) ?? []

    expect(names("session", 5)).toEqual(["Morning Chips", "Afternoon Silk"])
    expect(names("session")).toEqual(["Morning Chips", "Afternoon Silk"])
    expect(names("today")).toEqual(["Morning Chips", "Afternoon Silk"])
    expect(names("7d")).toEqual(["Three Day Pelt", "Yesterday Pelt", "Morning Chips", "Afternoon Silk"])
    expect(names("30d")).toEqual(["Ten Day Silk", "Three Day Pelt", "Yesterday Pelt", "Morning Chips", "Afternoon Silk"])
    expect(names("all")).toEqual(rows.map((entry) => entry.item))

    const today = buildLootView(rows, "flat", "today", { now })
    expect(today.entries).toBe(2)
    expect(today.items).toBe(5)

    const edgeNow = morning
    const onWindow = row({ item: "Edge", t: edgeNow - 7 * DAY, zone: "Cabilis", sessionId: 8, sessionStart: edgeNow - 7 * DAY, count: 1 })
    const beforeWindow = row({ item: "Before", t: edgeNow - 7 * DAY - 1, zone: "Cabilis", sessionId: 7, sessionStart: edgeNow - 7 * DAY - 1, count: 1 })
    const week = buildLootView([beforeWindow, onWindow], "flat", "7d", { now: edgeNow })
    expect(week.groups[0].rows.map((entry) => entry.item)).toEqual(["Edge"])

    const empty = buildLootView(rows, "flat", "session", { now, currentSessionId: 99 })
    expect(empty.entries).toBe(0)
    expect(empty.groups).toEqual([])
  })

  it("groups by flat, session, zone, and zone plus session", () => {
    const flat = buildLootView(rows, "flat", "all", { now })
    expect(flat.groups).toHaveLength(1)
    expect(flat.entries).toBe(rows.length)
    expect(flat.items).toBe(1 + 2 + 4 + 1 + 2 + 3)
    expect(flat.groups[0].rows).toHaveLength(rows.length)

    const bySession = buildLootView(rows, "session", "all", { now })
    expect(bySession.groups.map((group) => group.sessionId)).toEqual([5, 4, 3, 2, 1])
    const current = bySession.groups[0]
    expect(current.sessionStart).toBe(todayStart)
    expect(current.entries).toBe(2)
    expect(current.items).toBe(5)
    expect(current.rows.map((entry) => entry.zone)).toEqual(["Cabilis", "The Emerald Jungle"])

    const byZone = buildLootView(rows, "zone", "all", { now })
    expect(byZone.groups.map((group) => group.zone)).toEqual(["The Emerald Jungle", "Cabilis", "The Field of Bone"])
    const cabilis = byZone.groups.find((group) => group.zone === "Cabilis")!
    expect(cabilis.entries).toBe(3)
    expect(cabilis.items).toBe(1 + 2 + 2)
    expect(byZone.groups.find((group) => group.zone === "The Field of Bone")!.items).toBe(5)

    const both = buildLootView(rows, "zone-session", "all", { now })
    expect(both.groups).toHaveLength(6)
    const todayCabilis = both.groups.find((group) => group.zone === "Cabilis" && group.sessionId === 5)!
    const todayJungle = both.groups.find((group) => group.zone === "The Emerald Jungle" && group.sessionId === 5)!
    expect(todayCabilis.rows.map((entry) => entry.item)).toEqual(["Morning Chips"])
    expect(todayJungle.items).toBe(3)
    expect(todayCabilis.sessionStart).toBe(todayStart)
    expect(both.groups[0].sessionId).toBe(5)
    expect(lootGroupShowsZone("flat")).toBe(true)
    expect(lootGroupShowsZone("session")).toBe(true)
    expect(lootGroupShowsZone("zone")).toBe(false)
    expect(lootGroupShowsZone("zone-session")).toBe(false)
  })

  it("formats loot times in local time and includes another year", () => {
    const now = new Date(2026, 11, 18, 16, 0, 0).getTime()
    const t = new Date(2026, 11, 18, 15, 4, 9).getTime()
    const text = formatLootTime(t, now)
    expect(text).toContain("18")
    expect(text).toMatch(/3:04|15:04/)
    expect(text).not.toMatch(/2026/)
    expect(text).not.toBe(new Date(t).toISOString().slice(11, 19))
    const prior = new Date(2024, 0, 2, 8, 5, 0).getTime()
    expect(formatLootTime(prior, now)).toMatch(/2024/)
    expect(formatLootTime(0, now)).toBe("")
    expect(formatSessionStart(t)).toMatch(/18/)
    expect(formatSessionStart(0)).toBe("Unknown time")
    expect(lootZoneLabel("")).toBe("Unknown zone")
    expect(lootZoneLabel("  Cabilis ")).toBe("Cabilis")
  })
})
