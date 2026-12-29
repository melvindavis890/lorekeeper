// @vitest-environment jsdom
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { Host } from "../src/main/host"
import type { Command, Snapshot } from "../src/shared/view"

const ROOT = path.join(__dirname, "..")
const dir = mkdtempSync(path.join(os.tmpdir(), "chron-cmd-redraw-"))
let host: Host
let snapshot: Snapshot
let publish: (next: Snapshot) => void

beforeAll(async () => {
  const log = path.join(dir, "eqlog_Rahh_freeport.txt")
  const userData = path.join(dir, "user")
  mkdirSync(userData)
  writeFileSync(log, "[Wed Dec 16 18:00:00 2026] You have entered East Commonlands.\n[Wed Dec 16 18:00:01 2026] You slash a rat for 4 points of damage.\n")
  host = new Host({ userData, dataDir: path.join(ROOT, "data"), logPath: log, network: false })
  await host.start()
  await host.whenIdle()
  snapshot = host.snapshot()
  HTMLCanvasElement.prototype.getContext = () => null
  window.lorekeeper = {
    command: async (cmd) => {
      snapshot = await host.command(cmd as Command)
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

async function run(cmd: Command) {
  snapshot = await host.command(cmd)
  publish(snapshot)
  return snapshot
}

describe("command redraws", () => {
  it("paints a full snapshot after each command so the main window matches a full redraw", async () => {
    window.__showTab?.("settings")
    await run({ type: "follow-newest", on: false })
    expect(document.getElementById("main")?.textContent).toContain("Follow the newest log")
    const afterFollow = document.getElementById("main")?.innerHTML
    publish(host.snapshot())
    expect(document.getElementById("main")?.innerHTML).toBe(afterFollow)

    await run({ type: "set-minimize-to-tray", on: true })
    expect((document.querySelector("#main input[type=checkbox]") as HTMLInputElement | null)?.checked ?? document.getElementById("main")?.textContent).toBeTruthy()
    expect(document.getElementById("main")?.textContent).toMatch(/tray/i)

    await run({ type: "set-update-check", on: false })
    await run({ type: "set-warn", seconds: 45 })
    expect(document.getElementById("main")?.textContent).toContain("45")

    window.__showTab?.("alerts")
    const rule = snapshot.alertRules[0]
    await run({ type: "toggle-alert", id: rule.id, enabled: !rule.enabled })
    await run({ type: "stage-alert", rule: { ...rule, id: "draft-from-line", name: "Line draft" } })
    expect((document.getElementById("alert-name") as HTMLInputElement | null)?.value).toBe("Line draft")

    window.__showTab?.("spawns")
    await run({ type: "spawn-options", warnSec: 90, hereOnly: true })
    expect(host.snapshot().spawns.warnSec).toBe(90)
    expect(host.snapshot().spawns.hereOnly).toBe(true)

    window.__showTab?.("raids")
    await run({ type: "set-raid-reset", day: 3, hour: 19, minute: 0 })
    expect(host.snapshot().raidWeek.day).toBe(3)

    window.__showTab?.("settings")
    await run({ type: "theme", theme: "light" })
    expect(document.documentElement.dataset.theme).toBe("light")
    const painted = document.getElementById("main")?.innerHTML
    publish(host.snapshot())
    expect(document.getElementById("main")?.innerHTML).toBe(painted)
  })
})
