// @vitest-environment jsdom
// @vitest-environment-options {"url": "http://localhost/overlay.html?panel=buffs"}
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { Host } from "../src/main/host"
import { spawnView } from "../src/renderer/spawnView"
import type { Command, Snapshot } from "../src/shared/view"

const DATA = path.join(__dirname, "..", "data")
const hosts: { host: Host; dir: string }[] = []

afterEach(() => {
  for (const { host, dir } of hosts.splice(0)) {
    host.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

function recent(ago: number) {
  const d = new Date(Date.now() - ago)
  const [day, month, date] = d.toString().split(" ")
  return `[${day} ${month} ${date} ${d.toTimeString().slice(0, 8)} ${d.getFullYear()}]`
}

async function raidHost() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "chron-raid-controls-"))
  const file = path.join(dir, "eqlog_Tessa_freeport.txt")
  writeFileSync(file, [
    `${recent(90_000)} Player Tessa creating instance Veeshan's Peak.`,
    `${recent(80_000)} You have entered Veeshan's Peak - Solo 2 (Adaptive).`,
    ""
  ].join("\n"))
  mkdirSync(path.join(dir, "data"), { recursive: true })
  const host = new Host({ userData: path.join(dir, "data"), dataDir: DATA, logPath: file, network: false })
  hosts.push({ host, dir })
  await host.start()
  await host.whenIdle()
  await host.whenHistoryIdle()
  expect(host.snapshot().spawns.crawl.raidMuted).toBe(true)
  return host
}

describe("raid mute controls", () => {
  it("sends off from the overlay button, the hotkey, the Spawns checkbox, and Resume", async () => {
    const host = await raidHost()
    const commands: Command[] = []
    let snapshot = host.snapshot()
    let publish: (next: Snapshot) => void = () => {}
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
    const overlay = document.getElementById("overlay-crawl") as HTMLButtonElement
    expect(overlay.textContent).toBe("Resume respawn timers")
    overlay.click()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(commands.at(-1)).toEqual({ type: "spawn-crawl", on: false })
    expect(host.snapshot().spawns.crawl.raidMuted).toBe(false)

    const again = await raidHost()
    snapshot = again.snapshot()
    const sent: Command[] = []
    const root = spawnView(snapshot, (cmd) => sent.push(cmd), () => {})
    document.body.append(root)
    const box = document.getElementById("spawn-crawl") as HTMLInputElement
    expect(box.checked).toBe(true)
    box.checked = false
    box.dispatchEvent(new Event("change"))
    expect(sent.at(-1)).toEqual({ type: "spawn-crawl", on: false })
    const resume = document.getElementById("spawn-raid-off") as HTMLButtonElement
    resume.click()
    expect(sent.at(-1)).toEqual({ type: "spawn-crawl", on: false })

    HTMLCanvasElement.prototype.getContext = () => null
    document.body.innerHTML = '<div id="app"></div>'
    const hotkeyCommands: Command[] = []
    window.lorekeeper = {
      command: async (cmd) => {
        hotkeyCommands.push(cmd)
        snapshot = await again.command(cmd)
        publish(snapshot)
        return { ok: true }
      },
      onSnapshot: (cb) => {
        publish = cb
      }
    }
    await import("../src/renderer/app")
    publish(again.snapshot())
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "d", ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(hotkeyCommands.at(-1)).toEqual({ type: "spawn-crawl", on: false })
  })
})
