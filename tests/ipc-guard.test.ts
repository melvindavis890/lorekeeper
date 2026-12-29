import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { describe, expect, it } from "vitest"
import { Host } from "../src/main/host"
import { readCommand, trustedSender } from "../src/main/ipcGuard"

const page = path.join(tmpdir(), "app 1", "renderer")

describe("who may send commands", () => {
  const event = (url: string) => {
    const frame = { url }
    const sender = { mainFrame: frame as unknown, isDestroyed: () => false }
    return { sender, senderFrame: frame as { url: string } | null }
  }
  const own = pathToFileURL(path.join(page, "index.html")).href

  it("accepts our own pages in our own windows", () => {
    const main = event(own)
    const overlay = event(`${pathToFileURL(path.join(page, "overlay.html")).href}?panel=dps`)
    expect(trustedSender(main, [main.sender], page)).toBe(true)
    expect(trustedSender(overlay, [main.sender, overlay.sender], page)).toBe(true)
  })

  it("refuses other pages, frames, and windows", () => {
    for (const url of ["https://example.com/index.html", "about:blank", "", "data:text/html,hi", pathToFileURL(path.join(tmpdir(), "index.html")).href]) {
      const other = event(url)
      expect(trustedSender(other, [other.sender], page), url).toBe(false)
    }
    const stranger = event(own)
    expect(trustedSender(stranger, [], page)).toBe(false)
    const inner = event(own)
    expect(trustedSender({ ...inner, senderFrame: { url: own } }, [inner.sender], page)).toBe(false)
    expect(trustedSender({ ...inner, senderFrame: null }, [inner.sender], page)).toBe(false)
  })
})

describe("what a command may look like", () => {
  it("passes known commands with only their own fields", () => {
    expect(readCommand({ type: "theme", theme: "light", extra: 1 })).toEqual({ type: "theme", theme: "light" })
    expect(readCommand({ type: "select-fight", id: "live" })).toEqual({ type: "select-fight", id: "live" })
    expect(readCommand({ type: "spawn-options", warnSec: 30 })).toEqual({ type: "spawn-options", warnSec: 30 })
    expect(readCommand({ type: "set-compare", a: null, b: "x" })).toEqual({ type: "set-compare", a: null, b: "x" })
    expect(readCommand({ type: "set-bows", a: null, b: "x" })).toEqual({ type: "set-bows", a: null, b: "x" })
  })

  it("refuses unknown types, missing fields, and wrong shapes", () => {
    for (const bad of [null, "snapshot", [], {}, { type: 4 }, { type: "nope" }, { type: "toString" }, { type: "__proto__" }, { type: "theme" }, { type: "set-warn", seconds: Number.NaN }, { type: "merge-fights", ids: [1, "2"] }, { type: "hide-tell-sender", name: "x".repeat(3_000_000) }]) {
      expect(readCommand(bad), JSON.stringify(bad)?.slice(0, 60)).toBeNull()
    }
  })

  it("leaves the log folder to the folder picker", () => {
    expect(readCommand({ type: "set-log-dir", dir: "C:\\Windows\\System32\\calc.exe" })).toBeNull()
  })
})

describe("the log folder", () => {
  it("takes only a folder that exists, and never opens a file as one", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-dir-"))
    try {
      const user = path.join(dir, "user")
      const logs = path.join(dir, "Logs")
      const program = path.join(dir, "calc.exe")
      mkdirSync(user)
      mkdirSync(logs)
      writeFileSync(program, "MZ")
      const host = new Host({ userData: user, dataDir: path.resolve("data"), network: false })
      expect((await host.command({ type: "set-log-dir", dir: logs })).logDir).toBe(logs)
      expect(host.logFolder()).toBe(logs)
      for (const bad of [program, path.join(dir, "gone"), "Logs", "", 5 as unknown as string]) {
        expect((await host.command({ type: "set-log-dir", dir: bad })).logDir).toBe(logs)
      }
      const log = path.join(logs, "eqlog_Mira_testserver.txt")
      writeFileSync(log, "")
      expect(host.listsLog(path.join(dir, "calc.exe"))).toBe(false)
      host.close()
      // A setting saved before this check existed.
      writeFileSync(path.join(user, "settings.json"), JSON.stringify({ logDir: program }))
      const old = new Host({ userData: user, dataDir: path.resolve("data"), network: false })
      expect(old.logFolder()).toBeNull()
      old.close()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
