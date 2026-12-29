import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { Host } from "../src/main/host"
import { readSettingsJson, writeTextAtomic } from "../src/main/settingsFile"

const dataDir = path.resolve("data")
const fail = (code: string) => Object.assign(new Error(code), { code })
let dir = ""
let file = ""

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "lk-settings-"))
  file = path.join(dir, "settings.json")
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const saved = (name = "settings.json") => JSON.parse(readFileSync(path.join(dir, name), "utf8")) as { theme: string }

describe("settings that will not open", () => {
  it("waits out a short lock", () => {
    writeFileSync(file, JSON.stringify({ theme: "light" }))
    let calls = 0
    const read = (name: string) => {
      if (++calls < 3) throw fail("EBUSY")
      return readFileSync(name, "utf8")
    }
    expect(readSettingsJson(file, read)).toEqual({ raw: { theme: "light" }, state: "ok" })
    expect(calls).toBe(3)
  })

  it.each(["EBUSY", "EPERM", "EACCES", "EIO"])("never treats %s as a broken file", (code) => {
    writeFileSync(file, JSON.stringify({ theme: "light" }))
    expect(readSettingsJson(file, () => { throw fail(code) })).toEqual({ raw: {}, state: "locked" })
    expect(readdirSync(dir)).toEqual(["settings.json"])
  })

  it("does not write over a file it could not read", async () => {
    // A directory cannot be read as a file on any platform, even by root.
    mkdirSync(file)
    writeFileSync(path.join(file, "keep.txt"), "mine")
    const host = new Host({ userData: dir, dataDir, network: false })
    expect(host.snapshot().settingsNotice).toMatch(/untouched/)
    await host.command({ type: "theme", theme: "light" })
    host.flushSettings()
    host.close()
    expect(readFileSync(path.join(file, "keep.txt"), "utf8")).toBe("mine")
    expect(readdirSync(dir).filter((name) => /settings\.json./.test(name))).toEqual([])
  })

  it("keeps the old file when the rename never succeeds", () => {
    writeFileSync(file, "old")
    expect(() => writeTextAtomic(file, "new", () => { throw fail("EPERM") })).toThrow("EPERM")
    expect(readFileSync(file, "utf8")).toBe("old")
    expect(readdirSync(dir)).toEqual(["settings.json"])
  })
})

describe("the settings backup", () => {
  it("keeps what a run started with, and goes back to it when the file breaks", async () => {
    writeFileSync(file, `\ufeff${JSON.stringify({ theme: "light", buffWarnSec: 33 })}`)
    const host = new Host({ userData: dir, dataDir, network: false })
    expect(host.snapshot().settingsNotice).toBeNull()
    await host.command({ type: "theme", theme: "dark" })
    host.flushSettings()
    host.close()
    expect(saved().theme).toBe("dark")
    expect(readFileSync(`${file}.bak`, "utf8")).toContain("\"light\"")

    writeFileSync(file, "{ half a fi")
    const again = new Host({ userData: dir, dataDir, network: false })
    expect(again.snapshot()).toMatchObject({ theme: "light", buffWarnSec: 33 })
    expect(again.snapshot().settingsNotice).toMatch(/last good copy/)
    again.close()
    expect(saved().theme).toBe("light")
    expect(readFileSync(`${file}.broken`, "utf8")).toBe("{ half a fi")
  })

  it("keeps a damaged file through the saves that follow", async () => {
    writeFileSync(file, "{ my only cop")
    const host = new Host({ userData: dir, dataDir, network: false })
    expect(host.snapshot().settingsNotice).toMatch(/settings\.json\.broken/)
    await host.command({ type: "theme", theme: "light" })
    host.flushSettings()
    host.close()
    expect(saved().theme).toBe("light")
    expect(readFileSync(`${file}.broken`, "utf8")).toBe("{ my only cop")
  })

  it("starts from defaults only when there is no good copy", () => {
    writeFileSync(file, "[]")
    expect(readSettingsJson(file).state).toBe("reset")
    expect(readFileSync(`${file}.broken`, "utf8")).toBe("[]")
    expect(existsSync(`${file}.bak`)).toBe(false)
    rmSync(file)
    expect(readSettingsJson(file)).toEqual({ raw: {}, state: "ok" })
    expect(existsSync(file)).toBe(false)
  })
})
