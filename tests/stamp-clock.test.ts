import { mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { Host } from "../src/main/host"
import { migrateStamps, restamp } from "../src/shared/stampClock"
import { parseTimestamp } from "../src/shared/text"

const zone = process.env.TZ
beforeAll(() => {
  process.env.TZ = "America/New_York"
})
afterAll(() => {
  if (zone === undefined) delete process.env.TZ
  else process.env.TZ = zone
})

const SUMMER = 240
const WINTER = 300
const july = Date.UTC(2026, 6, 4, 16, 0, 0)
/** What the old code made of a July line while the clock was on winter time. */
const julySavedInWinter = july + 3600_000
const january = Date.UTC(2026, 0, 4, 17, 0, 0)

describe("log times across a daylight-saving change", () => {
  it("runs in a zone that changes its clock", () => {
    expect(new Date(january).getTimezoneOffset()).toBe(WINTER)
    expect(new Date(july).getTimezoneOffset()).toBe(SUMMER)
  })

  it("places a line by its own day, whatever today is", () => {
    expect(parseTimestamp("Sat Jul 04 12:00:00 2026")).toBe(july)
    expect(parseTimestamp("Sun Jan 04 12:00:00 2026")).toBe(january)
    expect(parseTimestamp("Sat Jul 04 12:00:00 2026", WINTER)).toBe(julySavedInWinter)
    expect(parseTimestamp("Sat Jul 04 12:00:00 2026")).toBe(july)
  })

  it("moves only the times the old clock got wrong", () => {
    expect(restamp(julySavedInWinter, WINTER)).toBe(july)
    expect(restamp(january, WINTER)).toBe(january)
    expect(restamp(july, SUMMER)).toBe(july)
    expect(restamp(january - 3600_000, SUMMER)).toBe(january)
  })

  it("migrates every saved log time once", () => {
    const saved = () => ({
      fightEdits: { hidden: [`${julySavedInWinter}|a rat`, `${january}|a bat`], old: [`${julySavedInWinter}|a rat`], merged: [{ n: 1, keys: [`${julySavedInWinter}|a wolf`, "junk"] }] },
      observed: [{ base: "Clarity", rank: null, samples: [60, 70], ids: [`${julySavedInWinter}:${julySavedInWinter + 60_000}:mira`, null] }],
      spawnTimers: {
        timers: [{ id: `${julySavedInWinter}|a rat`, mob: "a rat", place: "p", zone: "z", diedAt: julySavedInWinter }],
        cleared: [`${julySavedInWinter}|a bat`],
        crawl: { hold: { startT: julySavedInWinter, activatedAt: 5 }, windows: [{ place: "p", zone: "z", start: julySavedInWinter, end: 0 }] }
      }
    })
    const fixed = {
      fightEdits: { hidden: [`${july}|a rat`, `${january}|a bat`], old: [`${july}|a rat`], merged: [{ n: 1, keys: [`${july}|a wolf`, "junk"] }] },
      observed: [{ base: "Clarity", rank: null, samples: [60, 70], ids: [`${july}:${july + 60_000}:mira`, null] }],
      spawnTimers: {
        timers: [{ id: `${july}|a rat`, mob: "a rat", place: "p", zone: "z", diedAt: july }],
        cleared: [`${july}|a bat`],
        crawl: { hold: { startT: july, activatedAt: 5 }, windows: [{ place: "p", zone: "z", start: july, end: 0 }] }
      }
    }
    const raw: Record<string, unknown> = { ...saved(), characters: { mira_test: saved() }, spawnBook: { gaps: { k: { mob: "a rat", zone: "z", gaps: [{ t: julySavedInWinter, sec: 400 }] } } } }
    migrateStamps(raw, WINTER)
    const want = { ...fixed, characters: { mira_test: fixed }, spawnBook: { gaps: { k: { mob: "a rat", zone: "z", gaps: [{ t: july, sec: 400 }] } } }, stampClock: 1 }
    expect(raw).toEqual(want)
    migrateStamps(raw, WINTER)
    expect(raw).toEqual(want)
    const odd: Record<string, unknown> = { fightEdits: 4, observed: "x", spawnTimers: { timers: [null] }, characters: { a: null } }
    expect(() => migrateStamps(odd, WINTER)).not.toThrow()
  })

  it("still hides a deleted July fight after the clock change", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-dst-"))
    try {
      const log = path.join(dir, "eqlog_Mira_testserver.txt")
      writeFileSync(log, ["a rat", "a bat"].flatMap((mob, i) => [0, 3, 6].map((sec) => `[Sat Jul 04 12:0${i * 5}:0${sec} 2026] You slash ${mob} for 100 points of damage.\r\n`)).join(""))
      const file = path.join(dir, "settings.json")
      writeFileSync(file, JSON.stringify({ fightEdits: { hidden: [`${julySavedInWinter}|a rat`], merged: [] } }))
      const december = new Date(Date.UTC(2026, 11, 20))
      utimesSync(file, december, december)
      const host = new Host({ userData: dir, dataDir: path.resolve("data"), network: false, logPath: log })
      await host.start()
      expect(host.snapshot().fights.map((fight) => fight.label)).toEqual(["a bat"])
      host.close()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
