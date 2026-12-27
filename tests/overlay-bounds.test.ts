import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { Host } from "../src/main/host"
import { readOverlayWindowSettings } from "../src/main/settingsFile"
import {
  DEFAULT_OVERLAY_BOUNDS,
  DEFAULT_OVERLAY_OPACITY,
  OVERLAY_DRAG_BAR_HEIGHT,
  clampOverlayOpacity,
  defaultOverlayPlacement,
  overlayChrome,
  parseOverlayBounds,
  resolveOverlayBounds,
  type DeskDisplay,
  type OverlayRect
} from "../src/shared/overlayBounds"

const primary: DeskDisplay = { primary: true, workArea: { x: 0, y: 0, width: 1920, height: 1080 } }
const secondary: DeskDisplay = { workArea: { x: 1920, y: 0, width: 1920, height: 1080 } }
const leftOfPrimary: DeskDisplay = { workArea: { x: -1920, y: 0, width: 1920, height: 1080 } }
const abovePrimary: DeskDisplay = { workArea: { x: 0, y: -1080, width: 1920, height: 1080 } }

function rect(x: number, y: number, width = 360, height = 320): OverlayRect {
  return { x, y, width, height }
}

describe("overlay bounds across monitors", () => {
  it("keeps an overlay that sits on a secondary monitor", () => {
    const saved = rect(2100, 120, 400, 300)
    expect(resolveOverlayBounds(saved, [primary, secondary], DEFAULT_OVERLAY_BOUNDS.dps)).toEqual(saved)
  })

  it("keeps an overlay that straddles the boundary between monitors", () => {
    const saved = rect(1800, 40)
    expect(resolveOverlayBounds(saved, [primary, secondary], DEFAULT_OVERLAY_BOUNDS.dps)).toEqual(saved)
  })

  it("falls back to the primary when the monitor that held the overlay is gone", () => {
    const saved = rect(2100, 120, 400, 300)
    expect(resolveOverlayBounds(saved, [primary], DEFAULT_OVERLAY_BOUNDS.dps)).toEqual(DEFAULT_OVERLAY_BOUNDS.dps)
    expect(resolveOverlayBounds(saved, [primary], DEFAULT_OVERLAY_BOUNDS.buffs)).toEqual(DEFAULT_OVERLAY_BOUNDS.buffs)
  })

  it("preserves negative coordinates on a monitor left of the primary", () => {
    const saved = rect(-1800, 80)
    const resolved = resolveOverlayBounds(saved, [primary, leftOfPrimary], DEFAULT_OVERLAY_BOUNDS.dps)
    expect(resolved).toEqual(saved)
    expect(resolved.x).toBeLessThan(0)
  })

  it("preserves a window above the primary", () => {
    const saved = rect(80, -900, 320, 420)
    expect(resolveOverlayBounds(saved, [primary, abovePrimary], DEFAULT_OVERLAY_BOUNDS.buffs)).toEqual(saved)
  })

  it("keeps a window that hangs off the left edge when 40px is still on the primary", () => {
    const saved = rect(-320, 40)
    expect(resolveOverlayBounds(saved, [primary], DEFAULT_OVERLAY_BOUNDS.dps)).toEqual(saved)
    expect(saved.x).toBeLessThan(0)
  })

  it("does not clamp a barely-off window to zero; it falls back instead", () => {
    const saved = rect(-321, 40)
    expect(resolveOverlayBounds(saved, [primary], DEFAULT_OVERLAY_BOUNDS.dps)).toEqual(DEFAULT_OVERLAY_BOUNDS.dps)
  })

  it("keeps a drag bar that still shows 16px of its height and 40px across", () => {
    const saved = rect(-320, -(OVERLAY_DRAG_BAR_HEIGHT - 16))
    expect(resolveOverlayBounds(saved, [primary], DEFAULT_OVERLAY_BOUNDS.dps)).toEqual(saved)
    expect(saved.y).toBeLessThan(0)
  })

  it("drops a drag bar that is one pixel short of a visible height", () => {
    const saved = rect(40, -(OVERLAY_DRAG_BAR_HEIGHT - 15))
    expect(resolveOverlayBounds(saved, [primary], DEFAULT_OVERLAY_BOUNDS.dps)).toEqual(DEFAULT_OVERLAY_BOUNDS.dps)
  })

  it("drops a window whose body is on screen but whose drag bar is above the display", () => {
    const saved = rect(40, -OVERLAY_DRAG_BAR_HEIGHT)
    expect(saved.y + saved.height).toBeGreaterThan(40)
    expect(resolveOverlayBounds(saved, [primary], DEFAULT_OVERLAY_BOUNDS.dps)).toEqual(DEFAULT_OVERLAY_BOUNDS.dps)
  })

  it("drops a drag bar hidden under a top taskbar and restores onto the work area", () => {
    const taskbar: DeskDisplay = { primary: true, workArea: { x: 0, y: 48, width: 1920, height: 1032 } }
    const saved = rect(40, 0)
    expect(resolveOverlayBounds(saved, [taskbar], DEFAULT_OVERLAY_BOUNDS.dps)).toEqual({
      x: 40,
      y: 88,
      width: 360,
      height: 320
    })
  })

  it("places the buffs overlay beside DPS with a gap", () => {
    expect(DEFAULT_OVERLAY_BOUNDS.buffs.x).toBe(DEFAULT_OVERLAY_BOUNDS.dps.x + DEFAULT_OVERLAY_BOUNDS.dps.width + 16)
  })

  it("does not shrink a saved window that already covers a display", () => {
    const saved = rect(0, 0, 2000, 2000)
    expect(resolveOverlayBounds(saved, [primary], DEFAULT_OVERLAY_BOUNDS.dps)).toEqual(saved)
  })

  it("places defaults on a primary whose work area does not start at the origin", () => {
    const displays: DeskDisplay[] = [{ primary: true, workArea: { x: -1920, y: 0, width: 1920, height: 1080 } }]
    expect(defaultOverlayPlacement(displays)).toEqual({
      dps: { x: -1880, y: 40, width: 360, height: 320 },
      buffs: { x: -1504, y: 40, width: 320, height: 420 }
    })
    const parked = rect(-1800, 80)
    expect(resolveOverlayBounds(parked, displays, DEFAULT_OVERLAY_BOUNDS.dps)).toEqual(parked)
  })

  it("uses the first display when none is marked primary", () => {
    const only = { workArea: { x: 1920, y: 100, width: 1600, height: 900 } }
    expect(resolveOverlayBounds(null, [only], DEFAULT_OVERLAY_BOUNDS.dps)).toEqual({
      x: 1960,
      y: 140,
      width: 360,
      height: 320
    })
  })

  it("returns the plain defaults when no display is connected", () => {
    expect(resolveOverlayBounds(rect(4000, 40), [], DEFAULT_OVERLAY_BOUNDS.dps)).toEqual(DEFAULT_OVERLAY_BOUNDS.dps)
    expect(resolveOverlayBounds(null, [], DEFAULT_OVERLAY_BOUNDS.buffs)).toEqual(DEFAULT_OVERLAY_BOUNDS.buffs)
  })

  it("anchors a fallback onto a work area too small to hold the margin", () => {
    const tiny: DeskDisplay = { primary: true, workArea: { x: 100, y: 200, width: 30, height: 30 } }
    expect(resolveOverlayBounds(null, [tiny], DEFAULT_OVERLAY_BOUNDS.dps)).toEqual({
      x: 100,
      y: 200,
      width: 360,
      height: 320
    })
  })

  it("rejects a rect that is not a usable window and keeps the other panel", () => {
    expect(parseOverlayBounds({
      dps: { x: -50, y: 10, width: 10, height: 10 },
      buffs: { x: -1800, y: 80, width: 360, height: 320 }
    })).toEqual({
      dps: DEFAULT_OVERLAY_BOUNDS.dps,
      buffs: { x: -1800, y: 80, width: 360, height: 320 }
    })
    expect(parseOverlayBounds(null)).toEqual(DEFAULT_OVERLAY_BOUNDS)
  })

  it("locks both overlays click-through and keeps an unlocked overlay resizable", () => {
    expect(overlayChrome(true, 0.5)).toEqual({
      ignoreMouseEvents: true,
      resizable: false,
      opacity: 0.5
    })
    expect(overlayChrome(false, 0.95)).toEqual({
      ignoreMouseEvents: false,
      resizable: true,
      opacity: 0.95
    })
    expect(overlayChrome(false, 0.1).opacity).toBe(0.35)
  })

  it("keeps locked overlays click-through without forwarding mouse events", () => {
    const main = readFileSync(path.resolve("src/main/main.ts"), "utf8")
    expect(main).toContain("win.setIgnoreMouseEvents(true)")
    expect(main).not.toContain("setIgnoreMouseEvents(true,")
    expect(main).not.toMatch(/forward:\s*true/)
    expect(overlayChrome(true, 0.95).ignoreMouseEvents).toBe(true)
    expect(overlayChrome(false, 0.95).ignoreMouseEvents).toBe(false)
  })

  it("clamps opacity into 35%–100%", () => {
    expect(clampOverlayOpacity(undefined)).toBe(DEFAULT_OVERLAY_OPACITY)
    expect(clampOverlayOpacity(0.95)).toBe(0.95)
    expect(clampOverlayOpacity(0.1)).toBe(0.35)
    expect(clampOverlayOpacity(2)).toBe(1)
    expect(clampOverlayOpacity(0.726)).toBe(0.73)
    expect(clampOverlayOpacity("0.4")).toBe(0.4)
    expect(clampOverlayOpacity("nope")).toBe(DEFAULT_OVERLAY_OPACITY)
  })
})

describe("overlay window settings", () => {
  it("reads lock, opacity, and bounds, and fills defaults for junk", () => {
    expect(readOverlayWindowSettings({})).toEqual({
      overlayLocked: false,
      overlayOpacity: DEFAULT_OVERLAY_OPACITY,
      overlayBounds: DEFAULT_OVERLAY_BOUNDS
    })
    expect(readOverlayWindowSettings({
      overlayLocked: true,
      overlayOpacity: 5,
      overlayBounds: {
        dps: { x: "40", y: 40, width: 360, height: 320 },
        buffs: { x: -1800, y: 80, width: 360, height: 320 }
      }
    })).toEqual({
      overlayLocked: true,
      overlayOpacity: 1,
      overlayBounds: {
        dps: DEFAULT_OVERLAY_BOUNDS.dps,
        buffs: { x: -1800, y: 80, width: 360, height: 320 }
      }
    })
    expect(readOverlayWindowSettings({ overlayLocked: "yes", overlayOpacity: "nope" }).overlayLocked).toBe(false)
    expect(readOverlayWindowSettings({ overlayOpacity: "0.4" }).overlayOpacity).toBe(0.4)
  })
})

describe("overlay host commands", () => {
  it("loads saved window settings, applies lock, opacity, and reset, and writes them back", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-overlay-"))
    const user = path.join(dir, "user")
    mkdirSync(user, { recursive: true })
    const file = path.join(user, "settings.json")
    writeFileSync(file, JSON.stringify({
      overlayLocked: true,
      overlayOpacity: 5,
      overlayBounds: {
        dps: { x: 10, y: 10, width: 10, height: 10 },
        buffs: { x: -1800, y: 80, width: 360, height: 320 }
      }
    }))
    const host = new Host({ userData: user, dataDir: path.resolve("data"), network: false })
    const loaded = host.snapshot()
    expect(loaded.overlayLocked).toBe(true)
    expect(host.overlayLocked).toBe(true)
    expect(loaded.overlayOpacity).toBe(1)
    expect(host.overlayBounds.dps).toEqual(DEFAULT_OVERLAY_BOUNDS.dps)
    expect(host.overlayBounds.buffs).toEqual({ x: -1800, y: 80, width: 360, height: 320 })

    const unlocked = await host.command({ type: "overlay-lock", locked: false })
    expect(unlocked.overlayLocked).toBe(false)
    expect(unlocked.overlayOpacity).toBe(1)
    expect(host.overlayBounds.buffs.x).toBe(-1800)
    expect(host.overlayLocked).toBe(false)

    const tooLow = await host.command({ type: "overlay-opacity", opacity: 0.1 })
    expect(tooLow.overlayOpacity).toBe(0.35)
    const tooHigh = await host.command({ type: "overlay-opacity", opacity: 2 })
    expect(tooHigh.overlayOpacity).toBe(1)
    const faded = await host.command({ type: "overlay-opacity", opacity: 0.4 })
    expect(faded.overlayOpacity).toBe(0.4)
    expect(faded.overlayLocked).toBe(false)
    expect(host.overlayBounds.buffs).toEqual({ x: -1800, y: 80, width: 360, height: 320 })

    expect(host.rememberOverlayBounds("dps", { x: 1, y: 1, width: 10, height: 10 })).toBe(false)
    expect(host.overlayBounds.dps).toEqual(DEFAULT_OVERLAY_BOUNDS.dps)
    expect(host.rememberOverlayBounds("dps", { x: -1500, y: 60, width: 280, height: 200 })).toBe(true)
    expect(host.overlayBounds.dps).toEqual({ x: -1500, y: 60, width: 280, height: 200 })

    const reset = await host.command({ type: "reset-overlays" })
    expect(host.overlayBounds).toEqual(DEFAULT_OVERLAY_BOUNDS)
    expect(reset.overlayOpacity).toBe(0.4)
    expect(reset.overlayLocked).toBe(false)
    expect(host.overlayBounds).toEqual(DEFAULT_OVERLAY_BOUNDS)

    await new Promise((resolve) => setTimeout(resolve, 1000))
    host.close()
    const saved = JSON.parse(readFileSync(file, "utf8")) as {
      overlayLocked: boolean
      overlayOpacity: number
      overlayBounds: typeof DEFAULT_OVERLAY_BOUNDS
    }
    expect(saved.overlayLocked).toBe(false)
    expect(saved.overlayOpacity).toBe(0.4)
    expect(saved.overlayBounds).toEqual(DEFAULT_OVERLAY_BOUNDS)

    const again = new Host({ userData: user, dataDir: path.resolve("data"), network: false })
    expect(again.snapshot().overlayLocked).toBe(false)
    expect(again.overlayOpacity).toBe(0.4)
    expect(again.overlayBounds).toEqual(DEFAULT_OVERLAY_BOUNDS)
    again.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it("starts from unlocked, 95% opacity, and the default positions", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-overlay-default-"))
    const user = path.join(dir, "user")
    const host = new Host({ userData: user, dataDir: path.resolve("data"), network: false })
    const snap = host.snapshot()
    expect(snap.overlayLocked).toBe(false)
    expect(snap.overlayOpacity).toBe(0.95)
    expect(host.overlayBounds).toEqual(DEFAULT_OVERLAY_BOUNDS)
    host.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it("writes a pending settings change as soon as it is flushed", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-overlay-flush-"))
    const user = path.join(dir, "user")
    const file = path.join(user, "settings.json")
    const host = new Host({ userData: user, dataDir: path.resolve("data"), network: false })
    await host.command({ type: "overlay-opacity", opacity: 0.5 })
    expect(host.rememberOverlayBounds("buffs", { x: 416, y: 80, width: 320, height: 420 })).toBe(true)
    host.flushSettings()
    const saved = JSON.parse(readFileSync(file, "utf8")) as { overlayOpacity: number; overlayBounds: typeof DEFAULT_OVERLAY_BOUNDS }
    expect(saved.overlayOpacity).toBe(0.5)
    expect(saved.overlayBounds.buffs).toEqual({ x: 416, y: 80, width: 320, height: 420 })
    host.close()
    rmSync(dir, { recursive: true, force: true })
  })
})
