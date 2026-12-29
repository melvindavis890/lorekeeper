// @vitest-environment jsdom
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { Host } from "../src/main/host"
import { resetTellUi } from "../src/renderer/tellsView"
import type { Command, Snapshot } from "../src/shared/view"
import type { TellMessage } from "../src/shared/tells"

const ROOT = path.join(__dirname, "..")
const TELL_COUNT = 8000
const dir = mkdtempSync(path.join(os.tmpdir(), "chron-tells-perf-"))
let host: Host
let snapshot: Snapshot
let publish: (next: Snapshot) => void

const byId = (id: string) => document.getElementById(id) as HTMLElement
const live = (change: Partial<Snapshot> = {}) => publish({ ...snapshot, ...change })

function stamp(i: number): string {
  const sec = String(i % 60).padStart(2, "0")
  const min = String(Math.floor(i / 60) % 60).padStart(2, "0")
  const hour = String(10 + Math.floor(i / 3600)).padStart(2, "0")
  return `[Wed Dec 16 ${hour}:${min}:${sec} 2026]`
}

function longLog(count: number): string {
  const lines = ["[Wed Dec 16 09:00:00 2026] You have entered East Commonlands."]
  for (let i = 0; i < count; i++) {
    const who = `Player${i % 40}`
    if (i % 2 === 0) lines.push(`${stamp(i)} ${who} tells you, 'hello ${i}'`)
    else lines.push(`${stamp(i)} You told ${who}, 'reply ${i}'`)
  }
  return `${lines.join("\n")}\n`
}

function paintedRows(): number {
  return byId("tell-log")?.querySelectorAll(".tell-line").length ?? 0
}

function redrawMs(change: Partial<Snapshot> = {}): number {
  const t0 = performance.now()
  live(change)
  return performance.now() - t0
}

beforeAll(async () => {
  const log = path.join(dir, "eqlog_Rahh_freeport.txt")
  const userData = path.join(dir, "user")
  mkdirSync(userData)
  writeFileSync(log, longLog(TELL_COUNT))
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
  await Promise.resolve()
})

afterAll(() => {
  host?.close()
  rmSync(dir, { recursive: true, force: true })
})

beforeEach(() => {
  ;(document.activeElement as HTMLElement | null)?.blur()
  resetTellUi()
  live()
  window.__showTab?.("tells")
})

describe("tells tab with a long history", () => {
  it("loads 8,000 tells and paints only a window of rows", () => {
    expect(snapshot.tells.messages).toHaveLength(TELL_COUNT)
    expect(snapshot.tells.threads).toHaveLength(40)
    expect(byId("tell-log").textContent).toContain("hello 0")
    expect(paintedRows()).toBeGreaterThan(0)
    expect(paintedRows()).toBeLessThan(80)
    expect(byId("main").textContent).toContain("8000 tells with 40 players")
  })

  it("keeps grouping, All tells, search, and direction filters on a long history", () => {
    expect(byId("tell-thread-all").textContent).toContain("All tells")
    const player = [...document.querySelectorAll<HTMLButtonElement>(".tell-thread")].find((node) => node.textContent?.includes("Player0"))
    player?.click()
    expect(byId("tell-log").textContent).toContain("hello 0")
    expect(byId("tell-log").textContent).not.toContain("Player2")

    byId("tell-thread-all").click()
    const field = byId("tell-filter") as HTMLInputElement
    field.value = "hello 7998"
    field.dispatchEvent(new Event("input", { bubbles: true }))
    expect(byId("tell-log").textContent).toContain("hello 7998")
    expect(byId("tell-log").textContent).not.toContain("hello 0")

    field.value = ""
    field.dispatchEvent(new Event("input", { bubbles: true }))
    byId("tell-dir-out").click()
    expect(byId("tell-dir-out").getAttribute("aria-pressed")).toBe("true")
    expect(byId("tell-log").querySelector(".tell-in")).toBeNull()
    expect(byId("tell-log").textContent).toContain("You →")
  })

  it("keeps the tell log scrolled across a live redraw", () => {
    const log = byId("tell-log")
    log.scrollTop = 120
    live({ zone: "East Commonlands" })
    expect(byId("tell-log").scrollTop).toBe(120)
  })

  it("paints the visible tell window after a deep scroll and after returning to the tab", async () => {
    const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    await frame()
    const log = byId("tell-log")
    log.scrollTop = 1600
    log.dispatchEvent(new Event("scroll"))
    expect(paintedRows()).toBeGreaterThan(0)
    expect(log.textContent).not.toContain("hello 0")
    expect(log.textContent).toMatch(/hello \d+|reply \d+/)
    const deepIds = [...log.querySelectorAll<HTMLElement>(".tell-line")].map((node) => node.dataset.tellId)
    expect(deepIds[0]).not.toBe("1")

    window.__showTab?.("alerts")
    expect(document.getElementById("tell-log")).toBeNull()
    window.__showTab?.("tells")
    const again = byId("tell-log")
    // Browsers reset a reattached scroller to the top without firing scroll.
    again.scrollTop = 0
    await frame()
    expect(again.querySelectorAll(".tell-line").length).toBeGreaterThan(0)
    expect(again.textContent).toContain("hello 0")
    expect(again.querySelector(".tell-line")?.getAttribute("data-tell-id")).toBe("1")
  })

  it("redraws a live update in well under 200 ms", () => {
    const before = byId("tell-log")
    const idle = redrawMs({ zone: "West Commonlands" })
    expect(byId("tell-log")).toBe(before)
    expect(paintedRows()).toBeLessThan(80)

    const next: TellMessage = {
      id: TELL_COUNT + 1,
      t: snapshot.tells.messages[TELL_COUNT - 1].t + 1000,
      stamp: "Wed Dec 16 12:13:20 2026",
      direction: "in",
      from: "Player0",
      to: "You",
      partner: "Player0",
      message: "live ping"
    }
    const grown: Snapshot = {
      ...snapshot,
      tells: {
        messages: [...snapshot.tells.messages, next],
        threads: snapshot.tells.threads
      }
    }
    const t0 = performance.now()
    publish(grown)
    const appended = performance.now() - t0

    const times = [idle, appended]
    for (let i = 0; i < 6; i++) times.push(redrawMs({ zone: i % 2 ? "East Commonlands" : "Nektulos Forest" }))
    const avg = times.reduce((sum, n) => sum + n, 0) / times.length
    const max = Math.max(...times)
    console.log(JSON.stringify({
      messages: TELL_COUNT,
      paintedRows: paintedRows(),
      idleMs: Math.round(idle * 10) / 10,
      appendedMs: Math.round(appended * 10) / 10,
      times: times.map((n) => Math.round(n * 10) / 10),
      avgMs: Math.round(avg * 10) / 10,
      maxMs: Math.round(max * 10) / 10
    }))
    expect(max).toBeLessThan(200)
    expect(avg).toBeLessThan(50)
  })

  it("keeps cached host.snapshot calls fast with 8,000 tells and 20 hidden names", async () => {
    for (let i = 0; i < 20; i++) await host.command({ type: "hide-tell-sender", name: `Player${i}` })
    host.snapshot()
    const times: number[] = []
    for (let i = 0; i < 21; i++) {
      const t0 = performance.now()
      host.snapshot()
      times.push(performance.now() - t0)
    }
    const ranked = [...times].sort((a, b) => a - b)
    const median = ranked[Math.floor(ranked.length / 2)]
    console.log(JSON.stringify({
      messages: TELL_COUNT,
      hidden: 20,
      snapshotMs: times.map((n) => Math.round(n * 1000) / 1000),
      medianMs: Math.round(median * 1000) / 1000
    }))
    expect(median).toBeLessThan(1)
  })
})
