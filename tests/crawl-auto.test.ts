import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"
import { Host } from "../src/main/host"
import { parseLine, parseLog } from "../src/shared/parse"
import { crawlEligibleZone, emptySpawnBook, respawnCatalog, SpawnTracker } from "../src/shared/spawns"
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
    spawn.note(ev, { zone, credited: ev.kind === "death", character: opts.character ?? "Rahh", live: opts.live !== false })
  }
  return spawn
}

describe("crawl vs other instances", () => {
  it("treats raid, outdoor, and city zones as not crawl-eligible", () => {
    expect(crawlEligibleZone("Karnor's Castle")).toBe(false)
    expect(crawlEligibleZone("The Field of Bone")).toBe(false)
    expect(crawlEligibleZone("Cabilis")).toBe(false)
    expect(crawlEligibleZone("Kaesora")).toBe(true)
    expect(crawlEligibleZone("The Ruins of Sebilis")).toBe(true)
    expect(describeZone("Karnor's Castle").kind).toBe("raid")
  })
})

describe("Dungeon Crawl auto-detect", () => {
  it("auto-starts from the create line and binds on zone-in", () => {
    const spawn = feed(tracker(), [
      line("17:59:00", "You have entered Kaesora."),
      line("18:00:00", "Player Rahh creating instance Kaesora 9657.")
    ])
    expect(spawn.view(at("18:00:01")).crawl).toMatchObject({ on: true, armed: true, auto: true })
    feed(spawn, [line("18:00:10", "You have entered Kaesora 4 (Refined).")])
    const view = spawn.view(at("18:00:20"))
    expect(view.crawl).toMatchObject({ on: true, muted: true, auto: true, place: "Kaesora · 4 · Refined" })
    expect(view.crawl.elapsedMs).toBeGreaterThan(0)
    expect(view.crawl.records[0]).toMatchObject({ zone: "Kaesora", outcome: "open", auto: true })
  })

  it("auto-starts from the join line", () => {
    const spawn = feed(tracker(), [
      line("17:59:00", "You have entered The Field of Bone."),
      line("18:00:00", "Rahh has been added to Kaesora."),
      line("18:00:10", "You have entered Kaesora 4 (Refined).")
    ])
    expect(spawn.view(at("18:00:20")).crawl).toMatchObject({ on: true, muted: true, auto: true, zone: "Kaesora" })
  })

  it("does not start a crawl for a non-crawl raid instance", () => {
    const spawn = feed(tracker(), [
      line("17:59:00", "You have entered Karnor's Castle."),
      line("18:00:00", "Player Rahh creating instance Karnor's Castle 9657."),
      line("18:00:01", "Rahh has been added to Karnor's Castle."),
      line("18:00:10", "You have entered Karnor's Castle 4 (Refined).")
    ])
    expect(spawn.view(at("18:00:20")).crawl.on).toBe(false)
    expect(spawn.view(at("18:00:20")).crawl.records).toEqual([])
  })

  it("records a completed crawl with Reward Chest motes and fragments", () => {
    const spawn = feed(tracker(), [
      line("18:00:00", "Player Rahh creating instance Kaesora 9657."),
      line("18:00:10", "You have entered Kaesora 4 (Refined)."),
      line("18:30:00", "You have completed the Dungeon Crawl and earned reward loot!"),
      line("18:30:00", "You looted 4 Mote of Major Potential from Reward Chest and stored it in your currency"),
      line("18:30:00", "You looted 4 Fragment of Major Potential from Reward Chest and stored it in your currency"),
      line("18:30:01", "You looted a Mote of Major Potential from Reward Chest and stored it in your currency")
    ])
    const view = spawn.view(at("18:30:10"))
    expect(view.crawl.on).toBe(false)
    expect(view.crawl.records).toHaveLength(1)
    expect(view.crawl.records[0]).toMatchObject({
      zone: "Kaesora",
      outcome: "completed",
      motes: 5,
      fragments: 4
    })
    expect(view.crawl.records[0].durationMs).toBe(at("18:30:00") - at("18:00:00"))
  })

  it("records instance removal as abandoned", () => {
    const spawn = feed(tracker(), [
      line("18:00:00", "Player Rahh creating instance Kaesora 9657."),
      line("18:00:10", "You have entered Kaesora 4 (Refined)."),
      line("18:20:00", "Rahh has been removed from Kaesora.")
    ])
    expect(spawn.view(at("18:20:10")).crawl.on).toBe(false)
    expect(spawn.view(at("18:20:10")).crawl.records[0]).toMatchObject({ zone: "Kaesora", outcome: "abandoned" })
  })

  it("stops auto-restart after a manual off until the next new instance", () => {
    const spawn = feed(tracker(), [
      line("18:00:00", "Player Rahh creating instance Kaesora 9657."),
      line("18:00:01", "Rahh has been added to Kaesora."),
      line("18:00:10", "You have entered Kaesora 4 (Refined).")
    ])
    spawn.setCrawl(false, at("18:05:00"))
    expect(spawn.view(at("18:05:10")).crawl.on).toBe(false)
    feed(spawn, [line("18:05:20", "Rahh has been added to Kaesora.")])
    expect(spawn.view(at("18:05:30")).crawl.on).toBe(false)
    feed(spawn, [
      line("18:20:00", "Player Rahh creating instance Kaesora 7777."),
      line("18:20:10", "You have entered Kaesora 4 (Refined).")
    ])
    expect(spawn.view(at("18:20:20")).crawl).toMatchObject({ on: true, auto: true, muted: true })
  })

  it("still lets a manual toggle start crawl with no detected instance", () => {
    const spawn = feed(tracker(), [line("18:00:00", "You have entered Kaesora.")])
    spawn.setCrawl(true, at("18:00:10"))
    expect(spawn.view(at("18:00:20")).crawl).toMatchObject({ on: true, armed: true, auto: false })
  })

  it("reads CRLF create, join, complete, and chest lines the same as LF", () => {
    const rows = [
      line("18:00:00", "Player Rahh creating instance Kaesora 9657."),
      line("18:00:01", "Rahh has been added to Kaesora."),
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
      spawn.note(ev, { zone, credited: false, character: "Rahh", live: true })
    }
    expect(spawn.view(at("18:30:10")).crawl.records[0]).toMatchObject({ outcome: "completed", motes: 4 })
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
  const file = path.join(dir, "eqlog_Rahh_freeport.txt")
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
      line("18:00:01", "Player Rahh creating instance Kaesora 9657."),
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
      line("17:00:01", "Player Rahh creating instance Kaesora 1111."),
      line("17:00:10", "You have entered Kaesora 4 (Refined)."),
      line("17:20:00", "You have completed the Dungeon Crawl and earned reward loot!"),
      line("17:20:00", "You looted 2 Mote of Major Potential from Reward Chest and stored it in your currency"),
      line("17:21:00", "You have entered Cabilis.")
    ].join("\n") + "\n"
    const tail = [
      line("18:00:00", "You have entered Kaesora."),
      line("18:00:01", "Player Rahh creating instance Kaesora 2222."),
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
})
