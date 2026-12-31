import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { execFileSync } from "node:child_process"
import { describe, expect, it } from "vitest"
import { overlayStacking, payloadOk, schemaAccepts } from "../src/shared/dataSync"
import type { SpellFile } from "../src/shared/loadout"
import { friendlySiteError } from "../src/main/patches"
import { checksumMatches, interpretRelease, outcomeFromFailure, parseSha256File, shouldCheckForUpdate, allowedUpdateUrl, sha256Of } from "../src/shared/update"
import { APP_VERSION, UPDATE_INTERVAL_MS, isNewerVersion } from "../src/shared/version"
import { refreshWikiCache } from "../src/main/dataRefresh"
import {
  HIDDEN_HELPER_OPTIONS,
  UPDATE_HEALTH_MS,
  UPDATE_KILL_GRACE_MS,
  UPDATE_POLL_MS,
  UPDATE_SETTLE_MS,
  UPDATE_WAIT_MS,
  destroyTrayForUpdate,
  destroyWindowsForUpdate,
  hiddenHelperLaunch,
  performUpdateShutdown,
  planUpdateShutdown,
  stageAndSwap,
  stageInstaller,
  updateStagingDir,
  updateTarget,
  updateWaitOutcome,
  vbsLiteral,
  windowsInstallScript,
  windowsSwapScript,
  writeScript,
  type HiddenHelperSpawn
} from "../src/main/updater"

/** Windows Script Host needs the UTF-16 mark to read a path that is not plain ASCII. */
function readScript(file: string): string {
  const bytes = readFileSync(file)
  expect([...bytes.subarray(0, 2)]).toEqual([0xff, 0xfe])
  return bytes.subarray(2).toString("utf16le")
}

describe("versions", () => {
  it("matches package.json", () => {
    const pkg = JSON.parse(readFileSync("package.json", "utf8")) as { version: string }
    expect(pkg.version).toBe(APP_VERSION)
    expect(APP_VERSION).toBe("1.2.3")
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
    const newer = interpretRelease(200, release("1.3.0"))
    expect(newer.status).toBe("available")
    expect(newer.release).toMatchObject({ version: "1.3.0", notes: "Notes for the release", setupUrl: null, setupShaUrl: null })
    const withSetup = interpretRelease(200, JSON.stringify({
      tag_name: "v1.3.0",
      body: "Notes",
      assets: [
        { name: "Lorekeeper.exe", browser_download_url: "https://github.com/melvindavis890/lorekeeper/releases/download/v1.3.0/Lorekeeper.exe" },
        { name: "Lorekeeper.exe.sha256", browser_download_url: "https://github.com/melvindavis890/lorekeeper/releases/download/v1.3.0/Lorekeeper.exe.sha256" },
        { name: "Lorekeeper-Setup.exe", browser_download_url: "https://github.com/melvindavis890/lorekeeper/releases/download/v1.3.0/Lorekeeper-Setup.exe" },
        { name: "Lorekeeper-Setup.exe.sha256", browser_download_url: "https://github.com/melvindavis890/lorekeeper/releases/download/v1.3.0/Lorekeeper-Setup.exe.sha256" }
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
    expect(script).toContain("pid = 4242")
    expect(script).toContain("Lorekeeper.exe.old")
    expect(script).toContain("Lorekeeper.exe.new")
    expect(script).toContain("MoveFile")
    expect(script).toContain(`WScript.Sleep ${UPDATE_HEALTH_MS}`)
    expect(script).toContain("ImageRunning")
    expect(scriptOrder(script, ["Do While ProcessAlive(pid)", "TryMove(fresh, exe)", `WScript.Sleep ${UPDATE_HEALTH_MS}`, "TryMove previous, exe"])).toBe(true)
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
    const script = windowsInstallScript(99, "C:\\Users\\Ada\\AppData\\Local\\Temp\\lorekeeper-update\\Lorekeeper-Setup.exe", "C:\\Users\\Ada\\AppData\\Local\\Programs\\Lorekeeper\\Lorekeeper.exe")
    expect(script).toContain("pid = 99")
    expect(script).toContain("/S")
    expect(script).toContain("Lorekeeper-Setup.exe")
    expect(script).toContain("Programs\\Lorekeeper\\Lorekeeper.exe")
    expect(script).not.toContain(".old")
    expect(script).not.toContain("lorekeeper-update.bat")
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
    expect(workflow).toContain("actions/cache@v4")
    expect(workflow).toContain("electron-builder\\Cache\\nsis")
    expect(workflow).toContain("nsis-3.0.4.1")
    expect(workflow).toContain("nsis-resources-3.4.1")
    expect(workflow).toContain("curl.exe -fL --retry 5 --retry-delay 5 --retry-all-errors")
    expect(workflow).toContain("Bin\\makensis.exe")
    expect(workflow).toContain("plugins\\x86-unicode\\StdUtils.dll")
    expect(workflow).toContain("Start-Sleep -Seconds 15")
    expect(workflow).toContain("workflow_dispatch:")
    expect(workflow).toContain('if ("${{ github.ref }}" -ne "refs/heads/main")')
    expect(workflow).toContain("already exists. Bump the version")
    expect(workflow).toContain('if ("${{ github.ref_name }}" -ne $tag)')
    expect(workflow).toContain("does not match package.json version")
    expect(workflow).toContain('--target "${{ github.sha }}"')
    expect(workflow).not.toContain('gh release create "${{ github.ref_name }}"')
  })
})

describe("windows updater helper", () => {
  const setup = "C:\\Users\\Ada\\AppData\\Local\\Temp\\lorekeeper-update\\Lorekeeper-Setup.exe"
  const installed = "C:\\Users\\Ada\\AppData\\Local\\Programs\\lorekeeper\\Lorekeeper.exe"
  const portable = "D:\\Games\\Lorekeeper.exe"

  it("waits a bounded time, then force-closes a process that never exits", () => {
    expect(updateWaitOutcome(0)).toEqual({ polls: 0, forced: false, elapsedMs: 0 })
    const quick = updateWaitOutcome(1000, UPDATE_WAIT_MS, UPDATE_POLL_MS)
    expect(quick.forced).toBe(false)
    expect(quick.polls).toBeGreaterThan(0)
    expect(quick.elapsedMs).toBeLessThan(UPDATE_WAIT_MS)
    const stuck = updateWaitOutcome(10 * 60 * 1000, UPDATE_WAIT_MS, UPDATE_POLL_MS)
    expect(stuck.forced).toBe(true)
    expect(stuck.polls).toBeLessThan(200)
    expect(stuck.elapsedMs).toBeGreaterThanOrEqual(UPDATE_WAIT_MS)
    expect(stuck.elapsedMs).toBeLessThan(UPDATE_WAIT_MS + UPDATE_POLL_MS)
  })

  it("generates a hidden install script with a finite wait and temp cleanup", () => {
    const scriptPath = "C:\\Users\\Ada\\AppData\\Local\\Temp\\lorekeeper-update\\lorekeeper-update.vbs"
    const script = windowsInstallScript(7680, setup, installed, { scriptPath })
    expect(script).toContain("pid = 7680")
    expect(script).toContain(`If waited >= ${UPDATE_WAIT_MS} Then`)
    expect(script).toContain(`WScript.Sleep ${UPDATE_POLL_MS}`)
    expect(script).toContain(`waited = waited + ${UPDATE_POLL_MS}`)
    expect(script).toContain(`WScript.Sleep ${UPDATE_KILL_GRACE_MS}`)
    expect(script).toContain(`WScript.Sleep ${UPDATE_SETTLE_MS}`)
    expect(script).toContain("TerminateProcess pid")
    expect(script.match(/^\s*Exit Do$/gm)).toHaveLength(1)
    expect(script).toContain("shell.Run Quote(setup) & \" /S\", 0, True")
    expect(script).toContain("shell.Run Quote(relaunch), 1, False")
    expect(script).toContain(setup)
    expect(script).toContain(installed)
    expect(script).toContain(scriptPath)
    expect(script).toContain("DeleteFile")
    expect(script).not.toContain(".bat")
    expect(script).not.toContain(".old")
    expectNoConsole(script)
    expect(scriptOrder(script, [
      "Do While ProcessAlive(pid)",
      "TerminateProcess pid",
      "Exit Do",
      "shell.Run Quote(setup) & \" /S\", 0, True",
      "shell.Run Quote(relaunch), 1, False",
      "DeleteFile"
    ])).toBe(true)
  })

  it("generates a portable swap that rolls back and cannot loop forever", () => {
    const fresh = "C:\\Users\\Ada\\AppData\\Local\\Temp\\lorekeeper-update\\Lorekeeper.exe.new"
    const scriptPath = "C:\\Users\\Ada\\AppData\\Local\\Temp\\lorekeeper-update\\lorekeeper-update.vbs"
    const script = windowsSwapScript(4242, portable, { fresh, scriptPath, waitMs: 0 })
    expect(script).toContain("pid = 4242")
    expect(script).toContain("If waited >= 0 Then")
    expect(script).toContain(`${portable}.old`)
    expect(script).toContain(fresh)
    expect(script).toContain(scriptPath)
    expect(script).toContain(`WScript.Sleep ${UPDATE_HEALTH_MS}`)
    expect(script).toContain("ImageRunning(\"Lorekeeper.exe\")")
    expect(script.match(/^\s*Exit Do$/gm)).toHaveLength(1)
    expect(script.match(/^\s*TerminateProcess pid$/gm)?.length).toBeGreaterThanOrEqual(2)
    expectNoConsole(script)
    expect(scriptOrder(script, [
      "Exit Do",
      "TryMove(exe, previous)",
      "TryMove(fresh, exe)",
      "shell.Run Quote(exe), 1, False",
      `WScript.Sleep ${UPDATE_HEALTH_MS}`,
      "TryMove previous, exe"
    ])).toBe(true)
  })

  it("quotes paths and refuses to let a path break out of the script", () => {
    const spaced = windowsInstallScript(7, "C:\\Users\\Ada Lovelace\\Temp\\Lorekeeper-Setup.exe", "C:\\Users\\Ada Lovelace\\Programs\\lorekeeper\\Lorekeeper.exe")
    expect(spaced).toContain("setup = \"C:\\Users\\Ada Lovelace\\Temp\\Lorekeeper-Setup.exe\"")
    expect(spaced).toContain("relaunch = \"C:\\Users\\Ada Lovelace\\Programs\\lorekeeper\\Lorekeeper.exe\"")
    const evil = "C:\\Temp\\x\" & WScript.Quit & \"y\\Lorekeeper-Setup.exe"
    const injected = windowsInstallScript(5, evil, "C:\\App\\Lorekeeper.exe")
    const setupLine = injected.split(/\r?\n/).find((line) => line.startsWith("setup = "))
    expect(setupLine).toBe("setup = \"C:\\Temp\\x\"\" & WScript.Quit & \"\"y\\Lorekeeper-Setup.exe\"")
    const broken = windowsInstallScript(5, "C:\\Temp\\a\r\nWScript.Quit\r\nb\\Lorekeeper-Setup.exe", "C:\\App\\Lorekeeper.exe")
    expect(broken).not.toMatch(/^WScript\.Quit$/m)
    expect(windowsInstallScript(Number.NaN, setup, installed)).toContain("pid = 0")
    expect(windowsInstallScript(-4, setup, installed)).toContain("pid = 0")
    expect(windowsSwapScript(8.9, portable)).toContain("pid = 8")
  })

  it("stages the installer and the helper in temp and launches wscript hidden", () => {
    const root = mkdtempSync(path.join(tmpdir(), "lk-upd-"))
    try {
      const exe = path.join(root, "Programs", "lorekeeper", "Lorekeeper.exe")
      const seen = fakeSpawn()
      const staged = stageInstaller(exe, Buffer.from("MZ-setup"), 7680, { tmp: root, spawn: seen.spawn, systemRoot: "C:\\Windows" })
      expect(staged.dir).toBe(updateStagingDir(root))
      expect(staged.setup && staged.setup.startsWith(staged.dir)).toBe(true)
      expect(staged.script.startsWith(staged.dir)).toBe(true)
      expect(staged.script.includes(`${path.sep}Programs${path.sep}`)).toBe(false)
      expect(staged.setup?.includes(`${path.sep}Programs${path.sep}`)).toBe(false)
      expect(existsSync(path.join(path.dirname(exe), "lorekeeper-update.bat"))).toBe(false)
      expect(existsSync(path.join(path.dirname(exe), "Lorekeeper-Setup.exe"))).toBe(false)
      expect(readFileSync(staged.setup || "").equals(Buffer.from("MZ-setup"))).toBe(true)
      const text = readScript(staged.script)
      expect(text).toContain("pid = 7680")
      expect(text).toContain("/S")
      expect(text).toContain(staged.setup || "")
      expect(text).toContain(exe)
      expect(text).toContain(staged.script)
      expectNoConsole(text)
      expect(seen.calls).toHaveLength(1)
      expect(seen.calls[0].command).toBe("C:\\Windows\\System32\\wscript.exe")
      expect(seen.calls[0].args).toEqual(["//B", "//Nologo", staged.script])
      expect(seen.calls[0].options).toEqual(HIDDEN_HELPER_OPTIONS)
      expect(seen.unrefed).toBe(true)
      expect(hiddenHelperLaunch(staged.script, "C:\\Windows").command.toLowerCase()).not.toContain("cmd.exe")
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it("keeps an accented Windows user name intact in the script", () => {
    const root = mkdtempSync(path.join(tmpdir(), "lk-Zoë-名前-"))
    try {
      const exe = path.join(root, "Lorekeeper.exe")
      const staged = stageInstaller(exe, Buffer.from("MZ"), 7, { tmp: root, spawn: fakeSpawn().spawn })
      expect(readScript(staged.script)).toContain(vbsLiteral(exe))
      if (process.platform !== "win32") return
      const made = path.join(root, "made.txt")
      const script = path.join(root, "try.vbs")
      writeScript(script, `CreateObject("Scripting.FileSystemObject").CreateTextFile(${vbsLiteral(made)}).Close`)
      execFileSync(path.win32.join(process.env.SystemRoot || "C:\\Windows", "System32", "cscript.exe"), ["//B", "//Nologo", script], { timeout: 60_000 })
      expect(existsSync(made)).toBe(true)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it("stages a portable exe in temp and swaps it without a console helper", () => {
    const root = mkdtempSync(path.join(tmpdir(), "lk-port-"))
    try {
      const exe = path.join(root, "Portable", "Lorekeeper.exe")
      const seen = fakeSpawn()
      const staged = stageAndSwap(exe, Buffer.from("MZ-portable"), 4242, { tmp: root, spawn: seen.spawn, systemRoot: "D:\\Windows" })
      expect(staged.fresh && staged.fresh.startsWith(updateStagingDir(root))).toBe(true)
      expect(staged.script.startsWith(updateStagingDir(root))).toBe(true)
      expect(existsSync(path.join(path.dirname(exe), "Lorekeeper.exe.new"))).toBe(false)
      expect(existsSync(path.join(path.dirname(exe), "lorekeeper-update.bat"))).toBe(false)
      expect(readFileSync(staged.fresh || "").equals(Buffer.from("MZ-portable"))).toBe(true)
      const text = readScript(staged.script)
      expect(text).toContain("pid = 4242")
      expect(text).toContain(staged.fresh || "")
      expect(text).toContain(`${exe}.old`)
      expect(text).toContain("MoveFile")
      expect(text).not.toContain("/S")
      expectNoConsole(text)
      expect(seen.calls[0].command).toBe("D:\\Windows\\System32\\wscript.exe")
      expect(seen.calls[0].args[0]).toBe("//B")
      expect(seen.calls[0].options.shell).toBe(false)
      expect(seen.calls[0].options.detached).toBe(true)
      expect(seen.calls[0].options.stdio).toBe("ignore")
      expect(seen.calls[0].options.windowsHide).toBe(true)
      expect(seen.unrefed).toBe(true)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it("shuts the app down hard so a tray close cannot leave the pid alive", () => {
    expect(planUpdateShutdown()).toEqual({
      hardExit: true,
      exitCode: 0,
      destroyTray: true,
      destroyWindows: true,
      skipCloseHandlers: true,
      releaseSingleInstanceLock: true
    })
    const order: string[] = []
    performUpdateShutdown({
      markQuitting: () => order.push("quitting"),
      destroyTray: () => {
        order.push("tray")
        throw new Error("tray already destroyed")
      },
      destroyWindows: () => order.push("windows"),
      releaseSingleInstanceLock: () => order.push("lock"),
      exit: (code) => order.push(`exit:${code}`)
    })
    expect(order).toEqual(["quitting", "tray", "windows", "lock", "exit:0"])

    const events: string[] = []
    const live = {
      isDestroyed: () => false,
      removeAllListeners: (event: string) => events.push(`remove:${event}`),
      destroy: () => events.push("destroy")
    }
    const gone = {
      isDestroyed: () => true,
      removeAllListeners: () => events.push("skip-remove"),
      destroy: () => events.push("skip-destroy")
    }
    destroyWindowsForUpdate([gone, live])
    expect(events).toEqual(["remove:close", "destroy"])

    let destroyed = false
    expect(destroyTrayForUpdate(null)).toBeNull()
    expect(destroyTrayForUpdate({ isDestroyed: () => true, destroy: () => { destroyed = true } })).toBeNull()
    expect(destroyed).toBe(false)
    expect(destroyTrayForUpdate({ isDestroyed: () => false, destroy: () => { destroyed = true } })).toBeNull()
    expect(destroyed).toBe(true)
  })
})

function expectNoConsole(script: string) {
  expect(script).not.toMatch(/\bfind(\.exe)?\b/i)
  expect(script).not.toMatch(/\btasklist\b/i)
  expect(script).not.toMatch(/\bcmd\.exe\b/i)
  expect(script.toLowerCase()).not.toContain("goto")
}

function scriptOrder(script: string, parts: string[]): boolean {
  let at = -1
  for (const part of parts) {
    const next = script.indexOf(part, at + 1)
    if (next < 0) return false
    at = next
  }
  return true
}

function fakeSpawn() {
  const calls: Array<{ command: string; args: string[]; options: typeof HIDDEN_HELPER_OPTIONS }> = []
  let unrefed = false
  const spawn: HiddenHelperSpawn = (command, args, options) => {
    calls.push({ command, args: [...args], options })
    return { unref: () => { unrefed = true } }
  }
  return {
    spawn,
    calls,
    get unrefed() {
      return unrefed
    }
  }
}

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
