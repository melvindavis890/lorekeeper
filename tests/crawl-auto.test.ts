import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"
import { Host } from "../src/main/host"
import { parseInstanceName, parseLine, parseLog } from "../src/shared/parse"
import { crawlFromInstanceName, emptySpawnBook, raidFromCreate, respawnCatalog, SpawnTracker } from "../src/shared/spawns"
import { describeZone, type ZoneHit } from "../src/shared/zones"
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
    spawn.note(ev, { zone, credited: ev.kind === "death", character: opts.character ?? "Tessa", live: opts.live !== false })
  }
  return spawn
}

const invite = (instance: string, spaces = "        ") =>
  `Mira has asked you to join the instance: ${instance}.${spaces}Would you like to join? Accepting will incur you a charge or replay timer.`

describe("instance name parsing", () => {
  it("maps Zone 4 (Refined) and Zone - Group 4 (Refined) to the same zone", () => {
    expect(parseInstanceName("The Ruins of Sebilis 4 (Refined)")).toMatchObject({
      zone: "The Ruins of Sebilis",
      suffix: null,
      tier: 4,
      difficulty: "Refined"
    })
    expect(parseInstanceName("The Ruins of Sebilis - Group 4 (Refined)")).toMatchObject({
      zone: "The Ruins of Sebilis",
      suffix: "group",
      tier: 4,
      difficulty: "Refined"
    })
  })

  it("parses all five difficulty names", () => {
    expect(["0 (Normal)", "1 (Awakened)", "2 (Adaptive)", "3 (Fused)", "4 (Refined)"].map((tail) => {
      const parsed = parseInstanceName(`Kaesora ${tail}`)
      return `${parsed.tier}:${parsed.difficulty}`
    })).toEqual(["0:Normal", "1:Awakened", "2:Adaptive", "3:Fused", "4:Refined"])
  })

  it("parses a multi-space invite and a create line with no instance number", () => {
    expect(parseLine(line("18:00:00", invite("Kaesora 4 (Refined)", "   ")))).toMatchObject({
      kind: "instance-invite",
      name: "Mira",
      zone: "Kaesora",
      suffix: null,
      tier: 4,
      difficulty: "Refined"
    })
    expect(parseLine(line("18:00:00", "Player Tessa creating instance Veeshan's Peak."))).toMatchObject({
      kind: "instance-create",
      name: "Tessa",
      zone: "Veeshan's Peak",
      id: null
    })
  })

  it("does not treat difficulty or tier as a crawl signal", () => {
    expect(crawlFromInstanceName("Kaesora 4 (Refined)")).toBe(true)
    expect(crawlFromInstanceName("Kaesora 0 (Normal)")).toBe(true)
    expect(crawlFromInstanceName("Kaesora - Group 4 (Refined)")).toBe(false)
    expect(crawlFromInstanceName("The Field of Bone 0 (Normal)")).toBe(false)
    expect(describeZone("The Field of Bone").kind).toBe("outdoor")
  })
})

describe("zone-in instance type", () => {
  it("parses suffix, tier, and difficulty and keeps the bare zone name", () => {
    expect(parseLine(line("18:00:00", "You have entered Karnor's Castle - Solo 4 (Refined)."))).toMatchObject({
      kind: "zone",
      zone: { base: "Karnor's Castle", scope: "Solo", tier: 4, difficulty: "Refined" }
    })
    expect(parseLine(line("18:00:00", "You have entered Befallen 4 (Refined)."))).toMatchObject({
      kind: "zone",
      zone: { base: "Befallen", scope: null, tier: 4, difficulty: "Refined" }
    })
    expect(parseLine(line("18:00:00", "You have entered Befallen."))).toMatchObject({
      kind: "zone",
      zone: { base: "Befallen", scope: null, tier: null }
    })
    expect(parseLine(line("18:00:00", "You have entered Veeshan's Peak - Solo."))).toMatchObject({
      kind: "zone",
      zone: { base: "Veeshan's Peak", scope: "Solo", tier: null }
    })
    expect(describeZone("Kaesora").base).toBe("Kaesora")
  })

  it("treats a numbered create plus a Solo zone-in as Normal", () => {
    const spawn = feed(tracker(), [
      line("18:00:00", "Player Tessa creating instance Karnor's Castle 14935."),
      line("18:00:10", "You have entered Karnor's Castle - Solo 4 (Refined)."),
      line("18:01:00", "You have slain a skeleton!")
    ])
    expect(spawn.view(at("18:01:10")).crawl).toMatchObject({ on: false, pending: false, raidMuted: false, records: [] })
  })

  it("confirms a crawl from a numbered create and a no-suffix tier zone-in", () => {
    const spawn = feed(tracker(), [
      line("18:00:00", "Player Tessa creating instance Kaesora 2875."),
      line("18:00:10", "You have entered Kaesora 4 (Refined)."),
      line("18:01:00", "You have slain Xalgoz!")
    ])
    const view = spawn.view(at("18:01:10"))
    expect(view.crawl).toMatchObject({ on: true, muted: true, pending: false })
    expect(view.timers).toEqual([])
    feed(spawn, [line("18:30:00", "You have completed the Dungeon Crawl and earned reward loot!")])
    expect(spawn.view(at("18:30:10")).crawl.records[0]).toMatchObject({ outcome: "completed", zone: "Kaesora", tier: 4, difficulty: "Refined" })
  })

  it("leaves open-world Befallen unchanged", () => {
    const spawn = feed(tracker(), [line("18:00:00", "You have entered Befallen.")])
    expect(spawn.view(at("18:00:10")).crawl).toMatchObject({ on: false, pending: false, raidInstance: false, records: [] })
    expect(spawn.zone?.base).toBe("Befallen")
  })
})

describe("raid instance mute", () => {
  it("mutes a no-number create through a Solo zone-in and unmutes on removal", () => {
    const spawn = feed(tracker(), [
      line("18:00:00", "Player Tessa creating instance Veeshan's Peak."),
      line("18:00:10", "You have entered Veeshan's Peak - Solo 2 (Adaptive)."),
      line("18:01:00", "You have slain Venril Sathir!")
    ])
    expect(raidFromCreate(null)).toBe(true)
    expect(raidFromCreate(14935)).toBe(false)
    const inside = spawn.view(at("18:01:10"))
    expect(inside.crawl).toMatchObject({ raidInstance: true, raidMuted: true, on: false, records: [] })
    expect(inside.timers).toEqual([])
    feed(spawn, [line("18:20:00", "Tessa has been removed from Veeshan's Peak - Solo.")])
    expect(spawn.view(at("18:20:10")).crawl).toMatchObject({ raidInstance: false, raidMuted: false, records: [] })
  })

  it("turns raid mute on from the combat lock line alone", () => {
    const spawn = feed(tracker(), [
      line("18:00:00", "You have entered Veeshan's Peak - Solo."),
      line("18:00:05", "You cannot leave this Raid instance while in combat.")
    ])
    expect(parseLine(line("18:00:05", "You cannot use gather party while in a raid instance."))).toMatchObject({ kind: "raid-instance" })
    expect(spawn.view(at("18:00:10")).crawl).toMatchObject({ raidInstance: true, raidMuted: true, records: [] })
  })

  it("does not mute a numbered plane create", () => {
    const spawn = feed(tracker(), [
      line("18:00:00", "Player Tessa creating instance Plane of Hate 12."),
      line("18:00:10", "You have entered Plane of Hate - Solo 1 (Awakened).")
    ])
    expect(spawn.view(at("18:00:20")).crawl).toMatchObject({ raidInstance: false, raidMuted: false, on: false, records: [] })
  })

  it("lets a manual off unmute a raid instance", () => {
    const spawn = feed(tracker(), [
      line("18:00:00", "Player Tessa creating instance Veeshan's Peak."),
      line("18:00:10", "You have entered Veeshan's Peak - Solo.")
    ])
    expect(spawn.view(at("18:00:20")).crawl.raidMuted).toBe(true)
    spawn.setCrawl(false, at("18:05:00"))
    expect(spawn.view(at("18:05:10")).crawl).toMatchObject({ raidInstance: false, raidMuted: false })
  })

  it("reads a CRLF raid create and Solo removal the same as LF", () => {
    const rows = [
      line("18:00:00", "Player Tessa creating instance Veeshan's Peak."),
      line("18:00:10", "You have entered Veeshan's Peak - Solo 4 (Refined)."),
      line("18:00:11", "You cannot leave this Raid instance while in combat."),
      line("18:20:00", "Tessa has been removed from Veeshan's Peak - Solo.")
    ]
    expect(parseLog(rows.join("\r\n"))).toEqual(parseLog(rows.join("\n")))
    const spawn = tracker()
    let zone: ZoneHit | null = null
    for (const ev of parseLog(rows.join("\r\n"))) {
      if (ev.kind === "zone") zone = ev.zone
      spawn.note(ev, { zone, credited: ev.kind === "death", character: "Tessa", live: true })
    }
    expect(spawn.view(at("18:20:10")).crawl).toMatchObject({ raidInstance: false, records: [] })
  })
})

describe("Dungeon Crawl auto-detect", () => {
  it("confirms a crawl from a no-suffix dungeon invite plus the matching add", () => {
    const spawn = feed(tracker(), [
      line("17:59:00", "You have entered Kaesora."),
      line("18:00:00", invite("Kaesora 2 (Adaptive)")),
      line("18:00:05", "Tessa has been added to Kaesora."),
      line("18:00:10", "You have entered Kaesora 2 (Adaptive)."),
      line("18:01:00", "You have slain Xalgoz!")
    ])
    const view = spawn.view(at("18:01:10"))
    expect(view.crawl).toMatchObject({ on: true, muted: true, auto: true, pending: false })
    expect(view.timers).toEqual([])
    expect(view.crawl.records[0]).toMatchObject({ zone: "Kaesora", outcome: "open", tier: 2, difficulty: "Adaptive" })
  })

  it("does not start a crawl from a Group invite", () => {
    const spawn = feed(tracker(), [
      line("18:00:00", invite("Kaesora - Group 4 (Refined)")),
      line("18:00:05", "Tessa has been added to Kaesora - Group."),
      line("18:00:10", "You have entered Kaesora - Group 4 (Refined)."),
      line("18:01:00", "You have slain Xalgoz!")
    ])
    const view = spawn.view(at("18:01:10"))
    expect(view.crawl.on).toBe(false)
    expect(view.crawl.records).toEqual([])
    expect(view.timers.map((row) => row.mob)).toEqual(["Xalgoz"])
  })

  it("does not start a crawl from an outdoor invite with no suffix", () => {
    const spawn = feed(tracker(), [
      line("18:00:00", invite("The Field of Bone 0 (Normal)")),
      line("18:00:05", "Tessa has been added to The Field of Bone."),
      line("18:00:10", "You have entered The Field of Bone.")
    ])
    expect(spawn.view(at("18:00:20")).crawl.on).toBe(false)
    expect(spawn.view(at("18:00:20")).crawl.records).toEqual([])
  })

  it("records chest loot when a confirmed self-create crawl completes", () => {
    const spawn = feed(tracker(), [
      line("18:00:00", "Player Tessa creating instance Kaesora 2875."),
      line("18:00:10", "You have entered Kaesora 4 (Refined)."),
      line("18:50:00", "You have completed the Dungeon Crawl and earned reward loot!"),
      line("18:50:00", "You looted 4 Mote of Major Potential from Reward Chest and stored it in your currency"),
      line("18:50:00", "You looted 4 Fragment of Major Potential from Reward Chest and stored it in your currency")
    ])
    const done = spawn.view(at("18:50:10")).crawl
    expect(done.on).toBe(false)
    expect(done.records[0]).toMatchObject({ zone: "Kaesora", outcome: "completed", motes: 4, fragments: 4, tier: 4, difficulty: "Refined" })
  })

  it("records nothing for a self-create removed with a Solo suffix", () => {
    const spawn = feed(tracker(), [
      line("18:00:00", "Player Tessa creating instance Karnor's Castle 14935."),
      line("18:00:10", "You have entered Karnor's Castle - Solo 4 (Refined)."),
      line("18:40:00", "Tessa has been removed from Karnor's Castle - Solo.")
    ])
    expect(spawn.view(at("18:40:10")).crawl.records).toEqual([])
    expect(spawn.view(at("18:40:10")).crawl.pending).toBe(false)
  })

  it("records nothing for a no-number raid create and its Solo removal", () => {
    const spawn = feed(tracker(), [
      line("18:00:00", "Player Tessa creating instance Veeshan's Peak."),
      line("18:00:10", "You have entered Veeshan's Peak."),
      line("18:20:00", "Tessa has been removed from Veeshan's Peak - Solo.")
    ])
    expect(spawn.view(at("18:20:10")).crawl.records).toEqual([])
  })

  it("records nothing for a Group removal", () => {
    const spawn = feed(tracker(), [
      line("18:00:00", "Player Tessa creating instance The Ruins of Sebilis 366."),
      line("18:00:10", "You have entered The Ruins of Sebilis - Group 4 (Refined)."),
      line("18:30:00", "Tessa has been removed from The Ruins of Sebilis - Group.")
    ])
    expect(spawn.view(at("18:30:10")).crawl.records).toEqual([])
  })

  it("records nothing when a pending self-create is removed with no suffix and no completion", () => {
    const spawn = feed(tracker(), [
      line("18:00:00", "Player Tessa creating instance Kaesora 853."),
      line("18:40:00", "Tessa has been removed from Kaesora.")
    ])
    expect(spawn.view(at("18:40:10")).crawl).toMatchObject({ on: false, pending: false, records: [] })
  })

  it("records a confirmed crawl removed without completion as abandoned", () => {
    const spawn = feed(tracker(), [
      line("18:00:00", invite("Kaesora 4 (Refined)")),
      line("18:00:05", "Tessa has been added to Kaesora."),
      line("18:00:10", "You have entered Kaesora 4 (Refined)."),
      line("18:20:00", "Tessa has been removed from Kaesora.")
    ])
    expect(spawn.view(at("18:20:10")).crawl.on).toBe(false)
    expect(spawn.view(at("18:20:10")).crawl.records[0]).toMatchObject({ zone: "Kaesora", outcome: "abandoned", tier: 4, difficulty: "Refined" })
  })

  it("lets a manual on confirm a pending instance", () => {
    const spawn = feed(tracker(), [
      line("18:00:00", "Player Tessa creating instance Kaesora 2875.")
    ])
    expect(spawn.view(at("18:00:20")).crawl).toMatchObject({ on: false, pending: true })
    spawn.setCrawl(true, at("18:00:30"))
    feed(spawn, [line("18:00:40", "You have entered Kaesora 4 (Refined).")])
    expect(spawn.view(at("18:00:50")).crawl).toMatchObject({ on: true, muted: true, pending: false })
  })

  it("stops auto-restart after a manual off until the next new instance", () => {
    const spawn = feed(tracker(), [
      line("18:00:00", invite("Kaesora 4 (Refined)")),
      line("18:00:05", "Tessa has been added to Kaesora."),
      line("18:00:10", "You have entered Kaesora 4 (Refined).")
    ])
    spawn.setCrawl(false, at("18:05:00"))
    feed(spawn, [
      line("18:05:10", invite("Kaesora 4 (Refined)")),
      line("18:05:15", "Tessa has been added to Kaesora.")
    ])
    expect(spawn.view(at("18:05:20")).crawl.on).toBe(false)
    feed(spawn, [
      line("18:40:00", invite("The Ruins of Sebilis 3 (Fused)")),
      line("18:40:05", "Tessa has been added to The Ruins of Sebilis."),
      line("18:40:10", "You have entered The Ruins of Sebilis 3 (Fused).")
    ])
    expect(spawn.view(at("18:40:20")).crawl).toMatchObject({ on: true, muted: true })
  })

  it("still lets a manual toggle start crawl with no detected instance", () => {
    const spawn = feed(tracker(), [line("18:00:00", "You have entered Kaesora.")])
    spawn.setCrawl(true, at("18:00:10"))
    expect(spawn.view(at("18:00:20")).crawl).toMatchObject({ on: true, armed: true, auto: false })
  })

  it("reads CRLF invite, create, complete, and chest lines the same as LF", () => {
    const rows = [
      line("18:00:00", invite("Kaesora 4 (Refined)")),
      line("18:00:05", "Tessa has been added to Kaesora."),
      line("18:00:10", "You have entered Kaesora 4 (Refined)."),
      line("18:30:00", "You have completed the Dungeon Crawl and earned reward loot!"),
      line("18:30:00", "You looted 4 Mote of Major Potential from Reward Chest and stored it in your currency")
    ]
    const lf = rows.join("\n")
    const crlf = rows.join("\r\n")
    expect(parseLog(crlf)).toEqual(parseLog(lf))
    const spawn = tracker()
    let zone: ZoneHit | null = null
    for (const ev of parseLog(crlf)) {
      if (ev.kind === "zone") zone = ev.zone
      spawn.note(ev, { zone, credited: false, character: "Tessa", live: true })
    }
    expect(spawn.view(at("18:30:10")).crawl.records[0]).toMatchObject({ outcome: "completed", motes: 4, difficulty: "Refined" })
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

async function boot(text: string, maxRead?: number) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "chron-crawl-auto-"))
  const file = path.join(dir, "eqlog_Tessa_freeport.txt")
  writeFileSync(file, text)
  mkdirSync(path.join(dir, "data"), { recursive: true })
  const host = new Host({ userData: path.join(dir, "data"), dataDir: DATA, logPath: file, network: false, maxRead })
  hosts.push({ host, dir })
  await host.start()
  await host.whenIdle()
  await host.whenHistoryIdle()
  return { host, file, dir }
}

describe("crawl history and live tail", () => {
  it("rebuilds a finished crawl from the log and does not leave crawl mode on", async () => {
    const text = [
      line("18:00:00", "You have entered Kaesora."),
      line("18:00:01", "Player Tessa creating instance Kaesora 9657."),
      line("18:00:10", "You have entered Kaesora 4 (Refined)."),
      line("18:30:00", "You have completed the Dungeon Crawl and earned reward loot!"),
      line("18:30:00", "You looted 4 Mote of Major Potential from Reward Chest and stored it in your currency"),
      line("18:31:00", "You have entered Cabilis.")
    ].join("\n") + "\n"
    const { host } = await boot(text)
    expect(host.snapshot().spawns.crawl.on).toBe(false)
    expect(host.snapshot().spawns.crawl.records).toHaveLength(1)
    expect(host.snapshot().spawns.crawl.records[0]).toMatchObject({ zone: "Kaesora", outcome: "completed", motes: 4 })
  })

  it("does not duplicate a crawl when older history and the live tail both see it", async () => {
    const older = [
      line("17:00:00", "You have entered Kaesora."),
      line("17:00:01", "Player Tessa creating instance Kaesora 1111."),
      line("17:00:10", "You have entered Kaesora 4 (Refined)."),
      line("17:20:00", "You have completed the Dungeon Crawl and earned reward loot!"),
      line("17:20:00", "You looted 2 Mote of Major Potential from Reward Chest and stored it in your currency"),
      line("17:21:00", "You have entered Cabilis.")
    ].join("\n") + "\n"
    const tail = [
      line("18:00:00", "You have entered Kaesora."),
      line("18:00:01", "Player Tessa creating instance Kaesora 2222."),
      line("18:00:10", "You have entered Kaesora 4 (Refined)."),
      line("18:25:00", "You have completed the Dungeon Crawl and earned reward loot!"),
      line("18:25:00", "You looted 3 Fragment of Major Potential from Reward Chest and stored it in your currency"),
      line("18:26:00", "You have entered Cabilis.")
    ].join("\n") + "\n"
    const { host, file } = await boot(older + tail, tail.length)
    const records = host.snapshot().spawns.crawl.records
    expect(records).toHaveLength(2)
    expect(records.map((row) => `${row.outcome}:${row.motes}:${row.fragments}`).sort()).toEqual(["completed:0:3", "completed:2:0"])
    appendFileSync(file, `${line("18:40:00", "You have entered Cabilis.")}\n`)
    await host.whenIdle()
    expect(host.snapshot().spawns.crawl.records).toHaveLength(2)
  })

  it("does not record a raid instance from history or the live tail", async () => {
    const older = [
      line("17:00:00", "Player Tessa creating instance Veeshan's Peak."),
      line("17:00:10", "You have entered Veeshan's Peak."),
      line("17:20:00", "Tessa has been removed from Veeshan's Peak - Solo."),
      line("17:21:00", "You have entered Cabilis.")
    ].join("\n") + "\n"
    const tail = [
      line("18:00:00", "Player Tessa creating instance Karnor's Castle 14935."),
      line("18:00:10", "You have entered Karnor's Castle - Solo 4 (Refined)."),
      line("18:20:00", "Tessa has been removed from Karnor's Castle - Solo."),
      line("18:21:00", "You have entered Cabilis.")
    ].join("\n") + "\n"
    const { host } = await boot(older + tail, tail.length)
    expect(host.snapshot().spawns.crawl.records).toEqual([])
    expect(host.snapshot().spawns.crawl.raidInstance).toBe(false)
  })
})
