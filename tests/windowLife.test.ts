import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { defaultUserDataDir, focusTarget, planMainClose, planOverlayClose, resolveUserDataPath, USER_DATA_FOLDER } from "../src/main/windowLife"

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

  it("keeps the user data folder name Lorekeeper", () => {
    expect(USER_DATA_FOLDER).toBe("Lorekeeper")
    expect(defaultUserDataDir("C:\\Users\\Ada\\AppData\\Roaming", path.win32.join)).toBe("C:\\Users\\Ada\\AppData\\Roaming\\Lorekeeper")
    expect(defaultUserDataDir("/home/ada/.config", path.posix.join)).toBe("/home/ada/.config/Lorekeeper")
    const pkg = JSON.parse(readFileSync("package.json", "utf8")) as { name: string; productName: string }
    expect(pkg.name).toBe("lorekeeper")
    expect(pkg.productName).toBe("Lorekeeper")
    const builder = readFileSync("electron-builder.yml", "utf8")
    expect(builder).toMatch(/^appId: com\.projectauthors\.lorekeeper$/m)
    expect(builder).toMatch(/^productName: Lorekeeper$/m)
    expect(builder).toContain("shortcutName: Lorekeeper")
    expect(builder).toContain("uninstallDisplayName: Lorekeeper")
    const main = readFileSync("src/main/main.ts", "utf8")
    expect(main).toContain('defaultUserDataDir(app.getPath("appData"))')
  })

  it("resolves a relative user-data path on Windows and on POSIX", () => {
    expect(resolveUserDataPath("profiles/rah", "/tmp", path.posix.resolve)).toBe("/tmp/profiles/rah")
    expect(resolveUserDataPath("/abs/data", "/tmp", path.posix.resolve)).toBe("/abs/data")
    expect(resolveUserDataPath("profiles\\rah", "C:\\tmp", path.win32.resolve)).toBe("C:\\tmp\\profiles\\rah")
    expect(resolveUserDataPath("D:\\abs\\data", "C:\\tmp", path.win32.resolve)).toBe("D:\\abs\\data")
    const from = path.resolve("user-data-root")
    expect(resolveUserDataPath("profiles/rah", from)).toBe(path.resolve(from, "profiles/rah"))
    const absolute = path.resolve(from, "abs-data")
    expect(resolveUserDataPath(absolute, from)).toBe(absolute)
  })

  it("focuses the main window when a second launch arrives", () => {
    const overlay = { id: "dps", alwaysOnTop: true }
    const main = { id: "main", alwaysOnTop: false }
    expect(focusTarget([overlay, main])?.id).toBe("main")
    expect(focusTarget([overlay])?.id).toBe("dps")
    expect(focusTarget([])).toBeNull()
  })
})
