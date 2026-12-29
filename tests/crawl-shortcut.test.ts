// @vitest-environment jsdom
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { Host } from "../src/main/host"
import type { Command, Snapshot } from "../src/shared/view"

const ROOT = path.join(__dirname, "..")
const dir = mkdtempSync(path.join(os.tmpdir(), "chron-crawl-shortcut-"))
let host: Host
let snapshot: Snapshot
let publish: (next: Snapshot) => void
const commands: Command[] = []

const press = (init: KeyboardEventInit) =>
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "d", ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true, ...init }))

beforeAll(async () => {
  const log = path.join(dir, "eqlog_Rahh_freeport.txt")
  const userData = path.join(dir, "user")
  mkdirSync(userData)
  writeFileSync(log, "[Thu Dec 24 18:00:00 2026] You have entered Kaesora 4 (Refined).\n")
  host = new Host({ userData, dataDir: path.join(ROOT, "data"), logPath: log, network: false })
  await host.start()
  await host.whenIdle()
  snapshot = host.snapshot()
  HTMLCanvasElement.prototype.getContext = () => null
  window.lorekeeper = {
    command: async (cmd) => {
      commands.push(cmd)
      snapshot = await host.command(cmd)
      publish(snapshot)
      return { ok: true }
    },
    onSnapshot: (cb) => {
      publish = cb
    }
  }
  document.body.innerHTML = '<div id="app"></div>'
  await import("../src/renderer/app")
  publish(snapshot)
})

afterAll(() => {
  host?.close()
  rmSync(dir, { recursive: true, force: true })
})

describe("Ctrl+Shift+D crawl shortcut", () => {
  it("ignores key repeat and toggles crawl when repeat is false", async () => {
    press({ repeat: true })
    await Promise.resolve()
    expect(commands.filter((cmd) => cmd.type === "spawn-crawl")).toEqual([])
    expect(host.snapshot().spawns.crawl.on).toBe(false)

    press({ repeat: false })
    await Promise.resolve()
    expect(commands.at(-1)).toEqual({ type: "spawn-crawl", on: true })
    expect(host.snapshot().spawns.crawl.on).toBe(true)

    press({ repeat: true })
    await Promise.resolve()
    expect(host.snapshot().spawns.crawl.on).toBe(true)

    press({ repeat: false })
    await Promise.resolve()
    expect(commands.at(-1)).toEqual({ type: "spawn-crawl", on: false })
    expect(host.snapshot().spawns.crawl.on).toBe(false)
  })
})
