import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { parseLog } from "../src/shared/parse"
import { SpawnTracker, emptySpawnBook, respawnCatalog, spawnKey, type SpawnBook } from "../src/shared/spawns"
import type { ZoneHit } from "../src/shared/zones"

const DATA = path.join(__dirname, "..", "data")
const CATALOG = respawnCatalog(JSON.parse(readFileSync(path.join(DATA, "respawns.json"), "utf8")))

function run(text: string, book: SpawnBook = emptySpawnBook(), catalog = CATALOG) {
  const tracker = new SpawnTracker(catalog, book)
  let zone: ZoneHit | null = tracker.zone
  for (const ev of parseLog(text)) {
    if (ev.kind === "zone") zone = ev.zone
    tracker.note(ev, { zone, credited: ev.kind === "death" && ev.killer === "You" })
  }
  return tracker
}

describe("learned respawn gaps", () => {
  const catalog = respawnCatalog({
    zones: [{ zone: "Crushbone", seconds: 480, wiki: "8:00" }],
    mobs: [{ name: "Camp Marshal", zones: ["Crushbone"], seconds: 600, named: true }]
  })

  it("keeps an open-world gap across zoning out and back in", () => {
    const book = emptySpawnBook()
    run([
      "[Sun Dec 20 18:00:00 2026] You have entered Crushbone.",
      "[Sun Dec 20 18:01:00 2026] You have slain Camp Marshal!",
      "[Sun Dec 20 18:05:00 2026] You have entered Greater Faydark.",
      "[Sun Dec 20 18:06:00 2026] You have entered Crushbone.",
      "[Sun Dec 20 18:10:47 2026] Camp Marshal hits YOU for 40 points of damage."
    ].join("\n"), book, catalog)
    expect(book.gaps[spawnKey("Crushbone", "Camp Marshal")]?.gaps.map((gap) => gap.sec)).toEqual([587])
  })

  it("still drops an open-world gap past twice the catalog time", () => {
    const book = emptySpawnBook()
    run([
      "[Sun Dec 20 18:00:00 2026] You have entered Crushbone.",
      "[Sun Dec 20 18:01:00 2026] You have slain Camp Marshal!",
      "[Sun Dec 20 18:05:00 2026] You have entered Greater Faydark.",
      "[Sun Dec 20 18:06:00 2026] You have entered Crushbone.",
      "[Sun Dec 20 18:22:00 2026] Camp Marshal hits YOU for 40 points of damage."
    ].join("\n"), book, catalog)
    expect(book.gaps).toEqual({})
  })

  it("ignores a long cross-instance gap", () => {
    const book = emptySpawnBook()
    run([
      "[Sun Dec 20 18:00:00 2026] You have entered Crushbone - Group 4 (Refined).",
      "[Sun Dec 20 18:01:00 2026] You have slain Camp Marshal!",
      "[Sun Dec 20 18:03:00 2026] You have entered Crushbone - Group 4 (Refined).",
      "[Sun Dec 20 18:04:00 2026] Camp Marshal hits YOU for 40 points of damage."
    ].join("\n"), book, catalog)
    expect(book.gaps).toEqual({})
  })

  it("shows one short clean gap as an upper bound below the catalog", () => {
    const book = emptySpawnBook()
    const tracker = run([
      "[Sun Dec 20 18:00:00 2026] You have entered Crushbone.",
      "[Sun Dec 20 18:01:00 2026] You have slain Camp Marshal!",
      "[Sun Dec 20 18:10:47 2026] Camp Marshal hits YOU for 40 points of damage."
    ].join("\n"), book, catalog)
    expect(tracker.time("Crushbone", "Camp Marshal")).toMatchObject({ seconds: 587, source: "log", estimate: true })
  })

  it("never lets one long gap lengthen a timer", () => {
    const book = emptySpawnBook()
    book.gaps[spawnKey("Crushbone", "Camp Marshal")] = { mob: "Camp Marshal", zone: "Crushbone", gaps: [{ t: 1, sec: 900 }] }
    const tracker = new SpawnTracker(catalog, book)
    expect(tracker.time("Crushbone", "Camp Marshal")).toMatchObject({ seconds: 600, source: "wiki" })
  })
})

describe("Chardok catalog rows", () => {
  it("keeps a placeholder with its own row from inheriting the named mob", () => {
    const tracker = new SpawnTracker(CATALOG, emptySpawnBook())
    expect(tracker.time("Chardok", "a Reanimated Champion")).toMatchObject({ seconds: 780, estimate: true })
    expect(tracker.time("Chardok", "Battle Master Ska`tu")).toMatchObject({ seconds: 1080, source: "wiki" })
  })

  it("still resolves Captain Di`ouz to 1080", () => {
    expect(new SpawnTracker(CATALOG, emptySpawnBook()).time("Chardok", "Captain Di`ouz")).toMatchObject({ seconds: 1080 })
  })

  it("uses one stored clean gap as a bound for a named Chardok mob", () => {
    const book = emptySpawnBook()
    book.gaps[spawnKey("Chardok", "Watch Sergeant Riz`oul")] = {
      mob: "Watch Sergeant Riz`oul",
      zone: "Chardok",
      gaps: [{ t: 1, sec: 760672 }, { t: 2, sec: 1199 }, { t: 3, sec: 2959 }]
    }
    expect(new SpawnTracker(CATALOG, book).time("Chardok", "Watch Sergeant Riz`oul")).toMatchObject({ seconds: 1199, source: "log", estimate: true })
    book.gaps[spawnKey("Chardok", "Observer Aq`touz")] = {
      mob: "Observer Aq`touz",
      zone: "Chardok",
      gaps: [{ t: 1, sec: 760605 }, { t: 2, sec: 1187 }, { t: 3, sec: 3059 }]
    }
    expect(new SpawnTracker(CATALOG, book).time("Chardok", "Observer Aq`touz")).toMatchObject({ seconds: 1187, source: "log", estimate: true })
  })
})

