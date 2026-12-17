import { describe, expect, it } from "vitest"
import { focusTarget, planMainClose, planOverlayClose, resolveUserDataPath } from "../src/main/windowLife"

describe("window close", () => {
  it("quits and closes overlays when the window closes", () => {
    expect(planMainClose({ minimizeToTray: false, quitting: false })).toEqual({ hide: false, closeOverlays: true })
  })

  it("hides to the tray without closing overlays when that setting is on", () => {
    expect(planMainClose({ minimizeToTray: true, quitting: false })).toEqual({ hide: true, closeOverlays: false })
  })

  it("closes overlays when the app is already quitting", () => {
    expect(planMainClose({ minimizeToTray: true, quitting: true })).toEqual({ hide: false, closeOverlays: true })
  })

  it("hides an overlay the user closed and lets the app close it for real", () => {
    expect(planOverlayClose({ quitting: false, closingForApp: false })).toEqual({ hide: true })
    expect(planOverlayClose({ quitting: true, closingForApp: false })).toEqual({ hide: false })
    expect(planOverlayClose({ quitting: false, closingForApp: true })).toEqual({ hide: false })
  })

  it("resolves a relative user-data path and keeps an absolute one", () => {
    expect(resolveUserDataPath("profiles/rah", "/tmp")).toBe("/tmp/profiles/rah")
    expect(resolveUserDataPath("/abs/data", "/tmp")).toBe("/abs/data")
  })

  it("focuses the main window when a second launch arrives", () => {
    const overlay = { id: "dps", alwaysOnTop: true }
    const main = { id: "main", alwaysOnTop: false }
    expect(focusTarget([overlay, main])?.id).toBe("main")
    expect(focusTarget([overlay])?.id).toBe("dps")
    expect(focusTarget([])).toBeNull()
  })
})
