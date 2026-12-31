import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"
import { Host } from "../src/main/host"
import { thinOverlaySnapshot } from "../src/main/overlaySnapshot"
import { parseLine, parseLog } from "../src/shared/parse"
import { classifyInstance, CRAWL_RECORD_CAP, emptySpawnBook, respawnCatalog, SpawnTracker } from "../src/shared/spawns"
import { type ZoneHit } from "../src/shared/zones"
import { overlayPaintKey, snapshotPaintKey } from "../src/renderer/paintSkip"
import { readFileSync } from "node:fs"
import type { Snapshot } from "../src/shared/view"

const DATA = path.join(__dirname, "..", "data")
const CATALOG = respawnCatalog(JSON.parse(readFileSync(path.join(DATA, "respawns.json"), "utf8")))

const stamp = (clock: string, day = "Thu Dec 24") => `[${day} ${clock} 2026]`
const line = (clock: string, body: string, day = "Thu Dec 24") => `${stamp(clock, day)} ${body}`
const at = (clock: string, day = "Thu Dec 24") => parseLine(`${stamp(clock, day)} You have entered Crushbone.`)!.t

function tracker() {
  return new SpawnTracker(CATALOG, emptySpawnBook())
}

function feed(spawn: SpawnTracker, rows: string[], opts: { live?: boolean } = {}) {
  let zone: ZoneHit | null = spawn.zone
  for (const raw of rows) {
    const ev = parseLog(raw)[0]
    if (!ev) continue
    if (ev.kind === "zone") zone = ev.zone
    spawn.note(ev, { zone, credited: ev.kind === "death", character: "Tessa", live: opts.live !== false })
  }
  return spawn
}

const hosts: { host: Host; dir: string }[] = []
afterEach(() => {
  vi.useRealTimers()
  for (const { host, dir } of hosts.splice(0)) {
    host.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

async function boot(text: string, dir = mkdtempSync(path.join(os.tmpdir(), "chron-crawl-review-")), maxRead?: number) {
  const file = path.join(dir, "eqlog_Tessa_freeport.txt")
  if (!text.startsWith("REUSE")) writeFileSync(file, text)
  mkdirSync(path.join(dir, "data"), { recursive: true })
  const host = new Host({ userData: path.join(dir, "data"), dataDir: DATA, logPath: file, network: false, maxRead })
  hosts.push({ host, dir })
  await host.start()
  await host.whenIdle()
  await host.whenHistoryIdle()
  return { host, file, dir }
}

async function restart(dir: string, file: string) {
  const host = new Host({ userData: path.join(dir, "data"), dataDir: DATA, logPath: file, network: false })
  hosts.push({ host, dir })
  await host.start()
  await host.whenIdle()
  await host.whenHistoryIdle()
  return host
}

describe("classifyInstance", () => {
  it.each([
    [{ created: true, createId: null, zone: "Veeshan's Peak" }, "raid"],
    [{ raidMessage: true, zone: "Veeshan's Peak" }, "raid"],
    [{ created: true, createId: 12, zone: "Kaesora" }, "undecided"],
    [{ zoneIn: "Kaesora 4 (Refined)" }, "crawl"],
    [{ zoneIn: "Kaesora - Solo 4 (Refined)" }, "normal"],
    [{ zoneIn: "Kaesora - Group 2 (Adaptive)" }, "normal"],
    [{ zoneIn: "The Field of Bone 0 (Normal)" }, "normal"],
    [{ zoneIn: "Kaesora" }, "undecided"],
    [{ zoneIn: "Kaesora 22 (Refined)" }, "undecided"],
    [{ zoneIn: "Kaesora 4" }, "undecided"],
    [{ suffix: "solo", zone: "Kaesora" }, "normal"]
  ] as const)("classifies %j as %s", (input, want) => {
    expect(classifyInstance(input)).toBe(want)
  })
})

describe("raid add, open world, and manual off", () => {
  it("keeps raid mute when the add line follows a raid create, with and without a Solo suffix", () => {
    for (const zoneIn of ["You have entered Veeshan's Peak - Solo 2 (Adaptive).", "You have entered Veeshan's Peak 2 (Adaptive)."]) {
      const spawn = feed(tracker(), [
        line("18:00:00", "You have entered The Dreadlands."),
        line("18:00:01", "Player Tessa creating instance Veeshan's Peak."),
        line("18:00:02", "Tessa has been added to Veeshan's Peak."),
        line("18:00:10", zoneIn),
        line("18:01:00", "You have slain Venril Sathir!")
      ])
      expect(spawn.view(at("18:01:10")).crawl).toMatchObject({ raidInstance: true, raidMuted: true, on: false, records: [] })
      expect(spawn.view(at("18:01:10")).timers).toEqual([])
    }
  })

  it("does not mute open-world Kaesora when a raid is created there, and does not stay muted after leaving", () => {
    const spawn = feed(tracker(), [
      line("18:00:00", "You have entered Kaesora."),
      line("18:01:00", "You have slain Xalgoz!"),
      line("18:02:00", "Player Tessa creating instance Kaesora.")
    ])
    const camping = spawn.view(at("18:02:10"))
    expect(camping.crawl).toMatchObject({ raidInstance: true, raidMuted: false, on: false })
    expect(camping.timers.map((row) => row.mob)).toEqual(["Xalgoz"])
    expect(camping.timers[0].paused).toBe(false)

    feed(spawn, [
      line("18:03:00", "You have entered Kaesora - Solo 2 (Adaptive)."),
      line("18:04:00", "You have slain a sentry!")
    ])
    expect(spawn.view(at("18:04:10")).crawl.raidMuted).toBe(true)

    feed(spawn, [
      line("18:20:00", "You have entered Kaesora."),
      line("18:21:00", "You have slain Xalgoz!")
    ])
    const back = spawn.view(at("18:21:10"))
    expect(back.crawl).toMatchObject({ raidInstance: false, raidMuted: false, records: [] })
    expect(back.timers.some((row) => row.mob === "Xalgoz" && !row.paused)).toBe(true)
  })

  it("drops an auto crawl when a raid message arrives for that zone", () => {
    const spawn = feed(tracker(), [
      line("18:00:00", "Tessa has been added to Veeshan's Peak."),
      line("18:00:10", "You have entered Veeshan's Peak 2 (Adaptive)."),
      line("18:00:12", "You cannot leave this Raid instance while in combat.")
    ])
    expect(spawn.view(at("18:00:20")).crawl).toMatchObject({ on: false, raidMuted: true, records: [] })
  })

  it("reads the raid create, add, and open-world return the same with CRLF", () => {
    const rows = [
      line("18:00:00", "You have entered Kaesora."),
      line("18:00:01", "Player Tessa creating instance Kaesora."),
      line("18:00:02", "Tessa has been added to Kaesora."),
      line("18:00:10", "You have entered Kaesora - Solo."),
      line("18:20:00", "You have entered Kaesora.")
    ]
    expect(parseLog(rows.join("\r\n"))).toEqual(parseLog(rows.join("\n")))
    const spawn = tracker()
    let zone: ZoneHit | null = null
    for (const ev of parseLog(rows.join("\r\n"))) {
      if (ev.kind === "zone") zone = ev.zone
      spawn.note(ev, { zone, credited: false, character: "Tessa", live: true })
    }
    expect(spawn.view(at("18:20:10")).crawl).toMatchObject({ raidInstance: false, raidMuted: false, records: [] })
  })
})

describe("restart and replay", () => {
  it("does not duplicate chest loot, abandon a mid-crawl, or undo a manual off", async () => {
    const finished = [
      line("18:00:00", "You have entered Kaesora."),
      line("18:00:01", "Player Tessa creating instance Kaesora 2875."),
      line("18:00:02", "Tessa has been added to Kaesora."),
      line("18:00:10", "You have entered Kaesora 4 (Refined)."),
      line("18:30:00", "You have completed the Dungeon Crawl and earned reward loot!"),
      line("18:30:00", "You looted 4 Mote of Major Potential from Reward Chest and stored it in your currency"),
      line("18:30:00", "You looted 2 Fragment of Major Potential from Reward Chest and stored it in your currency"),
      line("18:31:00", "You have entered Cabilis.")
    ].join("\n") + "\n"
    const first = await boot(finished)
    expect(first.host.snapshot().spawns.crawl.records[0]).toMatchObject({ motes: 4, fragments: 2, outcome: "completed" })
    first.host.flushSettings()
    first.host.close()
    const second = await restart(first.dir, first.file)
    expect(second.snapshot().spawns.crawl.records).toHaveLength(1)
    expect(second.snapshot().spawns.crawl.records[0]).toMatchObject({ motes: 4, fragments: 2, outcome: "completed" })
    second.flushSettings()
    second.close()
    const third = await restart(first.dir, first.file)
    expect(third.snapshot().spawns.crawl.records[0]).toMatchObject({ motes: 4, fragments: 2 })

    const recent = (ago: number) => {
      const d = new Date(Date.now() - ago)
      const [day, month, date] = d.toString().split(" ")
      return `[${day} ${month} ${date} ${d.toTimeString().slice(0, 8)} ${d.getFullYear()}]`
    }
    const mid = [
      `${recent(120_000)} Player Tessa creating instance Kaesora 2875.`,
      `${recent(118_000)} Tessa has been added to Kaesora.`,
      `${recent(110_000)} You have entered Kaesora 4 (Refined).`
    ].join("\n") + "\n"
    const open = await boot(mid)
    expect(open.host.snapshot().spawns.crawl).toMatchObject({ on: true, muted: true })
    open.host.flushSettings()
    open.host.close()
    const resumed = await restart(open.dir, open.file)
    expect(resumed.snapshot().spawns.crawl).toMatchObject({ on: true, muted: true })
    expect(resumed.snapshot().spawns.crawl.records[0]).toMatchObject({ outcome: "open", zone: "Kaesora" })
    appendFileSync(open.file, `${recent(5_000)} You have completed the Dungeon Crawl and earned reward loot!\n${recent(5_000)} You looted 4 Mote of Major Potential from Reward Chest and stored it in your currency\n`)
    await vi.waitFor(() => {
      expect(resumed.snapshot().spawns.crawl.records[0]).toMatchObject({ outcome: "completed", motes: 4 })
    }, { timeout: 6000 })

    const manual = await boot(mid)
    await manual.host.command({ type: "spawn-crawl", on: false })
    expect(manual.host.snapshot().spawns.crawl.on).toBe(false)
    manual.host.flushSettings()
    manual.host.close()
    const stayed = await restart(manual.dir, manual.file)
    expect(stayed.snapshot().spawns.crawl.on).toBe(false)
    expect(stayed.snapshot().spawns.crawl.raidMuted).toBe(false)

    const raid = [
      `${recent(90_000)} Player Tessa creating instance Veeshan's Peak.`,
      `${recent(88_000)} Tessa has been added to Veeshan's Peak.`,
      `${recent(80_000)} You have entered Veeshan's Peak - Solo.`
    ].join("\n") + "\n"
    const raidBoot = await boot(raid)
    expect(raidBoot.host.snapshot().spawns.crawl.raidMuted).toBe(true)
    await raidBoot.host.command({ type: "spawn-crawl", on: false })
    expect(raidBoot.host.snapshot().spawns.crawl.raidMuted).toBe(false)
    raidBoot.host.flushSettings()
    raidBoot.host.close()
    const raidAgain = await restart(raidBoot.dir, raidBoot.file)
    expect(raidAgain.snapshot().spawns.crawl).toMatchObject({ raidMuted: false, raidInstance: false, records: [] })
  })

  it("replays a CRLF finished crawl across a restart without adding motes again", async () => {
    const text = [
      line("18:00:00", "Player Tessa creating instance Kaesora 2875."),
      line("18:00:10", "You have entered Kaesora 4 (Refined)."),
      line("18:30:00", "You have completed the Dungeon Crawl and earned reward loot!"),
      line("18:30:00", "You looted 4 Mote of Major Potential from Reward Chest and stored it in your currency")
    ].join("\r\n") + "\r\n"
    const first = await boot(text)
    first.host.flushSettings()
    first.host.close()
    const again = await restart(first.dir, first.file)
    expect(again.snapshot().spawns.crawl.records[0]).toMatchObject({ motes: 4, outcome: "completed" })
  })
})

describe("record repair, history boundary, and suppression", () => {
  it("reopens an abandoned crawl when completion arrives after a manual off or three hours", () => {
    const spawn = feed(tracker(), [
      line("18:00:00", "Player Tessa creating instance Kaesora 2875."),
      line("18:00:10", "You have entered Kaesora 4 (Refined).")
    ])
    spawn.setCrawl(false, at("18:05:00"))
    feed(spawn, [
      line("18:30:00", "You have completed the Dungeon Crawl and earned reward loot!"),
      line("18:30:00", "You looted 3 Mote of Major Potential from Reward Chest and stored it in your currency")
    ])
    expect(spawn.view(at("18:30:10")).crawl.records).toHaveLength(1)
    expect(spawn.view(at("18:30:10")).crawl.records[0]).toMatchObject({ outcome: "completed", motes: 3 })

    const long = feed(tracker(), [
      line("18:00:00", "Player Tessa creating instance Kaesora 99."),
      line("18:00:10", "You have entered Kaesora 4 (Refined).")
    ])
    long.setLogReplay(true)
    long.view(at("22:10:00"))
    expect(long.view(at("18:10:00")).crawl.on).toBe(true)
    long.setLogReplay(false)
    long.view(at("21:10:00"))
    expect(long.view(at("21:10:10")).crawl.on).toBe(false)
    feed(long, [line("21:20:00", "You have completed the Dungeon Crawl and earned reward loot!")])
    expect(long.view(at("21:20:10")).crawl.records.filter((row) => row.zone === "Kaesora")).toHaveLength(1)
    expect(long.view(at("21:20:10")).crawl.records[0].outcome).toBe("completed")
  })

  it("carries a crawl whose create is in older history and whose completion is in the tail", () => {
    const older = feed(tracker(), [
      line("17:00:01", "Player Tessa creating instance Kaesora 1111."),
      line("17:00:10", "You have entered Kaesora 4 (Refined).")
    ], { live: false })
    const live = feed(tracker(), [
      line("17:25:00", "You have completed the Dungeon Crawl and earned reward loot!"),
      line("17:25:00", "You looted 2 Mote of Major Potential from Reward Chest and stored it in your currency")
    ])
    live.absorb(older)
    const records = live.view(at("17:25:10")).crawl.records
    expect(records).toHaveLength(1)
    expect(records[0]).toMatchObject({ outcome: "completed", motes: 2, zone: "Kaesora" })
    expect(live.view(at("17:25:10")).crawl.on).toBe(false)
  })

  it("keeps a manual armed crawl on after a Solo removal", () => {
    const spawn = feed(tracker(), [line("17:59:00", "You have entered Kaesora.")])
    spawn.setCrawl(true, at("17:59:10"))
    feed(spawn, [line("17:59:20", "Tessa has been removed from Kaesora - Solo.")])
    expect(spawn.view(at("17:59:30")).crawl).toMatchObject({ on: true, armed: true, auto: false })
  })

  it("detects a later crawl in a zone after leaving it following a manual off", () => {
    const spawn = feed(tracker(), [
      line("18:00:00", "Player Tessa creating instance Kaesora 2875."),
      line("18:00:10", "You have entered Kaesora 4 (Refined).")
    ])
    spawn.setCrawl(false, at("18:05:00"))
    feed(spawn, [
      line("18:06:00", "Tessa has been removed from Kaesora."),
      line("18:10:00", "Mira has asked you to join the instance: Kaesora 4 (Refined).        Would you like to join? Accepting will incur you a charge or replay timer."),
      line("18:10:05", "Tessa has been added to Kaesora."),
      line("18:10:10", "You have entered Kaesora 4 (Refined).")
    ])
    expect(spawn.view(at("18:10:20")).crawl).toMatchObject({ on: true, muted: true })
  })
})

describe("paint keys and record cap", () => {
  it("keeps the spawns and overlay paint keys stable when only elapsed time changes", () => {
    const crawl = {
      on: true, armed: false, paused: false, muted: true, place: "Kaesora · 4 · Refined", zone: "Kaesora",
      activatedAt: 1, auto: true, pending: false, pendingZone: "", startedAt: 1, elapsedMs: 1000,
      records: [], raidInstance: false, raidMuted: false, raidZone: ""
    }
    const snap = {
      tab: "spawns",
      spawns: { timers: [], recent: [], learned: [], zone: "Kaesora", zoneSeconds: null, warnSec: 60, hereOnly: true, crawl },
      meter: { dps: 0, healing: 0, damage: 0, duration: 0, label: "", lines: [] },
      zoneDetail: { dps: 0, healing: 0, damage: 0, duration: 0, label: "", lines: [] },
      buffs: [],
      debuffs: [],
      classes: [],
      whoClasses: [],
      alerts: [],
      logs: [],
      tells: { messages: [], threads: [] },
      logPath: "eqlog_Tessa_freeport.txt"
    } as unknown as Snapshot
    const later = { ...snap, spawns: { ...snap.spawns, crawl: { ...crawl, elapsedMs: 9000 } } }
    expect(overlayPaintKey(later, "buffs", "damage", "fight", "all")).toBe(overlayPaintKey(snap, "buffs", "damage", "fight", "all"))
    expect(snapshotPaintKey(later, "spawns")).toBe(snapshotPaintKey(snap, "spawns"))
    const thin = thinOverlaySnapshot({ ...snap, theme: "dark", overlayLocked: false, fileLive: true, berserk: null } as Snapshot)
    expect(thin.spawns.crawl.records).toEqual([])
  })

  it("caps saved crawl history at 200", () => {
    const spawn = tracker()
    for (let i = 0; i < CRAWL_RECORD_CAP + 5; i++) {
      const start = at("10:00:00") + i * 60_000
      feed(spawn, [
        `[Thu Dec 24 ${new Date(start).toTimeString().slice(0, 8)} 2026] Player Tessa creating instance Kaesora ${1000 + i}.`,
        `[Thu Dec 24 ${new Date(start + 1000).toTimeString().slice(0, 8)} 2026] You have entered Kaesora 4 (Refined).`,
        `[Thu Dec 24 ${new Date(start + 2000).toTimeString().slice(0, 8)} 2026] You have completed the Dungeon Crawl and earned reward loot!`
      ])
    }
    expect(spawn.saved().crawl?.records).toHaveLength(CRAWL_RECORD_CAP)
    expect(spawn.crawlRecordsView()).toHaveLength(CRAWL_RECORD_CAP)
  })
})

describe("host raid mute control", () => {
  it("turns raid mute off from the spawn-crawl command and does not record the raid", async () => {
    const recent = (ago: number) => {
      const d = new Date(Date.now() - ago)
      const [day, month, date] = d.toString().split(" ")
      return `[${day} ${month} ${date} ${d.toTimeString().slice(0, 8)} ${d.getFullYear()}]`
    }
    const text = [
      `${recent(90_000)} Player Tessa creating instance Veeshan's Peak.`,
      `${recent(88_000)} Tessa has been added to Veeshan's Peak.`,
      `${recent(80_000)} You have entered Veeshan's Peak - Solo 2 (Adaptive).`
    ].join("\n") + "\n"
    const { host } = await boot(text)
    expect(host.snapshot().spawns.crawl).toMatchObject({ raidMuted: true, on: false, records: [] })
    await host.command({ type: "spawn-crawl", on: true })
    expect(host.snapshot().spawns.crawl).toMatchObject({ raidMuted: true, on: false, records: [] })
    await host.command({ type: "spawn-crawl", on: false })
    expect(host.snapshot().spawns.crawl).toMatchObject({ raidMuted: false, raidInstance: false, on: false, records: [] })
  })
})

describe("replay timers, re-read, and raid binding", () => {
  const recent = (ago: number) => {
    const d = new Date(Date.now() - ago)
    const [day, month, date] = d.toString().split(" ")
    return `[${day} ${month} ${date} ${d.toTimeString().slice(0, 8)} ${d.getFullYear()}]`
  }

  it("keeps cleared instance and raid timers cleared after a restart", async () => {
    const normal = [
      `${recent(180_000)} You have entered Karnor's Castle - Solo 4 (Refined).`,
      `${recent(170_000)} You have slain Drusella Sathir!`,
      `${recent(160_000)} Tessa has been removed from Karnor's Castle - Solo.`,
      `${recent(150_000)} You have entered Cabilis.`
    ].join("\n") + "\n"
    const first = await boot(normal)
    expect(first.host.snapshot().spawns.timers.filter((row) => row.mob === "Drusella Sathir")).toEqual([])
    first.host.flushSettings()
    first.host.close()
    const again = await restart(first.dir, first.file)
    expect(again.snapshot().spawns.timers.filter((row) => row.mob === "Drusella Sathir")).toEqual([])

    const raid = [
      `${recent(180_000)} Player Tessa creating instance Veeshan's Peak.`,
      `${recent(178_000)} Tessa has been added to Veeshan's Peak.`,
      `${recent(170_000)} You have entered Veeshan's Peak - Solo 2 (Adaptive).`,
      `${recent(160_000)} You have slain Xalgoz!`,
      `${recent(150_000)} Tessa has been removed from Veeshan's Peak - Solo.`,
      `${recent(140_000)} You have entered Cabilis.`
    ].join("\r\n") + "\r\n"
    const raidBoot = await boot(raid)
    expect(raidBoot.host.snapshot().spawns.timers.filter((row) => row.mob === "Xalgoz")).toEqual([])
    raidBoot.host.flushSettings()
    raidBoot.host.close()
    const raidAgain = await restart(raidBoot.dir, raidBoot.file)
    expect(raidAgain.snapshot().spawns.timers.filter((row) => row.mob === "Xalgoz")).toEqual([])
  })

  it("does not double chest loot or re-arm a manual off when the same log is read again", async () => {
    const text = [
      `${recent(180_000)} Player Tessa creating instance Kaesora 2875.`,
      `${recent(170_000)} You have entered Kaesora 4 (Refined).`,
      `${recent(120_000)} You have completed the Dungeon Crawl and earned reward loot!`,
      `${recent(120_000)} You looted 4 Mote of Major Potential from Reward Chest and stored it in your currency`
    ].join("\n") + "\n"
    const { host, file } = await boot(text)
    expect(host.snapshot().spawns.crawl.records[0]).toMatchObject({ motes: 4 })
    await host.command({ type: "select-log", path: file })
    await host.whenIdle()
    await host.whenHistoryIdle()
    expect(host.snapshot().spawns.crawl.records[0]).toMatchObject({ motes: 4 })
    await host.command({ type: "follow-newest", on: true })
    await host.whenIdle()
    await host.whenHistoryIdle()
    expect(host.snapshot().spawns.crawl.records[0]).toMatchObject({ motes: 4 })

    const open = [
      `${recent(90_000)} Player Tessa creating instance Kaesora 99.`,
      `${recent(80_000)} You have entered Kaesora 4 (Refined).`
    ].join("\n") + "\n"
    const manual = await boot(open)
    await manual.host.command({ type: "spawn-crawl", on: false })
    await manual.host.command({ type: "select-log", path: manual.file })
    await manual.host.whenIdle()
    await manual.host.whenHistoryIdle()
    expect(manual.host.snapshot().spawns.crawl.on).toBe(false)
  })

  it("does not bind raid mute on a bare open-world zone-in before the raid", () => {
    const spawn = feed(tracker(), [
      line("18:00:00", "You have entered Kaesora."),
      line("18:01:00", "Player Tessa creating instance Kaesora."),
      line("18:02:00", "You have entered Cabilis."),
      line("18:03:00", "You have entered Kaesora."),
      line("18:04:00", "You have slain Xalgoz!")
    ])
    const view = spawn.view(at("18:04:10"))
    expect(view.crawl).toMatchObject({ raidMuted: false, on: false })
    expect(view.timers.some((row) => row.mob === "Xalgoz" && !row.paused)).toBe(true)
    feed(spawn, [line("18:05:00", "You have entered Kaesora - Solo.")])
    expect(spawn.view(at("18:05:10")).crawl.raidMuted).toBe(true)
  })

  it("resumes raid mute after dying and zoning back into the same raid", () => {
    const spawn = feed(tracker(), [
      line("18:00:00", "Player Tessa creating instance Veeshan's Peak."),
      line("18:00:10", "You have entered Veeshan's Peak - Solo 2 (Adaptive)."),
      line("18:05:00", "You have entered Cabilis."),
      line("18:06:00", "You have entered Veeshan's Peak - Solo 2 (Adaptive)."),
      line("18:07:00", "You have slain Venril Sathir!")
    ])
    expect(spawn.view(at("18:07:10")).crawl).toMatchObject({ raidMuted: true, records: [] })
    expect(spawn.view(at("18:07:10")).timers).toEqual([])
  })

  it("starts the three hour raid limit at the zone-in", () => {
    const spawn = feed(tracker(), [
      line("18:00:00", "Player Tessa creating instance Veeshan's Peak."),
      line("18:05:00", "You have entered Veeshan's Peak - Solo.")
    ])
    expect(spawn.view(at("21:02:00")).crawl.raidMuted).toBe(true)
  })

  it("confirms a crawl when the create is in older history and the zone-in is in the tail", () => {
    const older = feed(tracker(), [line("17:00:01", "Player Tessa creating instance Kaesora 1111.")], { live: false })
    const live = feed(tracker(), [line("17:00:10", "You have entered Kaesora 4 (Refined).")])
    live.absorb(older)
    expect(live.view(at("17:00:20")).crawl).toMatchObject({ on: true, muted: true, pending: false })
  })

  it("does not let a Solo removal cancel a crawl confirmed by a no-suffix zone-in", () => {
    const spawn = feed(tracker(), [
      line("18:00:00", "Player Tessa creating instance Kaesora 10."),
      line("18:00:01", "Tessa has been removed from Kaesora - Solo."),
      line("18:00:10", "You have entered Kaesora 4 (Refined).")
    ])
    expect(spawn.view(at("18:00:20")).crawl).toMatchObject({ on: true, muted: true })
    feed(spawn, [line("18:10:00", "Tessa has been removed from Kaesora - Solo.")])
    expect(spawn.view(at("18:10:10")).crawl).toMatchObject({ on: true, muted: true })
  })

  it("shows the instance place on a crawl started by hand before the zone-in", () => {
    const spawn = feed(tracker(), [
      line("18:00:00", "You have entered Kaesora."),
      line("18:00:02", "Player Tessa creating instance Kaesora 12.")
    ])
    spawn.setCrawl(true, at("18:00:05"))
    expect(spawn.view(at("18:00:06")).crawl.records[0]?.place || "").not.toContain("Refined")
    feed(spawn, [line("18:00:10", "You have entered Kaesora 4 (Refined).")])
    expect(spawn.view(at("18:00:20")).crawl.records[0]?.place).toBe("Kaesora · 4 · Refined")
  })

  it("does not let a leftover raid hold mute the next Group instance or crawl", () => {
    const left = feed(tracker(), [
      line("18:00:00", "Player Tessa creating instance Kaesora."),
      line("18:00:10", "You have entered Kaesora - Solo 2 (Adaptive)."),
      line("18:20:00", "You have entered Cabilis.")
    ])
    feed(left, [
      line("18:50:00", "Tessa has been added to Kaesora - Group."),
      line("18:50:10", "You have entered Kaesora - Group 2 (Adaptive)."),
      line("18:51:00", "You have slain Xalgoz!")
    ])
    expect(left.view(at("18:51:10")).crawl).toMatchObject({ raidMuted: false, on: false })
    expect(left.view(at("18:51:10")).timers.some((row) => row.mob === "Xalgoz")).toBe(true)

    const crawl = feed(tracker(), [
      line("18:00:00", "Player Tessa creating instance Kaesora."),
      line("18:00:10", "You have entered Kaesora - Solo."),
      line("18:20:00", "You have entered Cabilis."),
      line("18:50:00", "Tessa has been added to Kaesora."),
      line("18:50:10", "You have entered Kaesora 4 (Refined).")
    ])
    expect(crawl.view(at("18:50:20")).crawl).toMatchObject({ on: true, muted: true, raidMuted: false })

    const never = feed(tracker(), [
      line("18:00:00", "Player Tessa creating instance Kaesora."),
      line("21:10:00", "Tessa has been added to Kaesora - Group."),
      line("21:10:10", "You have entered Kaesora - Group 2 (Adaptive)."),
      line("21:11:00", "You have slain Xalgoz!")
    ])
    never.view(at("21:11:10"))
    expect(never.view(at("21:11:10")).crawl.raidMuted).toBe(false)
    expect(never.view(at("21:11:10")).timers.some((row) => row.mob === "Xalgoz")).toBe(true)
  })

  it("starts timers in a later Normal instance with the same label as a finished raid", () => {
    const spawn = feed(tracker(), [
      line("18:00:00", "Player Tessa creating instance Kaesora."),
      line("18:00:10", "You have entered Kaesora - Solo 2 (Adaptive)."),
      line("18:05:00", "You have slain Xalgoz!"),
      line("18:10:00", "Tessa has been removed from Kaesora - Solo."),
      line("18:20:00", "Player Tessa creating instance Kaesora 44."),
      line("18:20:10", "You have entered Kaesora - Solo 2 (Adaptive)."),
      line("18:21:00", "You have slain Xalgoz!")
    ])
    expect(spawn.view(at("18:21:10")).timers.some((row) => row.mob === "Xalgoz")).toBe(true)
  })

  it("does not keep a raid window open when the create is in history and the removal is in the tail", () => {
    const older = feed(tracker(), [
      line("17:00:00", "Player Tessa creating instance Kaesora."),
      line("17:00:10", "You have entered Kaesora - Solo 2 (Adaptive)."),
      line("17:05:00", "You have slain Xalgoz!")
    ], { live: false })
    const live = feed(tracker(), [
      line("17:10:00", "Tessa has been removed from Kaesora - Solo."),
      line("17:20:00", "Player Tessa creating instance Kaesora 55."),
      line("17:20:10", "You have entered Kaesora - Solo 2 (Adaptive)."),
      line("17:21:00", "You have slain Xalgoz!")
    ])
    live.absorb(older)
    expect(live.view(at("17:21:10")).timers.some((row) => row.mob === "Xalgoz")).toBe(true)
  })

  it("keeps crawl mute when the zone-in is long after the create", () => {
    const spawn = feed(tracker(), [
      line("18:00:00", "Player Tessa creating instance Kaesora 12."),
      line("20:30:00", "You have entered Kaesora 4 (Refined).")
    ])
    expect(spawn.view(at("21:05:00")).crawl).toMatchObject({ on: true, muted: true })
  })

  it("clears the raid manual-off flag when a later instance is joined", () => {
    const spawn = feed(tracker(), [
      line("18:00:00", "Player Tessa creating instance Veeshan's Peak."),
      line("18:00:10", "You have entered Veeshan's Peak - Solo.")
    ])
    spawn.setCrawl(false, at("18:05:00"))
    feed(spawn, [
      line("18:10:00", "Tessa has been added to Kaesora."),
      line("18:10:10", "You have entered Kaesora - Solo."),
      line("18:20:00", "Player Tessa creating instance Veeshan's Peak."),
      line("18:20:10", "You have entered Veeshan's Peak - Solo."),
      line("18:20:12", "You cannot leave this Raid instance while in combat.")
    ])
    expect(spawn.view(at("18:20:20")).crawl.raidMuted).toBe(true)
  })

  it("does not restore raid mute from history after a manual off", () => {
    const older = feed(tracker(), [
      line("17:00:00", "Player Tessa creating instance Veeshan's Peak."),
      line("17:00:10", "You have entered Veeshan's Peak - Solo.")
    ], { live: false })
    const live = feed(tracker(), [
      line("17:30:00", "Player Tessa creating instance Veeshan's Peak."),
      line("17:30:10", "You have entered Veeshan's Peak - Solo.")
    ])
    live.setCrawl(false, at("17:31:00"))
    live.absorb(older)
    expect(live.view(at("18:00:10")).crawl.raidMuted).toBe(false)
  })

  it("does not rewrite settings for plain combat lines", async () => {
    const { host, file, dir } = await boot(`${recent(30_000)} You have entered Crushbone.\n`)
    host.flushSettings()
    const settings = path.join(dir, "data", "settings.json")
    const before = readFileSync(settings, "utf8")
    appendFileSync(file, `${recent(5_000)} You try to slash a rat, but miss!\n`)
    await host.whenIdle()
    await new Promise((resolve) => setTimeout(resolve, 1200))
    expect(readFileSync(settings, "utf8")).toBe(before)
  })

  it("keeps a bare raid zone-in muted after the raid message through the host", async () => {
    const { host, file } = await boot(`${recent(40_000)} You have entered The Dreadlands.\n`)
    appendFileSync(file, `${recent(20_000)} Player Tessa creating instance Veeshan's Peak.\n${recent(15_000)} You have entered Veeshan's Peak.\n${recent(14_000)} You cannot leave this Raid instance while in combat.\n`)
    await vi.waitFor(() => {
      expect(host.snapshot().spawns.crawl).toMatchObject({ raidInstance: true, raidMuted: true, records: [] })
    }, { timeout: 6000 })
  })
})

describe("review 4 raid windows, pending, and history splits", () => {
  it("mutes a raid zoned into 11 or 30 minutes after the create", () => {
    for (const zoneIn of ["18:11:00", "18:30:00"]) {
      const spawn = feed(tracker(), [
        line("18:00:00", "Player Tessa creating instance Veeshan's Peak."),
        line(zoneIn, "You have entered Veeshan's Peak - Solo 2 (Adaptive)."),
        line("18:31:00", "You have slain Xalgoz!")
      ])
      expect(spawn.view(at("18:31:10")).crawl).toMatchObject({ raidInstance: true, raidMuted: true, records: [] })
      expect(spawn.view(at("18:31:10")).timers).toEqual([])
    }
  })

  it("keeps raid kills off the timer list after Resume and a restart", async () => {
    const recent = (ago: number) => {
      const d = new Date(Date.now() - ago)
      const [day, month, date] = d.toString().split(" ")
      return `[${day} ${month} ${date} ${d.toTimeString().slice(0, 8)} ${d.getFullYear()}]`
    }
    const text = [
      `${recent(180_000)} Player Tessa creating instance Kaesora.`,
      `${recent(170_000)} You have entered Kaesora - Solo 2 (Adaptive).`,
      `${recent(160_000)} You have slain Xalgoz!`
    ].join("\n") + "\n"
    const first = await boot(text)
    expect(first.host.snapshot().spawns.crawl.raidMuted).toBe(true)
    expect(first.host.snapshot().spawns.timers.filter((row) => row.mob === "Xalgoz")).toEqual([])
    await first.host.command({ type: "spawn-crawl", on: false })
    first.host.flushSettings()
    first.host.close()
    const again = await restart(first.dir, first.file)
    expect(again.snapshot().spawns.timers.filter((row) => row.mob === "Xalgoz")).toEqual([])
  })

  it("closes the previous raid window when a raid message names a different zone", () => {
    const spawn = feed(tracker(), [
      line("18:00:00", "Player Tessa creating instance Kaesora."),
      line("18:00:10", "You have entered Kaesora - Solo 2 (Adaptive)."),
      line("18:05:00", "You have slain Xalgoz!"),
      line("18:10:00", "You have entered Veeshan's Peak - Solo 2 (Adaptive)."),
      line("18:10:02", "You cannot leave this Raid instance while in combat."),
      line("18:20:00", "You have entered Kaesora - Solo 2 (Adaptive)."),
      line("18:21:00", "You have slain Xalgoz!")
    ])
    expect(spawn.view(at("18:21:10")).timers.some((row) => row.mob === "Xalgoz")).toBe(true)
  })

  it("clears a pending instance when Start was pressed before the create", () => {
    const spawn = feed(tracker(), [line("17:59:00", "You have entered Kaesora.")])
    spawn.setCrawl(true, at("17:59:10"))
    feed(spawn, [
      line("18:00:00", "Player Tessa creating instance Kaesora 11."),
      line("18:00:10", "You have entered Kaesora 4 (Refined)."),
      line("18:30:00", "You have completed the Dungeon Crawl and earned reward loot!"),
      line("18:31:00", "You have entered Cabilis."),
      line("18:40:00", "You have entered Kaesora 4 (Refined).")
    ])
    const view = spawn.view(at("18:40:10")).crawl
    expect(view).toMatchObject({ on: false, pending: false })
    expect(view.records.filter((row) => row.outcome === "open")).toEqual([])
    expect(view.records).toHaveLength(1)
    expect(view.records[0].outcome).toBe("completed")
  })

  it("opens the crawl row at the create time with auto set", () => {
    const spawn = feed(tracker(), [
      line("18:00:00", "Player Tessa creating instance Kaesora 12."),
      line("18:00:20", "You have entered Kaesora 4 (Refined)."),
      line("18:10:00", "You have completed the Dungeon Crawl and earned reward loot!")
    ])
    const row = spawn.saved().crawl?.records[0]
    expect(row).toMatchObject({
      start: at("18:00:00"),
      end: at("18:10:00"),
      durationMs: at("18:10:00") - at("18:00:00"),
      auto: true,
      outcome: "completed"
    })
    const open = feed(tracker(), [
      line("18:00:00", "Player Tessa creating instance Kaesora 12."),
      line("18:00:20", "You have entered Kaesora 4 (Refined).")
    ])
    expect(open.view(at("18:00:30")).crawl.startedAt).toBe(at("18:00:00"))
  })

  it("counts a manual Start from the click, not from the create", () => {
    const spawn = feed(tracker(), [
      line("18:00:00", "Player Tessa creating instance Kaesora 12."),
      line("18:00:10", "You have entered Kaesora.")
    ])
    spawn.setCrawl(true, at("20:40:00"))
    feed(spawn, [line("20:40:10", "You have entered Kaesora 4 (Refined).")])
    expect(spawn.view(at("21:10:00")).crawl).toMatchObject({ on: true, muted: true })
    expect(spawn.view(at("23:41:00")).crawl.on).toBe(false)
  })

  it("keeps a raid mute when the create, add, and zone-in are in older history", () => {
    const older = feed(tracker(), [
      line("17:00:00", "Player Tessa creating instance Kaesora."),
      line("17:00:02", "Tessa has been added to Kaesora."),
      line("17:00:10", "You have entered Kaesora - Solo 2 (Adaptive).")
    ], { live: false })
    const live = feed(tracker(), [line("17:05:00", "You have slain Xalgoz!")])
    live.absorb(older)
    expect(live.view(at("17:05:10")).crawl).toMatchObject({ raidMuted: true, records: [] })
    expect(live.view(at("17:05:10")).timers).toEqual([])
  })

  it("completes a crawl whose create and zone-in are in history and whose finish is in the tail", () => {
    const older = feed(tracker(), [
      line("17:00:00", "Player Tessa creating instance Kaesora 11."),
      line("17:00:10", "You have entered Kaesora 4 (Refined).")
    ], { live: false })
    const live = feed(tracker(), [
      line("17:25:00", "You have completed the Dungeon Crawl and earned reward loot!"),
      line("17:25:00", "You looted 2 Mote of Major Potential from Reward Chest and stored it in your currency"),
      line("17:26:00", "Tessa has been removed from Kaesora.")
    ])
    live.absorb(older)
    const records = live.view(at("17:26:10")).crawl.records
    expect(records).toHaveLength(1)
    expect(records[0]).toMatchObject({ outcome: "completed", motes: 2, start: at("17:00:00") })
    expect(records[0].durationMs).toBe(at("17:25:00") - at("17:00:00"))
  })

  it("completes a crawl whose create is in history and whose zone-in, finish, and leave are in the tail", () => {
    const older = feed(tracker(), [line("17:00:00", "Player Tessa creating instance Kaesora 11.")], { live: false })
    const live = feed(tracker(), [
      line("17:00:10", "You have entered Kaesora 4 (Refined)."),
      line("17:25:00", "You have completed the Dungeon Crawl and earned reward loot!"),
      line("17:26:00", "You have entered Cabilis.")
    ])
    live.absorb(older)
    const view = live.view(at("17:26:10")).crawl
    expect(view).toMatchObject({ on: false, pending: false })
    expect(view.records).toHaveLength(1)
    expect(view.records[0]).toMatchObject({ outcome: "completed", start: at("17:00:00") })
    expect(view.records[0].durationMs).toBe(at("17:25:00") - at("17:00:00"))
  })

  it("keeps a history raid muted through the host and completes a split crawl", async () => {
    const recent = (ago: number) => {
      const d = new Date(Date.now() - ago)
      const [day, month, date] = d.toString().split(" ")
      return `[${day} ${month} ${date} ${d.toTimeString().slice(0, 8)} ${d.getFullYear()}]`
    }
    const raidOlder = [
      `${recent(180_000)} Player Tessa creating instance Kaesora.`,
      `${recent(178_000)} Tessa has been added to Kaesora.`,
      `${recent(170_000)} You have entered Kaesora - Solo 2 (Adaptive).`
    ].join("\n") + "\n"
    const raidTail = `${recent(160_000)} You have slain Xalgoz!\n`
    const raid = await boot(raidOlder + raidTail, undefined, Buffer.byteLength(raidTail))
    expect(raid.host.snapshot().spawns.crawl.raidMuted).toBe(true)
    expect(raid.host.snapshot().spawns.timers.filter((row) => row.mob === "Xalgoz")).toEqual([])

    const crawlOlder = [
      `${recent(180_000)} Player Tessa creating instance Kaesora 11.`,
      `${recent(170_000)} You have entered Kaesora 4 (Refined).`
    ].join("\n") + "\n"
    const crawlTail = [
      `${recent(120_000)} You have completed the Dungeon Crawl and earned reward loot!`,
      `${recent(120_000)} You looted 2 Mote of Major Potential from Reward Chest and stored it in your currency`,
      `${recent(110_000)} Tessa has been removed from Kaesora.`
    ].join("\n") + "\n"
    const crawl = await boot(crawlOlder + crawlTail, undefined, Buffer.byteLength(crawlTail))
    expect(crawl.host.snapshot().spawns.crawl.records).toHaveLength(1)
    expect(crawl.host.snapshot().spawns.crawl.records[0]).toMatchObject({ outcome: "completed", motes: 2 })
  })

  it("does not start a crawl when history has the create and the tail removes it before the zone-in", () => {
    const older = feed(tracker(), [line("17:00:00", "Player Tessa creating instance Kaesora 11.")], { live: false })
    const live = feed(tracker(), [
      line("17:00:05", "Tessa has been removed from Kaesora."),
      line("17:00:10", "You have entered Kaesora 4 (Refined).")
    ])
    live.absorb(older)
    expect(live.view(at("17:00:20")).crawl).toMatchObject({ on: false, pending: false, records: [] })
  })

  it("clears the raid manual-off flag on a later add and raid message", () => {
    const spawn = feed(tracker(), [
      line("18:00:00", "Player Tessa creating instance Veeshan's Peak."),
      line("18:00:10", "You have entered Veeshan's Peak - Solo.")
    ])
    spawn.setCrawl(false, at("18:05:00"))
    feed(spawn, [
      line("18:10:00", "Tessa has been added to Veeshan's Peak."),
      line("18:10:10", "You have entered Veeshan's Peak - Solo."),
      line("18:10:12", "You cannot leave this Raid instance while in combat.")
    ])
    expect(spawn.view(at("18:10:20")).crawl.raidMuted).toBe(true)
  })

  it("closes an older raid window when saved state already ended that raid", () => {
    const rows = [
      line("17:00:00", "Player Tessa creating instance Kaesora."),
      line("17:00:10", "You have entered Kaesora - Solo 2 (Adaptive)."),
      line("17:05:00", "You have slain Xalgoz!"),
      line("17:10:00", "Tessa has been removed from Kaesora - Solo."),
      line("17:20:00", "Player Tessa creating instance Kaesora 55."),
      line("17:20:10", "You have entered Kaesora - Solo 2 (Adaptive)."),
      line("17:21:00", "You have slain Xalgoz!")
    ]
    const first = feed(tracker(), rows)
    const saved = first.saved()
    if (saved.crawl) saved.crawl.raidWindows = []
    const older = feed(tracker(), rows.slice(0, 3), { live: false })
    const live = new SpawnTracker(CATALOG, emptySpawnBook(), saved)
    feed(live, rows)
    live.absorb(older)
    const windows = live.saved().crawl?.raidWindows ?? []
    expect(windows.some((row) => row.end === 0)).toBe(false)
    expect(live.view(at("17:21:10")).timers.some((row) => row.mob === "Xalgoz")).toBe(true)
  })

  it("does not restore a saved raid mute from history after a manual off", () => {
    const rows = [
      line("17:00:00", "Player Tessa creating instance Veeshan's Peak."),
      line("17:00:10", "You have entered Veeshan's Peak - Solo."),
      line("17:20:00", "You have slain Xalgoz!")
    ]
    const first = feed(tracker(), rows)
    first.setCrawl(false, at("17:21:00"))
    const saved = first.saved()
    const older = feed(tracker(), rows.slice(0, 2), { live: false })
    const live = new SpawnTracker(CATALOG, emptySpawnBook(), saved)
    feed(live, rows)
    live.absorb(older)
    expect(live.view(at("17:30:00")).crawl.raidMuted).toBe(false)
  })

  it("refreshes the crawl history place after a manual Start and the zone-in", () => {
    const spawn = feed(tracker(), [
      line("18:00:00", "You have entered Kaesora."),
      line("18:00:02", "Player Tessa creating instance Kaesora 12.")
    ])
    spawn.setCrawl(true, at("18:00:05"))
    expect(spawn.crawlRecordsView()).toEqual([])
    const rev = spawn.crawlRecordsRevision()
    feed(spawn, [line("18:00:10", "You have entered Kaesora 4 (Refined).")])
    expect(spawn.crawlRecordsRevision()).toBeGreaterThan(rev)
    expect(spawn.crawlRecordsView()[0]?.place).toBe("Kaesora · 4 · Refined")
  })

  it("closes a raid window by zone when the next instance is created from another zone", () => {
    const spawn = feed(tracker(), [
      line("18:00:00", "Player Tessa creating instance Kaesora."),
      line("18:00:10", "You have entered Kaesora - Solo 2 (Adaptive)."),
      line("18:05:00", "You have slain Xalgoz!"),
      line("18:10:00", "You have entered Cabilis."),
      line("18:20:00", "Player Tessa creating instance Kaesora 44."),
      line("18:20:10", "You have entered Kaesora - Solo 2 (Adaptive)."),
      line("18:21:00", "You have slain Xalgoz!")
    ])
    expect(spawn.view(at("18:21:10")).timers.some((row) => row.mob === "Xalgoz")).toBe(true)
  })

  it("expires a raid that was created and never entered", () => {
    const spawn = feed(tracker(), [line("18:00:00", "Player Tessa creating instance Kaesora.")])
    spawn.view(at("21:10:00"))
    feed(spawn, [
      line("21:10:10", "You have entered Kaesora - Solo 2 (Adaptive)."),
      line("21:11:00", "You have slain Xalgoz!")
    ])
    expect(spawn.view(at("21:11:10")).crawl.raidMuted).toBe(false)
    expect(spawn.view(at("21:11:10")).timers.some((row) => row.mob === "Xalgoz")).toBe(true)
  })

  it("lets auto-detect resume three hours after a manual off", () => {
    const spawn = feed(tracker(), [
      line("18:00:00", "Player Tessa creating instance Kaesora 2875."),
      line("18:00:10", "You have entered Kaesora 4 (Refined).")
    ])
    spawn.setCrawl(false, at("18:05:00"))
    feed(spawn, [
      line("21:10:00", "Mira has asked you to join the instance: Kaesora 4 (Refined).        Would you like to join? Accepting will incur you a charge or replay timer."),
      line("21:10:05", "Tessa has been added to Kaesora."),
      line("21:10:10", "You have entered Kaesora 4 (Refined).")
    ])
    expect(spawn.view(at("21:10:20")).crawl).toMatchObject({ on: true, muted: true })
  })

  it("saves the crawl tier from the zone-in, not from the previous instance", () => {
    const spawn = feed(tracker(), [
      line("18:00:00", "You have entered Karnor's Castle - Solo 2 (Adaptive)."),
      line("18:00:10", "Player Tessa creating instance Kaesora 12."),
      line("18:01:00", "You have entered Kaesora 4 (Refined)."),
      line("18:10:00", "You have completed the Dungeon Crawl and earned reward loot!")
    ])
    expect(spawn.view(at("18:10:10")).crawl.records[0]).toMatchObject({ zone: "Kaesora", tier: 4, difficulty: "Refined", outcome: "completed" })
  })

  it("leaves an unfinished crawl abandoned when the next crawl in that zone finishes", () => {
    const spawn = feed(tracker(), [
      line("18:00:00", "Player Tessa creating instance Kaesora 11."),
      line("18:00:10", "You have entered Kaesora 4 (Refined)."),
      line("18:10:00", "You have entered Cabilis."),
      line("18:40:00", "Tessa has been added to Kaesora."),
      line("18:40:10", "You have entered Kaesora 4 (Refined)."),
      line("18:50:00", "You have completed the Dungeon Crawl and earned reward loot!")
    ])
    const records = spawn.view(at("18:50:10")).crawl.records
    expect(records).toHaveLength(2)
    expect(records.find((row) => row.start === at("18:00:00"))).toMatchObject({ outcome: "abandoned", durationMs: at("18:40:00") - at("18:00:00") })
    expect(records.find((row) => row.start === at("18:40:00"))).toMatchObject({ outcome: "completed" })
  })

  it("keeps chest loot on the crawl when history ends inside it and the tail leaves", () => {
    const older = feed(tracker(), [
      line("17:00:00", "Player Tessa creating instance Kaesora 11."),
      line("17:00:10", "You have entered Kaesora 4 (Refined).")
    ], { live: false })
    const live = feed(tracker(), [
      line("17:25:00", "You have completed the Dungeon Crawl and earned reward loot!"),
      line("17:25:00", "You looted 4 Mote of Major Potential from Reward Chest and stored it in your currency"),
      line("17:26:00", "You have entered Cabilis.")
    ])
    live.absorb(older)
    const records = live.view(at("17:26:10")).crawl.records
    expect(records).toHaveLength(1)
    expect(records[0]).toMatchObject({ zone: "Kaesora", outcome: "completed", motes: 4 })
  })

  it("drops a crawl kill after history and the tail are joined", () => {
    const older = feed(tracker(), [
      line("18:00:00", "Player Tessa creating instance Kaesora 12.")
    ], { live: false })
    const live = feed(tracker(), [
      line("18:00:10", "You have entered Kaesora 4 (Refined)."),
      line("18:01:00", "You have slain Xalgoz!"),
      line("18:10:00", "You have completed the Dungeon Crawl and earned reward loot!")
    ])
    live.absorb(older)
    expect(live.view(at("18:10:10")).timers.filter((row) => row.mob === "Xalgoz")).toEqual([])
  })

  it("puts each Reward Chest on the crawl that earned it", () => {
    const older = feed(tracker(), [
      line("18:00:00", "Player Tessa creating instance Kaesora 11."),
      line("18:00:10", "You have entered Kaesora 4 (Refined)."),
      line("18:20:00", "You have completed the Dungeon Crawl and earned reward loot!"),
      line("18:20:00", "You looted 2 Mote of Major Potential from Reward Chest and stored it in your currency")
    ], { live: false })
    const live = feed(tracker(), [
      line("18:30:00", "Player Tessa creating instance Kaesora 22."),
      line("18:30:10", "You have entered Kaesora 4 (Refined)."),
      line("18:45:00", "You have completed the Dungeon Crawl and earned reward loot!"),
      line("18:45:00", "You looted 3 Mote of Major Potential from Reward Chest and stored it in your currency")
    ])
    live.absorb(older)
    const records = live.view(at("18:45:10")).crawl.records
    expect(records.find((row) => row.start === at("18:00:00"))?.motes).toBe(2)
    expect(records.find((row) => row.start === at("18:30:00"))?.motes).toBe(3)
  })

  it("caps an abandoned crawl duration at three hours", () => {
    const spawn = feed(tracker(), [
      line("18:00:00", "Player Tessa creating instance Kaesora 12."),
      line("18:00:10", "You have entered Kaesora 4 (Refined).")
    ])
    spawn.setLogReplay(true)
    spawn.view(at("22:10:00"))
    spawn.setLogReplay(false)
    spawn.view(at("22:10:00"))
    const row = spawn.saved().crawl?.records[0]
    expect(row?.outcome).toBe("abandoned")
    expect(row?.end).toBe((row?.start || 0) + 3 * 60 * 60 * 1000)
    expect(row?.durationMs).toBe(3 * 60 * 60 * 1000)
  })

  it("keeps one completed row when a crawl over three hours finishes before the history join", () => {
    const older = feed(tracker(), [line("17:50:00", "You have entered Cabilis.")], { live: false })
    const live = feed(tracker(), [
      line("18:00:00", "Player Tessa creating instance Kaesora 12."),
      line("18:00:10", "You have entered Kaesora 4 (Refined)."),
      line("21:30:00", "You have completed the Dungeon Crawl and earned reward loot!"),
      line("21:30:00", "You looted 4 Mote of Major Potential from Reward Chest and stored it in your currency"),
      line("21:31:00", "Tessa has been removed from Kaesora.")
    ])
    live.absorb(older)
    const records = live.saved().crawl?.records ?? []
    expect(records).toHaveLength(1)
    expect(records[0]).toMatchObject({ outcome: "completed", motes: 4, durationMs: at("21:30:00") - at("18:00:00") })
  })

  it("does not reopen an earlier abandoned crawl when a later manual crawl finishes", () => {
    const spawn = feed(tracker(), [
      line("18:00:00", "Player Tessa creating instance Kaesora 11."),
      line("18:00:10", "You have entered Kaesora 4 (Refined).")
    ])
    spawn.setCrawl(false, at("18:10:00"))
    spawn.setCrawl(true, at("18:20:00"))
    feed(spawn, [line("18:40:00", "You have completed the Dungeon Crawl and earned reward loot!")])
    const records = spawn.saved().crawl?.records ?? []
    expect(records.find((row) => row.start === at("18:00:00"))?.outcome).toBe("abandoned")
    expect(records.filter((row) => row.outcome === "completed")).toHaveLength(1)
  })

  it("does not complete a crawl that was already ended by a removal", () => {
    const spawn = feed(tracker(), [
      line("18:00:00", "Player Tessa creating instance Kaesora 11."),
      line("18:00:10", "You have entered Kaesora 4 (Refined)."),
      line("18:30:00", "Tessa has been removed from Kaesora."),
      line("18:40:00", "You have completed the Dungeon Crawl and earned reward loot!")
    ])
    expect(spawn.saved().crawl?.records[0]).toMatchObject({ outcome: "abandoned", end: at("18:30:00") })
  })

  it("expires a crawl during the history join when the tail has only a later combat line", () => {
    const older = feed(tracker(), [
      line("18:00:00", "Player Tessa creating instance Kaesora 12."),
      line("18:00:10", "You have entered Kaesora 4 (Refined).")
    ], { live: false })
    const live = feed(tracker(), [line("21:10:00", "You have slain Xalgoz!")])
    live.absorb(older)
    expect(live.saved().crawl?.hold.on).toBe(false)
  })

  it("keeps a manual armed crawl after a no-suffix removal", () => {
    const spawn = feed(tracker(), [line("17:59:00", "You have entered Kaesora.")])
    spawn.setCrawl(true, at("17:59:10"))
    feed(spawn, [line("17:59:20", "Tessa has been removed from Kaesora.")])
    expect(spawn.view(at("17:59:30")).crawl).toMatchObject({ on: true, armed: true, auto: false })
  })
})

function describeZoneSafe(raw: string) {
  return parseLine(`${stamp("18:00:00")} You have entered ${raw}.`)!.kind === "zone"
    ? (parseLine(`${stamp("18:00:00")} You have entered ${raw}.`) as { zone: ZoneHit }).zone
    : null
}
