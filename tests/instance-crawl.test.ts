import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"
import { Host } from "../src/main/host"
import { Session } from "../src/shared/fold"
import { parseLine, parseLog } from "../src/shared/parse"
import { CRAWL_MS, SpawnTracker, emptySpawnBook, respawnCatalog } from "../src/shared/spawns"
import type { ZoneHit } from "../src/shared/zones"
import { readFileSync } from "node:fs"

const DATA = path.join(__dirname, "..", "data")
const CATALOG = respawnCatalog(JSON.parse(readFileSync(path.join(DATA, "respawns.json"), "utf8")))

const stamp = (clock: string, day = "Thu Dec 24") => `[${day} ${clock} 2026]`
const line = (clock: string, body: string, day = "Thu Dec 24") => `${stamp(clock, day)} ${body}`
const at = (clock: string, day = "Thu Dec 24") => parseLine(`${stamp(clock, day)} You have entered Crushbone.`)!.t

function tracker() {
  return new SpawnTracker(CATALOG, emptySpawnBook())
}

function feed(spawn: SpawnTracker, rows: string[], opts: { character?: string; live?: boolean } = {}) {
  let zone: ZoneHit | null = spawn.zone
  for (const raw of rows) {
    const ev = parseLine(raw)
    if (!ev) continue
    if (ev.kind === "zone") zone = ev.zone
    spawn.note(ev, { zone, credited: ev.kind === "death", character: opts.character ?? "Rahh", live: opts.live !== false })
  }
  return spawn
}

describe("instance and crawl log lines", () => {
  it("parses creating, added, removed, and crawl completion", () => {
    expect(parseLine(line("18:00:00", "Player Rahh creating instance Karnor's Castle 9657."))).toMatchObject({
      kind: "instance-create",
      name: "Rahh",
      zone: "Karnor's Castle",
      id: 9657
    })
    expect(parseLine(line("18:00:01", "Karnor's Castle is now available to you."))).toBeNull()
    expect(parseLine(line("18:01:00", "Rahh has been added to The Ruins of Sebilis."))).toMatchObject({
      kind: "instance-add",
      name: "Rahh",
      zone: "The Ruins of Sebilis"
    })
    expect(parseLine(line("18:02:00", "Rahh has been removed from Karnor's Castle."))).toMatchObject({
      kind: "instance-remove",
      name: "Rahh",
      zone: "Karnor's Castle"
    })
    expect(parseLine(line("18:03:00", "You have completed the Dungeon Crawl and earned reward loot!"))).toMatchObject({
      kind: "crawl-complete"
    })
    expect(parseLine(line("18:03:00", "You gained reward experience from the Dungeon Crawl!"))).toMatchObject({
      kind: "xp",
      reward: "the Dungeon Crawl"
    })
    expect(parseLine(line("18:03:00", "You earned a refund of your instance charge."))).toBeNull()
  })

  it("reads the verified instance lines from a CRLF log the same as LF", () => {
    const text = [
      line("18:00:00", "Player Rahh creating instance Karnor's Castle 9657."),
      line("18:00:01", "You have entered Karnor's Castle 4 (Refined)."),
      line("18:10:00", "Vectron has asked you to join the instance: The Ruins of Sebilis 4 (Refined).        Would you like to join? Accepting will incur you a charge or replay timer."),
      line("18:10:05", "Rahh has been added to The Ruins of Sebilis."),
      line("18:10:06", "You have entered The Ruins of Sebilis 4 (Refined)."),
      line("18:40:00", "Rahh has been removed from Karnor's Castle."),
      line("18:41:00", "You have completed the Dungeon Crawl and earned reward loot!")
    ].join("\n")
    expect(parseLog(text.replace(/\n/g, "\r\n"))).toEqual(parseLog(text))
  })
})

describe("stale instance timers", () => {
  const firstRun = [
    line("18:00:00", "You have entered Karnor's Castle 4 (Refined)."),
    line("18:01:00", "You have slain skeletal warlord!")
  ]

  it("clears instance timers when the active character creates, joins, or leaves that zone", () => {
    const created = feed(tracker(), [...firstRun, line("18:20:00", "Player Rahh creating instance Karnor's Castle 9657.")])
    expect(created.view(at("18:20:10")).timers).toEqual([])

    const added = feed(tracker(), [
      line("18:00:00", "You have entered The Ruins of Sebilis 4 (Refined)."),
      line("18:01:00", "You have slain froglok bartender!"),
      line("18:20:00", "Rahh has been added to The Ruins of Sebilis.")
    ])
    expect(added.view(at("18:20:10")).timers).toEqual([])

    const removed = feed(tracker(), [...firstRun, line("18:20:00", "Rahh has been removed from Karnor's Castle.")])
    expect(removed.view(at("18:20:10")).timers).toEqual([])
  })

  it("does not clear for another character, an unrelated zone, or the open-world base zone", () => {
    const other = feed(tracker(), [...firstRun, line("18:20:00", "Player Vectron creating instance Karnor's Castle 1111.")])
    expect(other.view(at("18:20:10")).timers.map((row) => row.mob)).toEqual(["skeletal warlord"])

    const elsewhere = feed(tracker(), [...firstRun, line("18:20:00", "Player Rahh creating instance The Ruins of Sebilis 2222.")])
    expect(elsewhere.view(at("18:20:10")).timers.map((row) => row.place)).toEqual(["Karnor's Castle · 4 · Refined"])

    const open = feed(tracker(), [
      line("18:00:00", "You have entered Karnor's Castle."),
      line("18:01:00", "You have slain skeletal warlord!"),
      line("18:02:00", "You have entered Karnor's Castle 4 (Refined)."),
      line("18:03:00", "You have slain skeletal warlord!"),
      line("18:20:00", "Rahh has been removed from Karnor's Castle.")
    ])
    const places = open.view(at("18:20:10")).timers.map((row) => row.place).sort()
    expect(places).toEqual(["Karnor's Castle"])
  })

  it("does not learn a respawn across a new instance of the same place", () => {
    const book = emptySpawnBook()
    const spawn = new SpawnTracker(CATALOG, book)
    feed(spawn, [
      line("18:00:00", "You have entered The Ruins of Sebilis 4 (Refined)."),
      line("18:01:00", "You have slain froglok bartender!"),
      line("18:05:00", "Player Rahh creating instance The Ruins of Sebilis 3333."),
      line("18:05:01", "You have entered The Ruins of Sebilis 4 (Refined)."),
      line("18:06:00", "froglok bartender hits YOU for 40 points of damage.")
    ])
    expect(book.gaps).toEqual({})
  })
})

describe("Dungeon Crawl mode", () => {
  it("skips new timers and respawn alerts while muted inside the crawl", () => {
    const spawn = feed(tracker(), [line("18:00:00", "You have entered Kaesora 4 (Refined).")])
    spawn.setCrawl(true, at("18:00:10"))
    feed(spawn, [line("18:01:00", "You have slain Xalgoz!")])
    const view = spawn.view(at("18:20:00"))
    expect(view.crawl).toMatchObject({ on: true, muted: true, place: "Kaesora · 4 · Refined" })
    expect(view.timers).toEqual([])
    expect(spawn.due(at("18:20:00"))).toEqual([])
  })

  it("arms in the base zone and binds to the next instance", () => {
    const spawn = feed(tracker(), [line("17:59:00", "You have entered Kaesora.")])
    spawn.setCrawl(true, at("17:59:10"))
    expect(spawn.view(at("17:59:20")).crawl).toMatchObject({ on: true, armed: true, muted: false })
    feed(spawn, [line("18:00:00", "You have entered Kaesora 4 (Refined)."), line("18:01:00", "You have slain Xalgoz!")])
    expect(spawn.view(at("18:01:10")).crawl).toMatchObject({ on: true, armed: false, muted: true, place: "Kaesora · 4 · Refined" })
    expect(spawn.view(at("18:01:10")).timers).toEqual([])
  })

  it("pauses outside the crawl and mutes again on re-entry within three hours", () => {
    const spawn = feed(tracker(), [line("18:00:00", "You have entered Kaesora 4 (Refined).")])
    spawn.setCrawl(true, at("18:00:10"))
    feed(spawn, [line("18:10:00", "You have entered Cabilis.")])
    expect(spawn.view(at("18:10:10")).crawl).toMatchObject({ on: true, paused: true, muted: false })
    feed(spawn, [
      line("18:11:00", "You have entered The Field of Bone."),
      line("18:12:00", "You have slain a scaled wolf!")
    ])
    feed(spawn, [line("18:40:00", "You have entered Kaesora 4 (Refined)."), line("18:41:00", "You have slain Xalgoz!")])
    expect(spawn.view(at("18:41:10")).crawl).toMatchObject({ on: true, muted: true })
    expect(spawn.view(at("18:41:10")).timers).toEqual([])
  })

  it("clears on a live completion, instance removal, three hours, or a manual toggle", () => {
    const live = feed(tracker(), [line("18:00:00", "You have entered Kaesora 4 (Refined).")])
    live.setCrawl(true, at("18:00:10"))
    feed(live, [line("18:30:00", "You have completed the Dungeon Crawl and earned reward loot!")], { live: true })
    expect(live.view(at("18:30:10")).crawl.on).toBe(false)

    const stale = feed(tracker(), [line("18:00:00", "You have entered Kaesora 4 (Refined).")])
    stale.setCrawl(true, at("18:20:00"))
    feed(stale, [line("18:10:00", "You have completed the Dungeon Crawl and earned reward loot!")], { live: false })
    expect(stale.view(at("18:20:10")).crawl.on).toBe(true)

    const removed = feed(tracker(), [line("18:00:00", "You have entered Kaesora 4 (Refined).")])
    removed.setCrawl(true, at("18:00:10"))
    feed(removed, [line("18:30:00", "Rahh has been removed from Kaesora.")])
    expect(removed.view(at("18:30:10")).crawl.on).toBe(false)

    const timed = feed(tracker(), [line("18:00:00", "You have entered Kaesora 4 (Refined).")])
    timed.setCrawl(true, at("18:00:10"))
    expect(timed.view(at("18:00:10") + CRAWL_MS).crawl.on).toBe(false)

    const manual = feed(tracker(), [line("18:00:00", "You have entered Kaesora 4 (Refined).")])
    manual.setCrawl(true, at("18:00:10"))
    manual.setCrawl(false, at("18:05:00"))
    expect(manual.view(at("18:05:10")).crawl.on).toBe(false)
  })

  it("does not treat crawl kills as respawn learning", () => {
    const book = emptySpawnBook()
    const spawn = new SpawnTracker(CATALOG, book)
    feed(spawn, [line("18:00:00", "You have entered Kaesora 4 (Refined).")])
    spawn.setCrawl(true, at("18:00:10"))
    feed(spawn, [
      line("18:01:00", "You have slain Xalgoz!"),
      line("18:20:00", "Xalgoz hits YOU for 90 points of damage.")
    ])
    expect(book.gaps).toEqual({})
  })

  it("leaves Session totals alone when the completion line is folded", () => {
    const session = new Session("Rahh", [])
    for (const ev of parseLog([
      line("18:00:00", "You have entered Kaesora 4 (Refined)."),
      line("18:01:00", "You have slain a froglok shin knight!"),
      line("18:02:00", "You have completed the Dungeon Crawl and earned reward loot!"),
      line("18:02:00", "You gained reward experience from the Dungeon Crawl!")
    ].join("\n"))) session.apply(ev)
    expect(session.exportHistory().kills).toBe(1)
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

async function boot(text: string) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "chron-crawl-"))
  const file = path.join(dir, "eqlog_Rahh_freeport.txt")
  writeFileSync(file, text)
  mkdirSync(path.join(dir, "data"), { recursive: true })
  const host = new Host({ userData: path.join(dir, "data"), dataDir: DATA, logPath: file, network: false })
  hosts.push({ host, dir })
  await host.start()
  await host.whenIdle()
  await host.whenHistoryIdle()
  return { host, file }
}

describe("the host crawl toggle", () => {
  it("does not leave crawl mode on after replaying a finished crawl", async () => {
    const text = [
      line("18:00:00", "You have entered Kaesora 4 (Refined)."),
      line("18:01:00", "You have slain Xalgoz!"),
      line("18:30:00", "You have completed the Dungeon Crawl and earned reward loot!"),
      line("18:31:00", "You have entered Cabilis.")
    ].join("\n") + "\n"
    const { host } = await boot(text)
    expect(host.snapshot().spawns.crawl.on).toBe(false)
  })

  it("mutes spawn alerts while crawl mode is on, and clears timers on instance create", async () => {
    const now = Date.now()
    const clock = (ago: number) => {
      const d = new Date(now - ago)
      const [day, month, date] = d.toString().split(" ")
      return `[${day} ${month} ${date} ${d.toTimeString().slice(0, 8)} ${d.getFullYear()}]`
    }
    const text = `${clock(500_000)} You have entered Kaesora 4 (Refined).\n${clock(490_000)} You have slain Xalgoz!\n`
    const { host, file } = await boot(text)
    expect(host.snapshot().spawns.timers[0]).toMatchObject({ mob: "Xalgoz", here: true })
    await host.command({ type: "spawn-crawl", on: true })
    expect(host.snapshot().spawns.crawl).toMatchObject({ on: true, muted: true })
    ;(host as unknown as { warnSpawns(): void }).warnSpawns()
    expect(host.snapshot().alertQueue.flatMap((batch) => batch.plays.map((play) => play.speech))).toEqual([])

    host.close()
    const cleared = await boot(`${text}${clock(1_000)} Player Rahh creating instance Kaesora 4444.\n`)
    expect(cleared.host.snapshot().spawns.timers.filter((row) => row.place.includes(" · "))).toEqual([])
  })
})
