// @vitest-environment jsdom
// @vitest-environment-options {"url": "http://localhost/overlay.html?panel=buffs"}
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { Host } from "../src/main/host"
import type { Command, Snapshot } from "../src/shared/view"

const ROOT = path.join(__dirname, "..")
const dir = mkdtempSync(path.join(os.tmpdir(), "chron-crawl-overlay-"))
let host: Host
let snapshot: Snapshot
let publish: (next: Snapshot) => void
const commands: Command[] = []

beforeAll(async () => {
  const log = path.join(dir, "eqlog_Rahh_freeport.txt")
  const userData = path.join(dir, "user")
  mkdirSync(userData)
  writeFileSync(log, "[Thu Dec 24 18:00:00 2026] You have entered Kaesora 4 (Refined).\n")
  host = new Host({ userData, dataDir: path.join(ROOT, "data"), logPath: log, network: false })
  await host.start()
  await host.whenIdle()
  snapshot = host.snapshot()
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
  document.body.innerHTML = '<div id="overlay"></div>'
  await import("../src/renderer/overlay")
  publish(snapshot)
})

afterAll(() => {
  host?.close()
  rmSync(dir, { recursive: true, force: true })
})

describe("Buffs overlay Dungeon Crawl toggle", () => {
  it("starts and stops crawl from the overlay button", async () => {
    const button = () => document.getElementById("overlay-crawl") as HTMLButtonElement
    expect(button().textContent).toBe("Dungeon Crawl")
    button().click()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(commands.at(-1)).toEqual({ type: "spawn-crawl", on: true })
    expect(host.snapshot().spawns.crawl.on).toBe(true)
    expect(button().textContent).toBe("End crawl")

    button().click()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(commands.at(-1)).toEqual({ type: "spawn-crawl", on: false })
    expect(host.snapshot().spawns.crawl.on).toBe(false)
    expect(button().textContent).toBe("Dungeon Crawl")
  })
})
