// @vitest-environment jsdom
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { Host } from "../src/main/host"
import { resetTellUi } from "../src/renderer/tellsView"
import type { Snapshot } from "../src/shared/view"

const ROOT = path.join(__dirname, "..")
const dir = mkdtempSync(path.join(os.tmpdir(), "chron-tells-"))
let host: Host
let snapshot: Snapshot
let publish: (next: Snapshot) => void

const byId = (id: string) => document.getElementById(id) as HTMLElement
const live = (change: Partial<Snapshot> = {}) => publish({ ...snapshot, ...change })

beforeAll(async () => {
  const log = path.join(dir, "eqlog_Rahh_freeport.txt")
  const userData = path.join(dir, "user")
  mkdirSync(userData)
  writeFileSync(log, readFileSync(path.join(ROOT, "fixtures", "tells.log")))
  host = new Host({ userData, dataDir: path.join(ROOT, "data"), logPath: log, network: false })
  await host.start()
  await host.whenIdle()
  snapshot = host.snapshot()

  HTMLCanvasElement.prototype.getContext = () => null
  window.lorekeeper = {
    command: async () => snapshot,
    onSnapshot: (cb) => {
      publish = cb
    }
  }
  document.body.innerHTML = '<div id="app"></div>'
  await import("../src/renderer/app")
})

afterAll(() => {
  host?.close()
  rmSync(dir, { recursive: true, force: true })
})

beforeEach(() => {
  ;(document.activeElement as HTMLElement | null)?.blur()
  resetTellUi()
  live()
  window.__showTab?.("meter")
})

describe("tells tab", () => {
  it("loads incoming and outgoing tells from the log", () => {
    expect(snapshot.tells.messages.length).toBeGreaterThan(4)
    expect(snapshot.tells.threads.map((row) => row.name)).toEqual(["Mira", "Guard", "Soandso"])
  })

  it("opens from the sidebar and lists conversations plus the chronological log", () => {
    byId("nav-tells").click()
    expect(byId("nav-tells").getAttribute("aria-current")).toBe("page")
    expect(document.querySelector("#main .tabs")).toBeNull()
    expect(byId("main").textContent).toContain("Incoming and outgoing tells")
    expect(byId("tell-thread-all").textContent).toContain("All tells")
    expect(byId("tell-log").textContent).toContain("omw")
    expect(byId("tell-log").textContent).toContain("meet at the bank")
    expect(byId("tell-log").querySelector(".tell-in")).not.toBeNull()
    expect(byId("tell-log").querySelector(".tell-out")).not.toBeNull()
  })

  it("opens one conversation and filters by text and direction", () => {
    window.__showTab?.("tells")
    const mira = [...document.querySelectorAll<HTMLButtonElement>(".tell-thread")].find((node) => node.textContent?.includes("Mira"))
    mira?.click()
    expect(byId("tell-log").textContent).toContain("here: north bank")
    expect(byId("tell-log").textContent).not.toContain("Away From Keyboard")

    const field = byId("tell-filter") as HTMLInputElement
    field.value = "bank"
    field.dispatchEvent(new Event("input", { bubbles: true }))
    expect(byId("tell-log").textContent).toContain("meet at the bank")
    expect(byId("tell-log").textContent).not.toContain("omw")

    byId("tell-thread-all").click()
    byId("tell-dir-out").click()
    expect(byId("tell-log").textContent).toContain("You →")
    expect(byId("tell-log").querySelector(".tell-in")).toBeNull()
  })

  it("keeps the tell log scrolled across a live redraw", () => {
    window.__showTab?.("tells")
    const log = byId("tell-log")
    log.scrollTop = 80
    live({ zone: "East Commonlands" })
    expect(byId("tell-log").scrollTop).toBe(80)
  })

  it("opens Tells with __showTab and leaves Ctrl+9 on Patch Notes", () => {
    window.__showTab?.("tells")
    expect(byId("nav-tells").getAttribute("aria-current")).toBe("page")
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "9", ctrlKey: true, bubbles: true }))
    expect(byId("nav-patches").getAttribute("aria-current")).toBe("page")
  })
})
