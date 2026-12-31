import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"
import { Host } from "../src/main/host"
import { decodeRules, encodeRules } from "../src/shared/alertShare"
import { evaluateAlerts, spawnStarterRules, spokenTime } from "../src/shared/alerts"
import { parseLog, parseLine } from "../src/shared/parse"
import { SpawnTracker, emptySpawnBook, formatSpawn, learnedSeconds, parseSpawnTime, properName, readSpawnBook, readSpawnSaved, respawnCatalog, spawnZoneKey, type SpawnBook } from "../src/shared/spawns"
import type { ZoneHit } from "../src/shared/zones"

const DATA = path.join(__dirname, "..", "data")
const CATALOG = respawnCatalog(JSON.parse(readFileSync(path.join(DATA, "respawns.json"), "utf8")))
const CAMP = readFileSync(path.join(__dirname, "..", "fixtures", "spawn-camp.log"), "utf8")

function run(text: string, book: SpawnBook = emptySpawnBook(), tracker = new SpawnTracker(CATALOG, book)) {
  let zone: ZoneHit | null = tracker.zone
  for (const ev of parseLog(text)) {
    if (ev.kind === "zone") zone = ev.zone
    tracker.note(ev, { zone, credited: ev.kind === "death" && ev.killer === "You" })
  }
  return tracker
}
const at = (clock: string, day = "Sun Dec 20") => parseLine(`[${day} ${clock} 2026] You have entered Crushbone.`)!.t
const log = (rows: [string, string][], day = "Sun Dec 20") => rows.map(([clock, body]) => `[${day} ${clock} 2026] ${body}`).join("\n")

describe("the wiki file", () => {
  it("carries its credit, zone times, named times, and placeholders", () => {
    const raw = JSON.parse(readFileSync(path.join(DATA, "respawns.json"), "utf8"))
    expect(raw.meta.license).toBe("CC BY-SA 4.0")
    expect(raw.meta.source).toContain("eqlwiki.com")
    const dvinn = raw.mobs.find((row: { name: string }) => row.name === "Ambassador Dvinn")
    expect(dvinn).toMatchObject({ zones: ["Crushbone"], seconds: 540, placeholders: ["orc pawn"] })
    expect(raw.mobs.find((row: { name: string }) => row.name === "Trakanon")).toMatchObject({ seconds: 3 * 86400, variance: 8 * 3600 })
    for (const row of raw.mobs) if (row.seconds !== null) expect(row.seconds).toBeGreaterThanOrEqual(30)
  })

  it("matches the log's spelling of a zone", () => {
    expect(spawnZoneKey("The Northern Plains of Karana")).toBe(spawnZoneKey("North Karana"))
    expect(spawnZoneKey("The Ruins of Sebilis")).toBe(spawnZoneKey("Old Sebilis"))
    expect(new SpawnTracker(CATALOG, emptySpawnBook()).time("South Qeynos", "a thug").seconds).toBe(400)
  })
})

describe("the audited wiki rows", () => {
  const raw: { zones: { zone: string; seconds: number }[]; mobs: { name: string; zones: string[]; seconds: number | null; named?: boolean; placeholders?: string[] }[] } = JSON.parse(readFileSync(path.join(DATA, "respawns.json"), "utf8"))
  const row = (name: string) => raw.mobs.find((mob) => mob.name === name)
  const time = (zone: string, mob: string) => new SpawnTracker(CATALOG, emptySpawnBook()).time(zone, mob)

  it.each([
    ["The Ruins of Sebilis", "crypt caretaker", 1200], ["Karnor's Castle", "skeletal warlord", 1620], ["Everfrost Peaks", "Bandl McMarrin", 400], ["The Mines of Nurga", "Trunt", 3 * 3600],
    ["Kaesora", "strathbone spider", 1080], ["The Temple of Droga", "strathbone spider", 1230], ["Rathe Mountains", "Tabien the Goodly", 7200], ["Lake Rathetear", "Webclaw Murkwave", 290]
  ])("in %s times %s", (zone, mob, seconds) => expect(time(zone, mob)).toMatchObject({ seconds, source: "wiki" }))

  it("keeps the named mobs of Howling Stones and Dalnir", () => {
    expect(raw.mobs.filter((mob) => mob.zones.includes("Howling Stones") && mob.name.startsWith("The ")).length).toBeGreaterThanOrEqual(8)
    for (const name of ["The Crypt Keeper", "The Kly", "The Goblin King", "The Muglwump", "blood of chottal", "sebilite juggernaut"]) expect(row(name)).toMatchObject({ named: true })
  })

  it("links the skeletal duke through the redirect", () => expect(row("Arch Duke Iatol")?.placeholders).toContain("skeletal duke"))

  it("finds the zone time under every spelling", () => {
    expect(time("Blackburrow", "a gnoll")).toMatchObject({ seconds: 235, source: "zone" })
    expect(time("Kael Drakkel", "a kromzek")).toMatchObject({ seconds: 1680, source: "zone" })
    expect(time("Kael Drakkal", "a kromzek").seconds).toBe(1680)
    expect(time("Beholder's Maze", "a goblin").seconds).toBe(400)
    expect(time("The Gorge of King Xorbb", "a goblin").seconds).toBe(400)
  })

  it("keeps Firiona Vie's time apart from Tomar's Terrorfields", () => {
    expect(time("Firiona Vie", "a drolvarg").seconds).toBe(400)
    expect(time("Tomar's Terrorfields", "a drolvarg").seconds).toBe(19 * 60)
    expect(spawnZoneKey("Firiona Vie")).toBe(spawnZoneKey("Tomar's Terrorfields"))
    expect(run(log([["18:00:00", "You have entered Firiona Vie."]])).view(at("18:01:00")).zoneSeconds).toBe(400)
  })
})

describe("named mobs the log spells in lowercase", () => {
  const sebilis: [string, string] = ["18:00:00", "You have entered The Ruins of Sebilis."]

  it("tracks a froglok chef with no help, and clears it when it is back", () => {
    const rows: [string, string][] = [sebilis, ["18:01:00", "You have slain a froglok chef!"], ["18:01:30", "You have slain froglok chef!"]]
    const tracker = run(log(rows))
    expect(tracker.view(at("18:02:00")).timers).toMatchObject([{ mob: "froglok chef", seconds: 1800, source: "wiki" }])
    const back = run(log([...rows, ["18:29:00", "Froglok chef hits YOU for 90 points of damage."]]))
    expect(back.view(at("18:29:10")).timers).toEqual([])
  })

  it("still ignores trash that is not in the wiki file", () => {
    const tracker = run(log([sebilis, ["18:01:00", "Made up pawn has been slain by You!"], ["18:01:30", "You have slain made up pawn!"]]))
    expect(tracker.view(at("18:02:00")).timers).toEqual([])
  })

  it("does not treat a common mob with a wiki time as one of a kind", () => {
    const catalog = respawnCatalog({ zones: [], mobs: [{ name: "a crusader", zones: ["Old Sebilis"], seconds: 600 }] })
    const text = log([sebilis, ["18:01:00", "You have slain a crusader!"], ["18:01:40", "You have slain a crusader!"], ["18:03:00", "A crusader hits YOU for 90 points of damage."]])
    expect(run(text, emptySpawnBook(), new SpawnTracker(catalog, emptySpawnBook())).view(at("18:03:10")).timers).toHaveLength(2)
  })

  it("drops trash the wiki names with no article the second time it dies", () => {
    const text = log([sebilis, ["18:01:00", "You have slain froglok krup knight!"]])
    expect(run(text).view(at("18:01:10")).timers).toHaveLength(1)
    const book = emptySpawnBook()
    const seen = run(`${text}\n${log([["18:03:00", "Froglok krup knight hits YOU for 90 points of damage."]])}`, book)
    expect(seen.view(at("18:03:10")).timers).toEqual([])
    run(log([["18:04:00", "You have slain froglok krup knight!"]]), book, seen)
    expect(seen.view(at("18:04:10")).timers).toEqual([])
    expect(book.gaps).toEqual({})
    seen.track("The Ruins of Sebilis", "froglok krup knight", true)
    expect(seen.view(at("18:04:10")).timers).toHaveLength(1)
  })

  it("stops calling a lowercase name one of a kind when it dies again far too soon", () => {
    const catalog = respawnCatalog({ zones: [], mobs: [{ name: "sebilite pawn", zones: ["Old Sebilis"], seconds: 1200, named: true }] })
    const book = emptySpawnBook()
    const text = log([sebilis, ["18:01:00", "You have slain sebilite pawn!"], ["18:02:00", "You have slain sebilite pawn!"], ["18:03:00", "You have slain sebilite pawn!"]])
    expect(run(text, book, new SpawnTracker(catalog, book)).view(at("18:03:10")).timers).toEqual([])
    expect(book.gaps).toEqual({})
  })
})

describe("timers", () => {
  it("starts for a named mob and its placeholder, not for trash or players", () => {
    const view = run(CAMP).view(at("18:21:00"))
    expect(view.timers.map((timer) => timer.mob).sort()).toEqual(["Ambassador Dvinn", "orc oracle", "orc pawn"])
    const dvinn = view.timers.find((timer) => timer.mob === "Ambassador Dvinn")!
    expect(dvinn).toMatchObject({ here: true, state: "waiting", zone: "Crushbone" })
    expect(dvinn.diedAt).toBe(at("18:19:00"))
    expect(view.timers.find((timer) => timer.mob === "orc pawn")?.placeholderFor).toContain("Ambassador Dvinn")
    expect(view.recent.map((kill) => kill.mob)).toEqual(["an orc slaver"])
  })

  it("learns a faster respawn once two gaps agree, and says where the time came from", () => {
    const tracker = run(CAMP)
    // Seen 8:25 and 8:28 after it died. The wiki says 9 minutes.
    expect(tracker.time("Crushbone", "Ambassador Dvinn")).toMatchObject({ seconds: 505, source: "log", seen: 2 })
    const once = run(CAMP.split(/\r?\n/).slice(0, 7).join("\n"))
    expect(once.time("Crushbone", "Ambassador Dvinn")).toMatchObject({ seconds: 505, source: "log", seen: 1, estimate: true })
  })

  it("reads a log twice without counting a respawn twice", () => {
    const book = emptySpawnBook()
    run(CAMP, book)
    run(CAMP, book)
    expect(Object.values(book.gaps).find((row) => row.mob === "Ambassador Dvinn")?.gaps).toHaveLength(2)
  })

  it("clears when the named mob is seen alive, not when its DoT ticks after it died", () => {
    const text = CAMP.split(/\r?\n/)
    expect(run(text.slice(0, 5).join("\n")).view(at("18:02:00")).timers).toHaveLength(1)
    expect(run(text.slice(0, 6).join("\n")).view(at("18:09:30")).timers).toHaveLength(0)
  })

  it("moves through waiting, soon, due, and off the list", () => {
    const tracker = run(log([["18:00:00", "You have entered Crushbone."], ["18:01:00", "You have slain Emperor Crush!"]]))
    const state = (clock: string) => tracker.view(at(clock)).timers[0]?.state
    expect(state("18:02:00")).toBe("waiting")
    expect(state("18:09:30")).toBe("soon")
    expect(state("18:10:01")).toBe("due")
    expect(state("18:40:00")).toBeUndefined()
  })

  it("opens a window for a time with variance", () => {
    const tracker = run(log([["18:00:00", "You have entered The Ruins of Sebilis."], ["18:01:00", "Trakanon has been slain by Soandso!"]]))
    const early = at("18:01:00") + (3 * 86400 - 8 * 3600) * 1000
    expect(tracker.view(early - 5000).timers[0]).toMatchObject({ state: "soon", remaining: 5 })
    expect(tracker.view(early + 3600_000).timers[0]).toMatchObject({ state: "window", latest: 15 * 3600 })
  })

  it("warns once, before the pop, for the zone you are in", () => {
    const book = emptySpawnBook()
    const tracker = run(log([["18:00:00", "You have entered Crushbone."], ["18:01:00", "You have slain Emperor Crush!"]]), book)
    expect(tracker.due(at("18:08:00"))).toEqual([])
    expect(tracker.due(at("18:09:05"))).toEqual([{ mob: "Emperor Crush", zone: "Crushbone", seconds: 55, placeholderFor: [] }])
    expect(tracker.due(at("18:09:06"))).toEqual([])
    const away = run(log([["18:00:00", "You have entered Crushbone."], ["18:01:00", "You have slain Emperor Crush!"], ["18:05:00", "You have entered The Greater Faydark."]]))
    expect(away.due(at("18:09:05"))).toEqual([])
    run(log([["18:09:10", "You have entered Crushbone."]]), emptySpawnBook(), away)
    expect(away.due(at("18:09:12"))).toHaveLength(1)
  })

  it("treats a placeholder that dies all over the zone as trash until you track it", () => {
    const text = log([["18:00:00", "You have entered Crushbone."], ["18:01:00", "You have slain orc pawn!"], ["18:01:30", "You have slain orc pawn!"], ["18:02:00", "You have slain orc pawn!"], ["18:02:30", "You have slain orc pawn!"]])
    const tracker = run(text)
    expect(tracker.view(at("18:03:00")).timers).toHaveLength(0)
    expect(tracker.view(at("18:03:00")).recent[0].mob).toBe("orc pawn")
    tracker.track("Crushbone", "orc pawn", true)
    expect(tracker.view(at("18:03:00")).timers).toHaveLength(1)
  })

  it("does not learn across a new instance", () => {
    const book = emptySpawnBook()
    run(log([["18:00:00", "You have entered The Ruins of Sebilis - Group 4 (Refined)."], ["18:01:00", "You have slain Froglok Bartender!"], ["18:03:00", "You have entered The Ruins of Sebilis - Group 4 (Refined)."], ["18:04:00", "You slash Froglok Bartender for 40 points of damage."]]), book)
    expect(book.gaps).toEqual({})
  })

  it("never gives a raid boss the zone's trash time", async () => {
    // The host loads the raid list that names them.
    const { host } = await boot("")
    host.close()
    expect(run("").time("Nagafen's Lair", "Lord Nagafen")).toMatchObject({ seconds: null, source: "none" })
  })

  it("stops, dismisses, and takes your own time", () => {
    const tracker = run(CAMP)
    const now = at("18:21:00")
    tracker.setTime("Crushbone", "Ambassador Dvinn", 1200)
    expect(tracker.view(now).timers.find((timer) => timer.mob === "Ambassador Dvinn")).toMatchObject({ seconds: 1200, source: "you" })
    const id = tracker.view(now).timers.find((timer) => timer.mob === "Ambassador Dvinn")!.id
    tracker.clear(id)
    tracker.track("Crushbone", "orc oracle", false)
    expect(tracker.view(now).timers.map((timer) => timer.mob)).toEqual(["orc pawn"])
    const again = run(CAMP, emptySpawnBook(), new SpawnTracker(CATALOG, emptySpawnBook(), readSpawnSaved(JSON.parse(JSON.stringify(tracker.saved())))))
    expect(again.view(now).timers.some((timer) => timer.id === id)).toBe(false)
  })

  it("joins the older part of a log to the newer part", () => {
    const rows = CAMP.trim().split(/\r?\n/)
    const book = emptySpawnBook()
    const older = run(rows.slice(0, 5).join("\n"), book)
    // The newer part has no zone line, and first names the mob when it is back up.
    const newer = new SpawnTracker(CATALOG, book)
    for (const ev of parseLog(rows.slice(9).join("\n"))) newer.note(ev, { zone: null, credited: true })
    newer.absorb(older)
    const names = newer.view(at("18:15:00")).timers.map((timer) => timer.mob)
    expect(names).toContain("Ambassador Dvinn")
    expect(names).toContain("orc pawn")
    const seen = run(rows.slice(0, 1).concat(rows.slice(5, 6)).join("\n"), book)
    seen.absorb(older)
    expect(seen.view(at("18:09:40")).timers).toHaveLength(0)
  })
})

describe("measured gaps", () => {
  it("takes the shortest agreeing gaps of a unique mob", () => {
    expect(learnedSeconds([{ sec: 900 }], true)).toEqual({ seconds: 900, count: 1, bound: true })
    expect(learnedSeconds([{ sec: 60 }, { sec: 900 }, { sec: 930 }], true)).toMatchObject({ seconds: 900, bound: false })
  })

  it("does not take a common name at the start of a line for a named mob", () => {
    expect(["Ambassador Dvinn", "Equestrielle the Corrupted", "Trakanon", "Vyzh`dra the Exiled"].map(properName)).toEqual([true, true, true, true])
    expect(["Orc pawn", "orc pawn", "A scaled wolf", "An Iksar Trustee", "The froglok king"].map(properName)).toEqual([false, false, false, false, false])
    const tracker = run(log([["18:00:00", "You have entered Crushbone."], ["18:01:00", "Orc pawn has been slain by Soandso!"], ["18:02:00", "Orc pawn hits YOU for 3 points of damage."]]))
    expect(tracker.view(at("18:02:10")).timers).toHaveLength(1)
  })

  it("needs a repeating gap for a common name", () => {
    expect(learnedSeconds([{ sec: 60 }, { sec: 400 }, { sec: 900 }], false)).toBeNull()
    expect(learnedSeconds([{ sec: 405 }, { sec: 400 }, { sec: 90 }, { sec: 410 }], false)).toMatchObject({ seconds: 400 })
  })

  it("reads typed times and prints them", () => {
    expect(["6:40", "1:30:00", "22", "3h 30m", "7d", "2.5h"].map(parseSpawnTime)).toEqual([400, 5400, 1320, 12600, 604800, 9000])
    expect(["", "soon", "0", "-5", "99999999"].map(parseSpawnTime)).toEqual([null, null, null, null, null])
    expect([400, 14220, 259200].map(formatSpawn)).toEqual(["6:40", "3:57:00", "3d 0h"])
  })

  it("drops saved values that make no sense", () => {
    expect(readSpawnBook({ gaps: { a: { mob: "x", zone: "y", gaps: [{ t: 1, sec: 1 }] }, b: 5 }, set: { c: { mob: 1 } }, track: { d: "yes" }, warnSec: 1e9 })).toEqual({ gaps: {}, set: {}, track: {}, warnSec: 1800, hereOnly: true })
    expect(readSpawnSaved({ timers: [null, { id: "a" }], cleared: [1, "b"] })).toEqual({
      timers: [],
      cleared: ["b"],
      crawl: { hold: { on: false, armed: false, place: "", zone: "", activatedAt: 0, startT: 0, restored: false, auto: false, noSuffix: false }, windows: [], records: [], suppressAuto: false, suppressZone: "", pending: null, invite: null, raid: null, suppressRaid: false, countedThrough: 0, countedSeq: 0, suppressAt: 0, raidWindows: [] }
    })
  })
})

describe("the alert", () => {
  const ctx = { body: "x", event: null, fadedBuffs: [], knownBuffs: new Set<string>(), zoneKind: null, now: 1, lastFired: new Map(), masterVolume: 100 }
  it("speaks the mob and the time left, and survives a share string", () => {
    const rules = spawnStarterRules()
    expect(evaluateAlerts(rules, { ...ctx, spawn: { mob: "Emperor Crush", zone: "Crushbone", seconds: 60, placeholderFor: [] } })[0].speech).toBe("Emperor Crush can respawn in 60 seconds.")
    expect(evaluateAlerts(rules, ctx)).toEqual([])
    const back = decodeRules(encodeRules(rules))
    expect(back.ok && back.rules).toEqual(rules)
    expect(spokenTime(300)).toBe("5 minutes")
  })
})

const hosts: { host: Host; dir: string }[] = []
afterEach(() => {
  vi.useRealTimers()
  for (const { host, dir } of hosts.splice(0)) {
    host.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

async function boot(text: string, settings?: object, dir = mkdtempSync(path.join(os.tmpdir(), "chron-spawn-"))) {
  const file = path.join(dir, "eqlog_Rahh_freeport.txt")
  writeFileSync(file, text)
  if (settings) {
    mkdirSync(path.join(dir, "data"), { recursive: true })
    writeFileSync(path.join(dir, "data", "settings.json"), JSON.stringify(settings))
  }
  const host = new Host({ userData: path.join(dir, "data"), dataDir: DATA, logPath: file, network: false })
  hosts.push({ host, dir })
  await host.start()
  await host.whenIdle()
  await host.whenHistoryIdle()
  return { host, dir, file }
}

const stamp = (t: number) => {
  const d = new Date(t)
  const [day, month, date] = d.toString().split(" ")
  return `[${day} ${month} ${date} ${d.toTimeString().slice(0, 8)} ${d.getFullYear()}]`
}

describe("the host", () => {
  it("counts down on the PC clock, warns through the alert rules, and keeps its book over a restart", async () => {
    const now = Date.now()
    const text = `${stamp(now - 500_000)} You have entered Crushbone.\n${stamp(now - 490_000)} You have slain Emperor Crush!\n`
    const { host, dir } = await boot(text)
    const timer = host.snapshot().spawns.timers[0]
    expect(timer).toMatchObject({ mob: "Emperor Crush", state: "soon", here: true })
    expect(timer.remaining).toBeGreaterThan(40)
    expect(timer.remaining).toBeLessThanOrEqual(51)
    ;(host as unknown as { warnSpawns(): void }).warnSpawns()
    expect(host.snapshot().alertQueue.flatMap((batch) => batch.plays.map((play) => play.speech))).toEqual([expect.stringMatching(/^Emperor Crush can respawn in \d+ seconds\.$/)])
    await host.command({ type: "spawn-time", zone: "Crushbone", mob: "Emperor Crush", sec: 3000 })
    await host.command({ type: "spawn-options", warnSec: 90, hereOnly: false })
    host.flushSettings()
    host.close()
    const again = await boot(text, undefined, dir)
    expect(again.host.snapshot().spawns).toMatchObject({ warnSec: 90, hereOnly: false, timers: [{ mob: "Emperor Crush", source: "you", seconds: 3000 }] })
    await again.host.command({ type: "spawn-clear", id: timer.id })
    expect(again.host.snapshot().spawns.timers).toEqual([])
  })

  it("adds the new alert to saved rules once, and leaves deleted starters deleted", async () => {
    const { host } = await boot("", { alertRules: [], starterSet: 2 })
    expect(host.snapshot().alertRules.map((rule) => rule.id)).toEqual(["starter-spawn-soon"])
    host.close()
    const other = await boot("", { alertRules: [], starterSet: 3 })
    expect(other.host.snapshot().alertRules).toEqual([])
  })
})
