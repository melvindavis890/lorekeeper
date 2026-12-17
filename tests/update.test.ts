import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { overlayStacking, payloadOk, schemaAccepts } from "../src/shared/dataSync"
import type { SpellFile } from "../src/shared/loadout"
import { friendlySiteError } from "../src/main/patches"
import { checksumMatches, interpretRelease, outcomeFromFailure, parseSha256File, shouldCheckForUpdate, allowedUpdateUrl, sha256Of } from "../src/shared/update"
import { APP_VERSION, UPDATE_INTERVAL_MS, isNewerVersion } from "../src/shared/version"
import { refreshWikiCache } from "../src/main/dataRefresh"
import { updateTarget, windowsInstallScript, windowsSwapScript } from "../src/main/updater"

describe("versions", () => {
  it("matches package.json", () => {
    const pkg = JSON.parse(readFileSync("package.json", "utf8")) as { version: string }
    expect(pkg.version).toBe(APP_VERSION)
    expect(APP_VERSION).toBe("1.0.2")
    const pkgScripts = JSON.parse(readFileSync("package.json", "utf8")) as { scripts: { "dist:win": string } }
    expect(pkgScripts.scripts["dist:win"]).toContain("--publish never")
  })
})

describe("update checks", () => {
  const release = (version: string, assets = true) => JSON.stringify({
    tag_name: `v${version}`,
    body: "Notes for the release",
    assets: assets
      ? [
          { name: "Lorekeeper.exe", browser_download_url: "https://github.com/melvindavis890/lorekeeper/releases/download/v9/Lorekeeper.exe" },
          { name: "Lorekeeper.exe.sha256", browser_download_url: "https://github.com/melvindavis890/lorekeeper/releases/download/v9/Lorekeeper.exe.sha256" }
        ]
      : []
  })

  it("compares versions and stays quiet when nothing is newer", () => {
    expect(interpretRelease(404, "")).toEqual({ status: "none", release: null })
    expect(interpretRelease(403, "").status).toBe("limited")
    expect(interpretRelease(429, "").detail).toMatch(/rate-limiting/)
    expect(interpretRelease(200, "not-json").detail).toMatch(/could not be read/)
    expect(interpretRelease(200, "null").detail).toMatch(/could not be read/)
    expect(interpretRelease(200, JSON.stringify({ tag_name: "v9.0.0", assets: {} })).detail).toMatch(/release files/)
    expect(isNewerVersion("1.1", "1.0.0")).toBe(true)
    expect(isNewerVersion("v1.1", "1.0.0")).toBe(true)
    expect(isNewerVersion("1.0.0", "1.1")).toBe(false)
    expect(friendlySiteError("getaddrinfo EAI_AGAIN www.everquestlegends.com")).toBe("Couldn't reach everquestlegends.com.")
    expect(friendlySiteError("notes.json is missing")).toBe("notes.json is missing")
    expect(interpretRelease(200, release("0.9.0")).status).toBe("current")
    expect(interpretRelease(200, release("1.0.0")).status).toBe("current")
    const newer = interpretRelease(200, release("1.2.0"))
    expect(newer.status).toBe("available")
    expect(newer.release).toMatchObject({ version: "1.2.0", notes: "Notes for the release", setupUrl: null, setupShaUrl: null })
    const withSetup = interpretRelease(200, JSON.stringify({
      tag_name: "v1.2.0",
      body: "Notes",
      assets: [
        { name: "Lorekeeper.exe", browser_download_url: "https://github.com/melvindavis890/lorekeeper/releases/download/v1.2.0/Lorekeeper.exe" },
        { name: "Lorekeeper.exe.sha256", browser_download_url: "https://github.com/melvindavis890/lorekeeper/releases/download/v1.2.0/Lorekeeper.exe.sha256" },
        { name: "Lorekeeper-Setup.exe", browser_download_url: "https://github.com/melvindavis890/lorekeeper/releases/download/v1.2.0/Lorekeeper-Setup.exe" },
        { name: "Lorekeeper-Setup.exe.sha256", browser_download_url: "https://github.com/melvindavis890/lorekeeper/releases/download/v1.2.0/Lorekeeper-Setup.exe.sha256" }
      ]
    }))
    expect(withSetup.release?.setupUrl).toContain("Lorekeeper-Setup.exe")
    expect(withSetup.release?.setupShaUrl).toContain("Lorekeeper-Setup.exe.sha256")
    expect(interpretRelease(200, release("2.0.0", false)).status).toBe("none")
    expect(outcomeFromFailure(new Error("The site returned 404.")).status).toBe("none")
    expect(outcomeFromFailure(new Error("timed out")).status).toBe("offline")
  })

  it("throttles automatic checks and always allows a manual one", () => {
    const now = 1_000_000
    expect(shouldCheckForUpdate({ enabled: true, manual: false, lastCheckedAt: null, now })).toBe(true)
    expect(shouldCheckForUpdate({ enabled: false, manual: false, lastCheckedAt: null, now })).toBe(false)
    expect(shouldCheckForUpdate({ enabled: false, manual: true, lastCheckedAt: now, now })).toBe(true)
    expect(shouldCheckForUpdate({ enabled: true, manual: false, lastCheckedAt: now - UPDATE_INTERVAL_MS + 1, now })).toBe(false)
    expect(shouldCheckForUpdate({ enabled: true, manual: false, lastCheckedAt: now - UPDATE_INTERVAL_MS, now })).toBe(true)
  })

  it("checks the published sha256 and refuses other hosts", () => {
    const bytes = Buffer.from("lorekeeper")
    const hash = sha256Of(bytes)
    expect(parseSha256File(`${hash}  Lorekeeper.exe`)).toBe(hash)
    expect(parseSha256File(hash)).toBe(hash)
    expect(checksumMatches(bytes, `${hash} *Lorekeeper.exe`)).toBe(true)
    expect(checksumMatches(bytes, "00".repeat(32))).toBe(false)
    expect(allowedUpdateUrl("https://api.github.com/repos/melvindavis890/lorekeeper/releases/latest")).toBe(true)
    expect(allowedUpdateUrl("https://github.com/melvindavis890/lorekeeper/releases/download/v1.0.0/Lorekeeper.exe")).toBe(true)
    expect(allowedUpdateUrl("https://objects.githubusercontent.com/lorekeeper/Lorekeeper.exe")).toBe(true)
    expect(allowedUpdateUrl("https://evil.example/Lorekeeper.exe")).toBe(false)
    expect(allowedUpdateUrl("http://github.com/melvindavis890/lorekeeper/Lorekeeper.exe")).toBe(false)
    expect(allowedUpdateUrl("https://github.com/other/lorekeeper/Lorekeeper.exe")).toBe(false)
    expect(allowedUpdateUrl("https://github.com/x/y/melvindavis890/lorekeeper/z")).toBe(false)
    expect(allowedUpdateUrl("https://github.com/melvindavis890/lorekeeper/")).toBe(false)
    expect(allowedUpdateUrl("https://api.github.com/repos/other/lorekeeper/releases/latest")).toBe(false)
    expect(allowedUpdateUrl("https://raw.githubusercontent.com/melvindavis890/lorekeeper/main/data/spells.json")).toBe(true)
  })

  it("writes a helper that swaps the exe and can roll back", () => {
    const script = windowsSwapScript(4242, "C:\\Games\\Lorekeeper.exe")
    expect(script).toContain("4242")
    expect(script).toContain("Lorekeeper.exe.old")
    expect(script).toContain("Lorekeeper.exe.new")
    expect(script).toContain("move /Y")
    expect(script).toContain("timeout /t 8")
  })

  it("updates a portable exe in place and an installed copy through the per-user installer", () => {
    expect(updateTarget({ platform: "linux", portableFile: "", execPath: "/usr/bin/electron" })).toBeNull()
    expect(updateTarget({ platform: "win32", portableFile: "C:\\Portable\\Lorekeeper.exe", execPath: "C:\\Temp\\Lorekeeper.exe" })).toEqual({
      kind: "portable",
      exe: "C:\\Portable\\Lorekeeper.exe"
    })
    expect(updateTarget({ platform: "win32", portableFile: "", execPath: "C:\\Users\\Ada\\AppData\\Local\\Programs\\Lorekeeper\\Lorekeeper.exe" })).toEqual({
      kind: "installed",
      exe: "C:\\Users\\Ada\\AppData\\Local\\Programs\\Lorekeeper\\Lorekeeper.exe"
    })
    expect(updateTarget({ platform: "win32", portableFile: "", execPath: "C:\\dev\\electron.exe" })).toBeNull()
    const script = windowsInstallScript(99, "C:\\Users\\Ada\\AppData\\Local\\Programs\\Lorekeeper\\Lorekeeper-Setup.exe", "C:\\Users\\Ada\\AppData\\Local\\Programs\\Lorekeeper\\Lorekeeper.exe")
    expect(script).toContain("99")
    expect(script).toContain("/S")
    expect(script).toContain("Lorekeeper-Setup.exe")
    expect(script).not.toContain(".old")
    const builder = readFileSync("electron-builder.yml", "utf8")
    expect(builder).toMatch(/perMachine:\s*false/)
    expect(builder).toMatch(/allowElevation:\s*false/)
    expect(builder).toContain("createDesktopShortcut: always")
    expect(builder).toContain("createStartMenuShortcut: true")
    expect(builder).toContain("Lorekeeper-Setup.${ext}")
    const workflow = readFileSync(".github/workflows/release.yml", "utf8")
    expect(workflow).toContain("Lorekeeper-Setup.exe")
    expect(workflow).toContain("Lorekeeper.exe.sha256")
    expect(workflow).toContain("CC BY-SA 4.0")
    expect(workflow).not.toContain("-NoNewline")
  })
})

describe("wiki data cache", () => {
  it("accepts schema 1 and rejects anything else", () => {
    expect(schemaAccepts({ schema: 1 })).toBe(true)
    expect(schemaAccepts({ schema: 2 })).toBe(false)
    expect(payloadOk("spells.json", { classes: {} })).toBe(true)
    expect(payloadOk("spells.json", [])).toBe(false)
    expect(payloadOk("epics.json", [{ class: "Shaman" }])).toBe(true)
  })

  it("overlays stacking groups onto matching buffs", () => {
    const spells = {
      classes: {
        Shaman: {
          spells: [{
            name: "Spirit of Cat",
            buff: { stacking_groups: [], stacking_listed_bonus: {} }
          }]
        }
      }
    } as unknown as SpellFile
    overlayStacking(spells, {
      groups: [{ group: "Agility", members: [{ spell: "Spirit of Cat", listed_bonus: "+27" }] }]
    })
    expect(spells.classes.Shaman.spells[0].buff?.stacking_groups).toEqual(["Agility"])
  })

  it("keeps the previous cache when the download is offline or the schema is wrong", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-data-"))
    const fetchText = async (url: string) => {
      if (url.endsWith("/schema.json")) return { status: 200, body: JSON.stringify({ schema: 2, files: [] }) }
      return { status: 500, body: "" }
    }
    expect(await refreshWikiCache(dir, fetchText)).toBeNull()
    const offline = async () => ({ status: 404, body: "" })
    expect(await refreshWikiCache(dir, offline)).toBeNull()
    rmSync(dir, { recursive: true, force: true })
  })
})
