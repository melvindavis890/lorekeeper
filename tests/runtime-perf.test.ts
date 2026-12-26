import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { Host } from "../src/main/host"
import { thinOverlaySnapshot, windowIsDrawing } from "../src/main/overlaySnapshot"
import { IDLE_PUBLISH_MS, LIVE_PUBLISH_MS, WATCH_DEBOUNCE_MS, publishDelay } from "../src/main/publishPace"
import { overlayPaintKey, pageIsHidden, snapshotPaintKey } from "../src/renderer/paintSkip"
import { decodeSnapshotWire, encodeSnapshotWire, pickCatalog, pickLive } from "../src/shared/snapshotWire"
import { TellBook } from "../src/shared/tells"
import { parseLine } from "../src/shared/parse"

describe("runtime publish and window drawing", () => {
  it("keeps combat snapshots fast and slows idle live ticks", () => {
    expect(publishDelay(false, true)).toBe(LIVE_PUBLISH_MS)
    expect(publishDelay(false, false)).toBe(IDLE_PUBLISH_MS)
    expect(publishDelay(true, true)).toBe(1000)
    expect(WATCH_DEBOUNCE_MS).toBeGreaterThan(0)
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
    const live = encodeSnapshotWire(snap, host.catalogStamp, false)
    const liveBytes = JSON.stringify(live).length
    expect(liveBytes).toBeLessThan(fullBytes / 2)
    const decoded = decodeSnapshotWire(live, { catalog: pickCatalog(snap), catalogRev: host.catalogStamp })
    expect(decoded.snap?.character).toBe(snap.character)
    expect(decoded.snap?.sky.tests.length).toBe(snap.sky.tests.length)
    expect(decoded.snap?.meter.dps).toBe(snap.meter.dps)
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
    const overlay = thinOverlaySnapshot(snap)
    expect(overlayPaintKey(overlay, "dps", "damage", "fight", "all")).toBe(overlayPaintKey({ ...overlay }, "dps", "damage", "fight", "all"))
    expect(overlayPaintKey(overlay, "dps", "damage", "fight", "all")).not.toBe(overlayPaintKey(overlay, "dps", "healing", "fight", "all"))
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
})
