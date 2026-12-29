import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { Host } from "../src/main/host"
import { thinOverlaySnapshot, windowIsDrawing } from "../src/main/overlaySnapshot"
import { IDLE_PUBLISH_MS, LIVE_PUBLISH_MS, LOG_SCAN_MS, WATCH_DEBOUNCE_MS, publishDelay } from "../src/main/publishPace"
import { overlayPaintKey, pageIsHidden, snapshotPaintKey } from "../src/renderer/paintSkip"
import { decodeSnapshotWire, encodeSnapshotWire, isSnapshotWire, pickLive } from "../src/shared/snapshotWire"
import { TellBook } from "../src/shared/tells"
import { parseLine } from "../src/shared/parse"
import type { Snapshot } from "../src/shared/view"

describe("runtime publish and window drawing", () => {
  it("keeps combat snapshots fast and slows idle live ticks", () => {
    expect(publishDelay(false, true)).toBe(LIVE_PUBLISH_MS)
    expect(publishDelay(false, false)).toBe(IDLE_PUBLISH_MS)
    expect(publishDelay(false, false, true)).toBe(LIVE_PUBLISH_MS)
    expect(publishDelay(true, true)).toBe(1000)
    expect(WATCH_DEBOUNCE_MS).toBeGreaterThan(0)
    expect(LOG_SCAN_MS).toBe(5000)
  })

  it("does not treat a minimized or hidden window as on screen", () => {
    expect(windowIsDrawing({ isDestroyed: () => false, isVisible: () => true, isMinimized: () => false })).toBe(true)
    expect(windowIsDrawing({ isDestroyed: () => false, isVisible: () => true, isMinimized: () => true })).toBe(false)
    expect(windowIsDrawing({ isDestroyed: () => false, isVisible: () => false, isMinimized: () => false })).toBe(false)
    expect(windowIsDrawing({ isDestroyed: () => true, isVisible: () => true, isMinimized: () => false })).toBe(false)
  })

  it("treats a hidden document as paused", () => {
    expect(pageIsHidden({ hidden: true })).toBe(true)
    expect(pageIsHidden({ hidden: false })).toBe(false)
    expect(pageIsHidden({ hidden: false, visibilityState: "hidden" })).toBe(true)
  })
})

describe("snapshot wire and overlay payload", () => {
  it("sends live fields without the catalog after the first full snapshot", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-wire-"))
    const log = path.join(dir, "eqlog_Rahh_freeport.txt")
    writeFileSync(log, "[Wed Dec 16 18:00:00 2026] You have entered East Commonlands.\n")
    const host = new Host({ userData: path.join(dir, "user"), dataDir: path.resolve("data"), logPath: log, network: false })
    await host.start()
    await host.whenIdle()
    const snap = host.snapshot()
    const fullBytes = JSON.stringify(snap).length
    const live = encodeSnapshotWire(snap, host.catalogStamp, false, {
      includeTells: false,
      includeLoot: false,
      detail: null,
      tellsRev: host.tellsRevision,
      lootRev: host.lootRevision
    })
    const liveBytes = JSON.stringify(live).length
    expect(liveBytes).toBeLessThan(fullBytes / 2)
    expect(live).toMatchObject({ wire: 1 })
    if (isSnapshotWire(live)) {
      expect(live.live.tells).toBeUndefined()
      expect(live.live.loot).toBeUndefined()
      expect(live.live.zoneDetail?.lines).toEqual([])
    }
    const decoded = decodeSnapshotWire(live, {
      catalog: null,
      catalogRev: "",
      tells: snap.tells,
      loot: snap.loot,
      zoneDetail: snap.zoneDetail
    })
    const held = decodeSnapshotWire(snap, {})
    const merged = decodeSnapshotWire(live, held.hold)
    expect(merged.snap?.character).toBe(snap.character)
    expect(merged.snap?.sky.tests.length).toBe(snap.sky.tests.length)
    expect(merged.snap?.meter.dps).toBe(snap.meter.dps)
    expect(decoded.snap).toBeNull()
    const thin = thinOverlaySnapshot(snap)
    const thinBytes = JSON.stringify(thin).length
    expect(thinBytes).toBeLessThan(40_000)
    expect(thin).not.toHaveProperty("sky")
    expect(thin).not.toHaveProperty("loot")
    expect(thin.meter.marks).toEqual([])
    expect(host.snapshot().tells).toBe(snap.tells)
    expect(host.snapshot().loot).toBe(snap.loot)
    expect(host.snapshot().farm).toBe(snap.farm)
    expect(host.snapshot().sky).toBe(snap.sky)
    host.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it("holds a live wire until the catalog arrives", () => {
    const live = { wire: 1 as const, catalogRev: "a", live: { character: "Rahh" } }
    expect(decodeSnapshotWire(live, { catalog: null, catalogRev: "" }).snap).toBeNull()
  })
})

describe("paint skipping", () => {
  it("keeps the same paint key when a live snapshot did not change the open view", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-paint-"))
    const log = path.join(dir, "eqlog_Rahh_freeport.txt")
    writeFileSync(log, "[Wed Dec 16 18:00:00 2026] You slash a rat for 4 points of damage.\n")
    const host = new Host({ userData: path.join(dir, "user"), dataDir: path.resolve("data"), logPath: log, network: false })
    await host.start()
    await host.whenIdle()
    const snap = host.snapshot()
    expect(snapshotPaintKey(snap, "meter")).toBe(snapshotPaintKey({ ...snap }, "meter"))
    expect(snapshotPaintKey(snap, "meter")).not.toBe(snapshotPaintKey({ ...snap, zone: "West Freeport" }, "meter"))
    expect(snapshotPaintKey(snap, "meter")).not.toBe(snapshotPaintKey(snap, "settings"))
    expect(snapshotPaintKey(snap, "settings")).toBe(snapshotPaintKey({ ...snap, meter: { ...snap.meter, dps: snap.meter.dps + 50 } }, "settings"))
    expect(snapshotPaintKey(snap, "quests")).not.toBe(snapshotPaintKey({ ...snap, quests: { ...snap.quests, resultCount: snap.quests.resultCount + 1 } }, "quests"))
    const overlay = thinOverlaySnapshot(snap)
    expect(overlayPaintKey(overlay, "dps", "damage", "fight", "all")).toBe(overlayPaintKey({ ...overlay }, "dps", "damage", "fight", "all"))
    expect(overlayPaintKey(overlay, "dps", "damage", "fight", "all")).not.toBe(overlayPaintKey(overlay, "dps", "healing", "fight", "all"))
    expect(overlayPaintKey(overlay, "buffs", "damage", "fight", "all")).toBe(overlayPaintKey({
      ...overlay,
      meter: { ...overlay.meter, dps: overlay.meter.dps + 99 }
    }, "buffs", "damage", "fight", "all"))
    expect(overlayPaintKey(overlay, "dps", "damage", "fight", "all")).toBe(overlayPaintKey({
      ...overlay,
      buffs: [...overlay.buffs, { name: "Spirit of Wolf", remaining: 12, warn: false, overdue: false } as Snapshot["buffs"][number]]
    }, "dps", "damage", "fight", "all"))
    host.close()
    rmSync(dir, { recursive: true, force: true })
  })
})

describe("tell view cache", () => {
  it("reuses the tell view until a new tell arrives", () => {
    const book = new TellBook()
    book.note(parseLine("[Wed Dec 16 18:00:00 2026] Mira tells you, 'omw'"))
    const first = book.view()
    expect(book.view()).toBe(first)
    const rev = book.revision
    book.note(parseLine("[Wed Dec 16 18:00:01 2026] You told Mira, 'here'"))
    expect(book.revision).toBe(rev + 1)
    expect(book.view()).not.toBe(first)
    expect(book.view().messages).toHaveLength(2)
  })
})

describe("live catalog reuse", () => {
  it("keeps catalog identity across combat snapshots", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-catalog-"))
    const log = path.join(dir, "eqlog_Rahh_freeport.txt")
    writeFileSync(log, "[Wed Dec 16 18:00:00 2026] You slash a rat for 4 points of damage.\n")
    const host = new Host({ userData: path.join(dir, "user"), dataDir: path.resolve("data"), logPath: log, network: false })
    await host.start()
    await host.whenIdle()
    const first = host.snapshot()
    const stamp = host.catalogStamp
    const second = host.snapshot()
    expect(host.catalogStamp).toBe(stamp)
    expect(second.leveling).toBe(first.leveling)
    expect(second.sky).toBe(first.sky)
    expect(pickLive(second).meter.damage).toBe(first.meter.damage)
    host.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it("moves the catalog stamp when command or log-driven catalog fields change", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-stamp-"))
    const log = path.join(dir, "eqlog_Rahh_freeport.txt")
    writeFileSync(log, "[Wed Dec 16 18:00:00 2026] You have entered East Commonlands.\n")
    const host = new Host({ userData: path.join(dir, "user"), dataDir: path.resolve("data"), logPath: log, network: false })
    await host.start()
    await host.whenIdle()
    host.snapshot()
    const before = host.catalogStamp
    await host.command({ type: "follow-newest", on: false })
    host.snapshot()
    expect(host.catalogStamp).not.toBe(before)
    const mid = host.catalogStamp
    await host.command({ type: "set-minimize-to-tray", on: true })
    host.snapshot()
    expect(host.catalogStamp).not.toBe(mid)
    expect(host.takeFullMain()).toBe(true)
    expect(host.takeFullMain()).toBe(false)
    host.close()
    rmSync(dir, { recursive: true, force: true })
  })
})

describe("fast publish path", () => {
  it("delivers a command snapshot on the 200 ms path", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-fast-"))
    const log = path.join(dir, "eqlog_Rahh_freeport.txt")
    writeFileSync(log, "[Wed Dec 16 18:00:00 2026] You say, 'ready'\n")
    const host = new Host({ userData: path.join(dir, "user"), dataDir: path.resolve("data"), logPath: log, network: false })
    await host.start()
    await host.whenIdle()
    let ticks = 0
    host.onChange = () => {
      ticks += 1
    }
    const started = Date.now()
    await host.command({ type: "theme", theme: "light" })
    const deadline = Date.now() + 600
    while (!ticks && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 20))
    expect(ticks).toBeGreaterThan(0)
    expect(Date.now() - started).toBeLessThan(600)
    host.close()
    rmSync(dir, { recursive: true, force: true })
  })
})

describe("zone detail payload", () => {
  it("keeps a 90-minute zone log off the live main-window tick", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-zone-"))
    const log = path.join(dir, "eqlog_Rahh_freeport.txt")
    const lines = ["[Wed Dec 16 10:00:00 2026] You have entered The Ruins of Old Guk."]
    for (let i = 0; i < 5400; i++) {
      const sec = i % 60
      const min = Math.floor(i / 60) % 60
      const hour = 10 + Math.floor(i / 3600)
      const stamp = `[Wed Dec 16 ${String(hour).padStart(2, "0")}:${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")} 2026]`
      lines.push(`${stamp} You slash a froglok for ${10 + (i % 7)} points of damage.`)
      if (i % 40 === 0) lines.push(`${stamp} Guard tells you, 'camp ${i}'`)
      if (i % 55 === 0) lines.push(`${stamp} You looted a Mote of Minor Potential from Reward Chest and stored it in your currency`)
    }
    writeFileSync(log, `${lines.join("\n")}\n`)
    const host = new Host({ userData: path.join(dir, "user"), dataDir: path.resolve("data"), logPath: log, network: false })
    await host.start()
    await host.whenIdle()
    await host.whenHistoryIdle()
    const snap = host.snapshot()
    const full = JSON.stringify(snap).length
    const encode = (detail: "fight" | "zone" | null) => encodeSnapshotWire(snap, host.catalogStamp, false, {
      includeTells: false,
      includeLoot: false,
      detail,
      tellsRev: host.tellsRevision,
      lootRev: host.lootRevision
    })
    const live = encode(null)
    const zoneOpen = encode("zone")
    const liveBytes = JSON.stringify(live).length
    const zoneOpenBytes = JSON.stringify(zoneOpen).length
    const zoneBytes = JSON.stringify(snap.zoneDetail).length
    const leanZoneBytes = isSnapshotWire(live) ? JSON.stringify(live.live.zoneDetail).length : 0
    const openZoneLines = isSnapshotWire(zoneOpen) ? zoneOpen.live.zoneDetail.lines.length : 0
    console.log(JSON.stringify({ full, liveBytes, zoneOpenBytes, zoneBytes, leanZoneBytes, zoneLines: snap.zoneDetail.lines.length, openZoneLines }))
    expect(snap.zoneDetail.lines.length).toBeGreaterThan(1000)
    expect(zoneBytes).toBeGreaterThan(100_000)
    expect(leanZoneBytes).toBeLessThan(20_000)
    expect(openZoneLines).toBe(snap.zoneDetail.lines.length)
    expect(liveBytes).toBeLessThan(full)
    expect(zoneOpenBytes).toBeGreaterThan(liveBytes)
    expect(zoneBytes - leanZoneBytes).toBeGreaterThan(100_000)
    // This log is one 90 minute fight, so the fight log has to stay off the tick too.
    expect(liveBytes).toBeLessThan(100_000)
    host.close()
    rmSync(dir, { recursive: true, force: true })
  })
})

describe("character switch caches", () => {
  it("drops loot and farm caches when the log changes", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-switch-"))
    const first = path.join(dir, "eqlog_Rahh_freeport.txt")
    const second = path.join(dir, "eqlog_Mira_freeport.txt")
    writeFileSync(first, "[Wed Dec 16 18:00:00 2026] You have entered East Commonlands.\n[Wed Dec 16 18:00:01 2026] You looted a Mote of Minor Potential from Reward Chest and stored it in your currency\n")
    writeFileSync(second, "[Wed Dec 16 18:00:00 2026] You have entered West Freeport.\n")
    const host = new Host({ userData: path.join(dir, "user"), dataDir: path.resolve("data"), logPath: first, network: false })
    await host.start()
    await host.whenIdle()
    const before = host.snapshot()
    await host.command({ type: "select-log", path: second })
    await host.whenIdle()
    const after = host.snapshot()
    expect(after.character).toBe("Mira")
    expect(after.loot).not.toBe(before.loot)
    expect(after.farm).not.toBe(before.farm)
    expect(after.loot.some((row) => /Mote of Minor Potential/i.test(row.item))).toBe(false)
    host.close()
    rmSync(dir, { recursive: true, force: true })
  })
})

