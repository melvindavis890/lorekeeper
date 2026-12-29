import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { FARM_AFK_GAP_MS, FarmMeter, farmRates } from "../src/shared/farm"
import { Session } from "../src/shared/fold"
import { parseLine, parseLog, type LogEvent } from "../src/shared/parse"

/** Feed events the way the host does: the fold first, so pets are known, then the meter. */
function play(events: LogEvent[], meter = new FarmMeter()) {
  const session = new Session("Rahh", [])
  for (const ev of events) {
    session.apply(ev)
    meter.note(ev, { kill: ev.kind === "death" && session.creditsKill(ev.killer, ev.victim) })
  }
  return meter
}

const fixture = parseLog(readFileSync("fixtures/farm-session.log", "utf8"))
const stamp = (time: string, body: string) => parseLine(`[Mon Dec 21 ${time} 2026] ${body}`)!

describe("farm meter", () => {
  const sessionOne = fixture.filter((ev) => ev.t < Date.parse("2026-12-21T21:00:00"))
  const view = play(sessionOne).view()

  it("counts your kills and your pet's, not another player's", () => {
    expect(view.totals.kills).toBe(5)
  })

  it("adds XP, AA, and coin as platinum", () => {
    expect(view.totals.xpPct).toBeCloseTo(6.5)
    expect(view.totals.aa).toBe(1)
    expect(view.totals.copper).toBe(1550)
  })

  it("leaves a 10 minute AFK gap out of active time", () => {
    expect(FARM_AFK_GAP_MS).toBe(5 * 60 * 1000)
    expect(view.totals.activeMs).toBe(610_000)
    expect(view.afkMs).toBe(600_000)
    expect(view.rates.kills).toBeCloseTo(5 / (610 / 3600))
    expect(view.rates.platinum).toBeCloseTo(1.55 / (610 / 3600))
  })

  it("groups drops by item with count, drops, per hour, and per kill", () => {
    const bones = view.items.find((row) => row.name === "Bone Chips")
    expect(bones).toMatchObject({ kind: "item", count: 2, drops: 2 })
    expect(bones?.perKill).toBeCloseTo(2 / 5)
    expect(bones?.perHour).toBeCloseTo(2 / (610 / 3600))
    expect(view.items.map((row) => row.name)).toEqual(["Bone Chips", "Wolf Pelt"])
  })

  it("keeps motes and fragments apart from other drops", () => {
    expect(view.totals.motes).toBe(3)
    expect(view.totals.fragments).toBe(1)
    expect(view.currency.map((row) => `${row.name}:${row.count}:${row.drops}`)).toEqual(["Mote of Potential:3:2", "Fragment of Potential:1:1"])
    expect(view.rates.motes).toBeCloseTo(3 / (610 / 3600))
  })

  it("splits active time and totals by zone", () => {
    const field = view.zones.find((row) => row.zone === "The Field of Bone")
    const lake = view.zones.find((row) => row.zone === "Lake of Ill Omen")
    expect(field).toMatchObject({ activeMs: 465_000, kills: 4, motes: 3 })
    expect(lake).toMatchObject({ activeMs: 145_000, kills: 1, fragments: 1 })
    expect(view.zone).toBe("Lake of Ill Omen")
    // The login line before the first zone line leaves nothing in Unknown zone, so it is not listed.
    expect(view.zones.map((row) => row.zone)).toEqual(["The Field of Bone", "Lake of Ill Omen"])
  })

  it("starts over after a 30 minute gap", () => {
    const whole = play(fixture).view()
    expect(whole.startedAt).toBe(Date.parse("2026-12-21T21:00:10"))
    expect(whole.totals).toMatchObject({ kills: 1, xpPct: 1.25, activeMs: 50_000, motes: 0 })
    expect(whole.zone).toBe("The Field of Bone")
  })

  it("ignores events while paused and does not count the paused stretch", () => {
    const meter = play([stamp("20:00:00", "You have slain a scaled wolf!"), stamp("20:01:00", "You have slain a scaled wolf!")])
    meter.pause()
    expect(meter.view().state).toBe("paused")
    play([stamp("20:02:00", "You have slain a scaled wolf!")], meter)
    meter.resume()
    play([stamp("20:03:00", "You have slain a scaled wolf!"), stamp("20:04:00", "You have slain a scaled wolf!")], meter)
    const after = meter.view()
    expect(after.state).toBe("running")
    expect(after.totals.kills).toBe(4)
    expect(after.totals.activeMs).toBe(120_000)
    expect(after.afkMs).toBe(0)
  })

  it("takes the zone from your own /who when the log has no zone line yet", () => {
    const meter = new FarmMeter()
    const who = stamp("20:00:00", "[44 SHM/NEC] Rahh (Barbarian) ZONE: Lake of Ill Omen (lakeofillomen)")
    meter.note(who, { kill: false, self: true })
    meter.note(stamp("20:00:30", "[50 WAR] Bob (Human) ZONE: Freeport (freportw)"), { kill: false, self: false })
    meter.note(stamp("20:01:00", "You have slain a sarnak recruit!"), { kill: true })
    expect(meter.view().zones.map((row) => row.zone)).toEqual(["Lake of Ill Omen"])
  })

  it("resets to the newest log line", () => {
    const meter = play([stamp("20:00:00", "You have slain a scaled wolf!"), stamp("20:01:00", "You have slain a scaled wolf!")])
    meter.reset()
    expect(meter.view()).toMatchObject({ state: "running", startedAt: Date.parse("2026-12-21T20:01:00"), totals: { kills: 0, activeMs: 0 } })
    play([stamp("20:02:00", "You have slain a scaled wolf!")], meter)
    expect(meter.view().totals).toMatchObject({ kills: 1, activeMs: 60_000 })
  })

  it("waits for a minute of active time before showing rates", () => {
    expect(farmRates({ kills: 1, xpPct: 1, aa: 0, motes: 0, fragments: 0, copper: 0, drops: 0, activeMs: 59_000 }).kills).toBeNull()
    expect(new FarmMeter().view()).toMatchObject({ state: "waiting", totals: { kills: 0 } })
  })
})

describe("dungeon crawl reward chest", () => {
  const crawl = parseLog(readFileSync("fixtures/dungeon-crawl-reward.log", "utf8"))
  const view = play(crawl).view()

  it("parses every real Reward Chest loot form, including stacks and articles", () => {
    expect(parseLine("[Thu Dec 24 16:34:53 2026] You looted 4 Mote of Major Potential from Reward Chest and stored it in your currency")).toMatchObject({
      kind: "loot",
      item: "Mote of Major Potential",
      count: 4,
      from: "Reward Chest",
      disposition: "depot"
    })
    expect(parseLine("[Thu Dec 24 14:16:56 2026] You looted a Mote of Superior Potential from Reward Chest and stored it in your currency")).toMatchObject({
      kind: "loot",
      item: "a Mote of Superior Potential",
      count: 1,
      from: "Reward Chest",
      disposition: "depot"
    })
    expect(parseLine("[Thu Dec 24 14:16:56 2026] You looted 4 Fragment of Major Potential from Reward Chest and stored it in your currency")).toMatchObject({
      kind: "loot",
      item: "Fragment of Major Potential",
      count: 4,
      from: "Reward Chest",
      disposition: "depot"
    })
    expect(parseLine("[Thu Dec 24 14:16:57 2026] You looted 2 Spider Silk from Reward Chest and stored it in your tradeskill depot")).toMatchObject({
      kind: "loot",
      item: "Spider Silk",
      count: 2,
      disposition: "depot"
    })
    expect(parseLine("[Thu Dec 24 14:39:01 2026] You looted a Blade of Xalgoz +4 from Reward Chest and stored it in your Dragon Hoard")).toMatchObject({
      kind: "loot",
      item: "a Blade of Xalgoz +4",
      disposition: "depot"
    })
    expect(parseLine("[Thu Dec 24 16:35:10 2026] You looted a Mrylokar's Boots +4 from Reward Chest and stored it in your collections")).toMatchObject({
      kind: "loot",
      item: "a Mrylokar's Boots +4",
      disposition: "collections"
    })
    expect(parseLine("[Thu Dec 24 16:34:53 2026] You looted a Fine Steel Dagger +4 from Reward Chest and sold it for 3 platinum, 2 gold, 1 silver and 4 copper.")).toMatchObject({
      kind: "loot",
      item: "a Fine Steel Dagger +4",
      disposition: "sold"
    })
    expect(parseLine("[Thu Dec 24 16:34:53 2026] You looted a Greyish Bone Chips from Reward Chest and sold it for free.")).toMatchObject({
      kind: "loot",
      disposition: "sold"
    })
    expect(parseLine("[Thu Dec 24 16:34:53 2026] --You have looted 2 Dust of Decay from Reward Chest.--")).toMatchObject({
      kind: "loot",
      item: "Dust of Decay",
      count: 2,
      from: "Reward Chest",
      disposition: "kept"
    })
    expect(parseLine("[Thu Dec 24 16:34:53 2026] You looted a Jarsath Scale Wrist Guards +4 from Reward Chest to create a Jarsath Scale Wrist Guards +6")).toMatchObject({
      kind: "loot",
      item: "a Jarsath Scale Wrist Guards +4",
      from: "Reward Chest",
      disposition: "kept"
    })
    expect(parseLine("[Thu Dec 24 16:34:53 2026] You looted an Elder Spiritist's Gauntlets +4 from Reward Chest and merged it in your collections to create an Elder Spiritist's Gauntlets +6")).toMatchObject({
      kind: "loot",
      item: "an Elder Spiritist's Gauntlets +4",
      from: "Reward Chest",
      disposition: "collections"
    })
    expect(parseLine("[Thu Dec 24 16:35:08 2026] You looted a Tolan's Darkwood Gauntlets +4 from skeletal captain's corpse and merged it in your collections to create a Tolan's Darkwood Gauntlets +5")).toMatchObject({
      kind: "loot",
      item: "a Tolan's Darkwood Gauntlets +4",
      from: "skeletal captain",
      disposition: "collections"
    })
    expect(parseLine("[Thu Dec 24 16:35:13 2026] You looted a Helm of Rile +4 from a skeletal captain's corpse to create a Helm of Rile +5")).toMatchObject({
      kind: "loot",
      item: "a Helm of Rile +4",
      from: "a skeletal captain",
      disposition: "kept"
    })
  })

  it("still parses bare wiki Reward Chest lines and ignores coin-shaped chest loot", () => {
    expect(parseLine("[Wed Sep 09 14:52:00 2026] You looted 4 Mote of Infinitesimal Potential from Reward Chest")).toMatchObject({
      kind: "loot",
      item: "Mote of Infinitesimal Potential",
      count: 4,
      from: "Reward Chest",
      disposition: "kept"
    })
    expect(parseLine("[Wed Sep 09 14:53:00 2026] You have looted a Shining Metallic Robes from Reward Chest.")).toMatchObject({
      kind: "loot",
      item: "a Shining Metallic Robes",
      count: 1,
      from: "Reward Chest",
      disposition: "kept"
    })
    expect(parseLine("[Thu Dec 24 16:34:53 2026] You looted 5 platinum from Reward Chest")).toBeNull()
    expect(parseLine("[Thu Dec 24 16:34:53 2026] You have completed the Dungeon Crawl and earned reward loot!")).toMatchObject({
      kind: "crawl-complete"
    })
    expect(parseLine("[Thu Dec 24 16:34:53 2026] You gained reward experience from the Dungeon Crawl!")).toMatchObject({
      kind: "xp",
      reward: "the Dungeon Crawl"
    })
    expect(parseLine("[Thu Dec 24 16:34:53 2026] You looted 4 Mote of Major Potential from Bonus Chest and stored it in your currency")).toBeNull()
  })

  it("counts chest motes and fragments from the latest crawl, without counting reward XP", () => {
    expect(crawl.filter((ev) => ev.kind === "loot")).toHaveLength(25)
    expect(view.totals.motes).toBe(4)
    expect(view.totals.fragments).toBe(4)
    expect(view.totals.kills).toBe(0)
    expect(view.totals.xpPct).toBeCloseTo(3.349)
    expect(view.totals.copper).toBe(81064)
    expect(view.currency.map((row) => `${row.name}:${row.count}:${row.drops}`)).toEqual([
      "Fragment of Major Potential:4:1",
      "Mote of Major Potential:4:1"
    ])
    expect(view.items.map((row) => row.name)).toEqual([
      "Bone Chips",
      "Dust of Decay",
      "Plague Mites",
      "Elder Spiritist's Gauntlets +4",
      "Fine Steel Dagger +4",
      "Flayed Skin Leggings +4",
      "Greyish Bone Chips",
      "Helm of Rile +4",
      "Jarsath Scale Boots +4",
      "Jarsath Scale Wrist Guards +4",
      "Mrylokar's Boots +4",
      "Tolan's Darkwood Gauntlets +4"
    ])
  })

  it("does not count a corpse mote twice when the chest later awards more of the same mote", () => {
    const meter = play([
      parseLine("[Thu Dec 24 16:34:40 2026] --You have looted a Mote of Major Potential from a froglok shin knight's corpse.--")!,
      parseLine("[Thu Dec 24 16:34:53 2026] You looted 4 Mote of Major Potential from Reward Chest and stored it in your currency")!,
      parseLine("[Thu Dec 24 16:34:53 2026] You looted 4 Fragment of Major Potential from Reward Chest and stored it in your currency")!
    ]).view()
    expect(meter.currency.find((row) => row.name === "Mote of Major Potential")).toMatchObject({ count: 5, drops: 2 })
    expect(meter.totals).toMatchObject({ motes: 5, fragments: 4 })
  })

  it("leaves a gap after the chest out of active time, and still counts the chest haul", () => {
    const meter = play(crawl)
    play([
      parseLine("[Thu Dec 24 16:46:00 2026] You slash a froglok shin knight for 40 points of damage.")!,
      parseLine("[Thu Dec 24 16:46:20 2026] You have slain a froglok shin knight!")!
    ], meter)
    const after = meter.view()
    expect(after.totals.motes).toBe(4)
    expect(after.totals.fragments).toBe(4)
    expect(after.afkMs).toBe(647_000)
    expect(after.totals.activeMs).toBe(40_000)
  })

  it("still parses sold corpse loot and ignores a chest line that is not Reward Chest", () => {
    expect(parseLine("[Wed Sep 09 14:53:30 2026] You looted a Bone Chips from a decaying skeleton's corpse and sold it for 4 copper.")).toMatchObject({
      kind: "loot",
      disposition: "sold",
      from: "a decaying skeleton"
    })
    expect(parseLine("[Wed Sep 09 14:52:00 2026] You looted 4 Mote of Infinitesimal Potential from Bonus Chest")).toBeNull()
  })

  it("reads the crawl fixture the same with CRLF line endings", () => {
    const text = readFileSync("fixtures/dungeon-crawl-reward.log", "utf8")
    const lf = text.replace(/\r\n/g, "\n")
    const crlf = lf.replace(/\n/g, "\r\n")
    expect(parseLog(crlf)).toEqual(parseLog(lf))
    expect(play(parseLog(crlf)).view().totals).toEqual(play(parseLog(lf)).view().totals)
    expect(parseLine("[Thu Dec 24 16:34:53 2026] You looted 4 Mote of Major Potential from Reward Chest and stored it in your currency\r")).toMatchObject({
      kind: "loot",
      count: 4,
      disposition: "depot"
    })
  })
})

describe("farm formatting", () => {
  it("shows active time, rates, per kill, and platinum", async () => {
    const { formatActive, formatPerKill, formatPlatinum, formatRate } = await import("../src/shared/farmFormat")
    expect(formatActive(45_000)).toBe("45s")
    expect(formatActive(610_000)).toBe("10m")
    expect(formatActive(3_900_000)).toBe("1h 05m")
    expect(formatRate(null)).toBe("—")
    expect(formatRate(29.508)).toBe("29.5")
    expect(formatRate(1234.4)).toBe("1,234")
    expect(formatPerKill(0.4)).toBe("0.40")
    expect(formatPerKill(null)).toBe("—")
    expect(formatPlatinum(1550)).toBe("1.55")
  })
})
