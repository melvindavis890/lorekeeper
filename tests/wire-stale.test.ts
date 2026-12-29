import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { Host } from "../src/main/host"
import { decodeSnapshotWire, isSnapshotWire, SnapshotFeed } from "../src/shared/snapshotWire"
import { overlayPaintKey } from "../src/renderer/paintSkip"
import { FarmMeter } from "../src/shared/farm"
import { parseLine } from "../src/shared/parse"
import type { Snapshot } from "../src/shared/view"

type Inner = {
  bindLog: (force?: boolean) => void
  readFile: (reset: boolean, alertOnReset?: boolean) => Promise<void>
  settings: { logPath: string | null; logDir: string; followNewest: boolean }
}

const inner = (host: Host) => host as unknown as Inner

function stamp(body: string, when = "18:00:00"): string {
  return `[Wed Dec 16 ${when} 2026] ${body}`
}

async function openHost(dir: string, log: string, maxRead?: number) {
  const host = new Host({
    userData: path.join(dir, "user"),
    dataDir: path.resolve("data"),
    logPath: log,
    network: false,
    maxRead
  })
  await host.start()
  await host.whenIdle()
  return host
}

function apply(feed: SnapshotFeed, host: Host, hold: ReturnType<typeof decodeSnapshotWire>["hold"] | null, force = false) {
  const payload = feed.next(host.snapshot(), host, null, force)
  const decoded = decodeSnapshotWire(payload, hold ?? {})
  return { payload, snap: decoded.snap, hold: decoded.hold }
}

describe("wire stale loot and tells", () => {
  it("clears previous tells and loot when a non-command rebind lands on matching counts", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-rebind-"))
    const first = path.join(dir, "eqlog_Rahh_freeport.txt")
    const second = path.join(dir, "eqlog_Mira_freeport.txt")
    writeFileSync(first, [
      stamp("You have entered East Commonlands."),
      stamp("Mira tells you, 'from Rahh'", "18:00:01"),
      stamp("--You have looted a Snake Fang from a moss snake's corpse.--", "18:00:02")
    ].join("\n") + "\n")
    writeFileSync(second, [
      stamp("You have entered West Freeport."),
      stamp("Guard tells you, 'from Mira'", "18:00:01"),
      stamp("--You have looted a Bone Chips from a rat's corpse.--", "18:00:02")
    ].join("\n") + "\n")
    const host = await openHost(dir, first)
    const feed = new SnapshotFeed()
    const initial = apply(feed, host, null, true)
    expect(initial.snap?.character).toBe("Rahh")
    expect(initial.snap?.tells.messages.map((row) => row.message)).toEqual(["from Rahh"])
    expect(initial.snap?.loot.map((row) => row.item)).toEqual(["a Snake Fang"])

    inner(host).settings.logPath = second
    inner(host).bindLog(true)
    await inner(host).readFile(true)
    await host.whenIdle()
    // A live tick after the rebind must not keep Rahh's tell or drop, even though both logs have one of each.
    const switched = apply(feed, host, initial.hold)
    expect(switched.snap?.character).toBe("Mira")
    expect(switched.snap?.tells.messages.map((row) => row.message)).toEqual(["from Mira"])
    expect(switched.snap?.loot.map((row) => row.item)).toEqual(["a Bone Chips"])
    expect(switched.snap?.tells.messages.some((row) => row.message === "from Rahh")).toBe(false)
    expect(switched.snap?.loot.some((row) => row.item === "a Snake Fang")).toBe(false)

    const empty = path.join(dir, "eqlog_Zed_freeport.txt")
    writeFileSync(empty, stamp("You have entered North Freeport.") + "\n")
    inner(host).settings.logPath = empty
    inner(host).bindLog(true)
    await inner(host).readFile(true)
    await host.whenIdle()
    const cleared = apply(feed, host, switched.hold)
    expect(cleared.snap?.character).toBe("Zed")
    expect(cleared.snap?.tells.messages).toEqual([])
    expect(cleared.snap?.loot).toEqual([])

    writeFileSync(empty, stamp("You say, 'truncated'") + "\n")
    await inner(host).readFile(false)
    await host.whenIdle()
    const truncated = apply(feed, host, cleared.hold)
    expect(truncated.snap?.tells.messages).toEqual([])
    expect(truncated.snap?.loot).toEqual([])
    host.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it("ships loot after older history rewrites zone and sessionStart without adding rows", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-backfill-"))
    const log = path.join(dir, "eqlog_Rahh_freeport.txt")
    const lines = [stamp("You have entered Cabilis.", "10:00:00")]
    for (let i = 0; i < 4000; i++) {
      const sec = String(i % 60).padStart(2, "0")
      const min = String(Math.floor(i / 60) % 60).padStart(2, "0")
      const hour = String(10 + Math.floor(i / 3600)).padStart(2, "0")
      lines.push(`[Wed Dec 16 ${hour}:${min}:${sec} 2026] You say, 'pad ${i}'`)
    }
    lines.push(stamp("--You have looted a Snake Fang from a moss snake's corpse.--", "12:01:00"))
    lines.push(stamp("You slash a moss snake for 4 points of damage.", "12:01:01"))
    writeFileSync(log, lines.join("\n") + "\n")
    const host = await openHost(dir, log, 220)
    const feed = new SnapshotFeed()
    await host.whenIdle()
    let tail = apply(feed, host, null, true)
    const deadline = Date.now() + 4000
    while (Date.now() < deadline) {
      const row = host.snapshot().loot.find((item) => item.item === "a Snake Fang")
      if (row && !row.zone) {
        tail = apply(feed, host, tail.hold, false)
        break
      }
      if (!host.snapshot().historyLoading) break
      await new Promise((resolve) => setTimeout(resolve, 15))
    }
    const found = tail.snap?.loot.find((row) => row.item === "a Snake Fang")
    const before = found ? { ...found } : undefined
    expect(before).toBeTruthy()
    expect(before?.zone).toBe("")
    const beforeRev = host.lootRevision
    await host.whenHistoryIdle()
    const filledBy = Date.now() + 4000
    while (Date.now() < filledBy && !host.snapshot().loot.find((row) => row.item === "a Snake Fang")?.zone) {
      await new Promise((resolve) => setTimeout(resolve, 15))
    }
    const afterSnap = host.snapshot()
    const after = afterSnap.loot.find((row) => row.item === "a Snake Fang")
    expect(afterSnap.loot.filter((row) => row.item === "a Snake Fang")).toHaveLength(1)
    expect(after?.zone !== before?.zone || after?.sessionStart !== before?.sessionStart).toBe(true)
    expect(host.lootRevision).not.toBe(beforeRev)
    const tick = feed.next(afterSnap, host, null, false)
    expect(isSnapshotWire(tick)).toBe(true)
    if (!isSnapshotWire(tick)) throw new Error("expected a live tick")
    expect(tick.live.loot?.some((row) => row.item === "a Snake Fang" && (row.zone !== before?.zone || row.sessionStart !== before?.sessionStart))).toBe(true)
    const decoded = decodeSnapshotWire(tick, tail.hold)
    const shown = decoded.snap?.loot.find((row) => row.item === "a Snake Fang")
    expect(shown?.zone).toBe(after?.zone)
    expect(shown?.sessionStart).toBe(after?.sessionStart)
    host.close()
    rmSync(dir, { recursive: true, force: true })
  })
})

describe("overlay paint keys and farm cache", () => {
  it("changes the buffs overlay key when spawn identity or timer-only state changes", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-overlay-key-"))
    const log = path.join(dir, "eqlog_Rahh_freeport.txt")
    writeFileSync(log, stamp("You slash a rat for 4 points of damage.") + "\n")
    const host = await openHost(dir, log)
    const snap = host.snapshot()
    const overlay = {
      theme: snap.theme,
      overlayLocked: snap.overlayLocked,
      fileLive: snap.fileLive,
      berserk: snap.berserk,
      meter: snap.meter,
      zoneDetail: snap.zoneDetail,
      buffs: [{ name: "Spirit of Wolf", remaining: 12, warn: false, overdue: false, timerOnly: false }],
      debuffs: snap.debuffs,
      spawns: {
        ...snap.spawns,
        timers: [{
          id: "1",
          mob: "a dervish",
          place: "East Commonlands",
          zone: "East Commonlands",
          diedAt: 1,
          here: true,
          seconds: 400,
          variance: 0,
          source: "wiki" as const,
          seen: 0,
          wiki: "",
          remaining: 40,
          latest: 40,
          state: "waiting" as const,
          placeholderFor: [],
          paused: false
        }]
      }
    }
    const base = overlayPaintKey(overlay as unknown as Snapshot, "buffs", "damage", "fight", "all")
    expect(overlayPaintKey({
      ...overlay,
      buffs: [{ ...overlay.buffs[0], timerOnly: true }]
    } as unknown as Snapshot, "buffs", "damage", "fight", "all")).not.toBe(base)
    expect(overlayPaintKey({
      ...overlay,
      spawns: { ...overlay.spawns, timers: [{ ...overlay.spawns.timers[0], here: false }] }
    } as unknown as Snapshot, "buffs", "damage", "fight", "all")).not.toBe(base)
    expect(overlayPaintKey({
      ...overlay,
      spawns: { ...overlay.spawns, timers: [{ ...overlay.spawns.timers[0], mob: "a froglok" }] }
    } as unknown as Snapshot, "buffs", "damage", "fight", "all")).not.toBe(base)
    host.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it("bumps the farm version when a paused meter changes zone", () => {
    const farm = new FarmMeter()
    farm.note(parseLine(stamp("You have entered East Commonlands."))!)
    farm.note(parseLine(stamp("You slash a rat for 4 points of damage.", "18:00:01"))!)
    farm.pause()
    const before = farm.version
    farm.note(parseLine(stamp("You have entered West Freeport.", "18:00:02"))!)
    expect(farm.version).toBeGreaterThan(before)
    expect(farm.view().zone).toMatch(/Freeport/)
  })
})
