// @vitest-environment jsdom
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { Host } from "../src/main/host"
import { captureOpenedTellUnread, markTellsRead, openedTellUnreadCount, resetTellUi, tellUnreadCount, tellVisibleRange } from "../src/renderer/tellsView"
import type { TellMessage, TellView } from "../src/shared/tells"
import type { Command, Snapshot } from "../src/shared/view"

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
    command: async (cmd) => {
      snapshot = await host.command(cmd as Command)
      publish(snapshot)
      return snapshot
    },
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

  it("marks the selected direction filter with aria-pressed", () => {
    window.__showTab?.("tells")
    expect(byId("tell-dir-all").getAttribute("aria-pressed")).toBe("true")
    expect(byId("tell-dir-in").getAttribute("aria-pressed")).toBe("false")
    expect(byId("tell-dir-out").getAttribute("aria-pressed")).toBe("false")

    byId("tell-dir-in").click()
    expect(byId("tell-dir-all").getAttribute("aria-pressed")).toBe("false")
    expect(byId("tell-dir-in").getAttribute("aria-pressed")).toBe("true")
    expect(byId("tell-dir-out").getAttribute("aria-pressed")).toBe("false")
    expect(byId("tell-log").querySelector(".tell-out")).toBeNull()

    byId("tell-dir-out").click()
    expect(byId("tell-dir-all").getAttribute("aria-pressed")).toBe("false")
    expect(byId("tell-dir-in").getAttribute("aria-pressed")).toBe("false")
    expect(byId("tell-dir-out").getAttribute("aria-pressed")).toBe("true")
    expect(byId("tell-log").querySelector(".tell-in")).toBeNull()

    byId("tell-dir-all").click()
    expect(byId("tell-dir-all").getAttribute("aria-pressed")).toBe("true")
    expect(byId("tell-dir-in").getAttribute("aria-pressed")).toBe("false")
    expect(byId("tell-dir-out").getAttribute("aria-pressed")).toBe("false")
  })

  it("windows a long chronological list instead of painting every tell", () => {
    expect(tellVisibleRange([0, 84, 168, 252, 336], 0, 160, 1)).toEqual({ start: 0, end: 3 })
    expect(tellVisibleRange([0, 84, 168, 252, 336], 170, 80, 1)).toEqual({ start: 1, end: 4 })
  })

  it("keeps the tell log scrolled across a live redraw", () => {
    window.__showTab?.("tells")
    const log = byId("tell-log")
    log.scrollTop = 80
    live({ zone: "East Commonlands" })
    expect(byId("tell-log").scrollTop).toBe(80)
  })

  it("keeps All tells, grouping, search, and direction after a live redraw", () => {
    window.__showTab?.("tells")
    expect(byId("tell-thread-all").getAttribute("aria-pressed")).toBe("true")
    expect(byId("tell-log").textContent).toContain("omw")
    const field = byId("tell-filter") as HTMLInputElement
    field.value = "Mira"
    field.dispatchEvent(new Event("input", { bubbles: true }))
    byId("tell-dir-in").click()
    ;(document.activeElement as HTMLElement | null)?.blur()
    live({ zone: "West Commonlands" })
    expect((byId("tell-filter") as HTMLInputElement).value).toBe("Mira")
    expect(byId("tell-dir-in").getAttribute("aria-pressed")).toBe("true")
    expect(byId("tell-log").textContent).toContain("omw")
    expect(byId("tell-log").textContent).not.toContain("meet at the bank")
    expect([...document.querySelectorAll(".tell-thread")].some((node) => node.textContent?.includes("Mira"))).toBe(true)
    expect([...document.querySelectorAll(".tell-thread")].some((node) => node.textContent?.includes("Soandso"))).toBe(false)
  })

  it("keeps unread tracking stable across launch, history prepend, shrink, and truncation", () => {
    const tell = (id: number, partner: string, t = id, message = `tell ${partner} ${t}`, liveTell = false): TellMessage => ({
      id,
      t,
      stamp: `t${t}`,
      direction: "in",
      from: partner,
      to: "You",
      partner,
      message,
      ...(liveTell ? { live: true } : {})
    })
    const launch: TellView = { messages: [tell(1, "Mira"), tell(2, "Mira")], threads: [] }
    resetTellUi()
    expect(tellUnreadCount(launch, false, "eqlog_Rahh_freeport.txt")).toBe(0)

    const liveView: TellView = { messages: [...launch.messages, tell(3, "Soandso", 3, "tell Soandso 3", true)], threads: [] }
    expect(tellUnreadCount(liveView, false, "eqlog_Rahh_freeport.txt")).toBe(1)
    markTellsRead(liveView, "eqlog_Rahh_freeport.txt")

    const prepended: TellView = {
      messages: [tell(1, "Guard", 0), tell(2, "Mira", 1), tell(3, "Mira", 2), tell(4, "Soandso", 3, "tell Soandso 3", true)],
      threads: []
    }
    expect(tellUnreadCount(prepended, false, "eqlog_Rahh_freeport.txt")).toBe(0)

    const shrunk: TellView = { messages: [tell(1, "Mira", 2), tell(2, "Soandso", 3, "tell Soandso 3", true)], threads: [] }
    expect(tellUnreadCount(shrunk, false, "eqlog_Rahh_freeport.txt")).toBe(0)
    const afterShrink: TellView = { messages: [...shrunk.messages, tell(3, "Joan", 4, "tell Joan 4", true)], threads: [] }
    expect(tellUnreadCount(afterShrink, false, "eqlog_Rahh_freeport.txt")).toBe(1)

    const truncated: TellView = { messages: [], threads: [] }
    expect(tellUnreadCount(truncated, false, "eqlog_Rahh_freeport.txt")).toBe(0)
    const afterTruncate: TellView = { messages: [tell(1, "Joan", 10, "tell Joan 10", true)], threads: [] }
    expect(tellUnreadCount(afterTruncate, false, "eqlog_Rahh_freeport.txt")).toBe(1)

    const switched: TellView = { messages: [tell(1, "Mira", 1)], threads: [] }
    expect(tellUnreadCount(switched, false, "eqlog_Other_freeport.txt")).toBe(0)
  })

  it("does not treat tells that arrive while the log is still loading as unread", () => {
    const tell = (id: number, partner: string, t = id): TellMessage => ({
      id,
      t,
      stamp: `t${t}`,
      direction: "in",
      from: partner,
      to: "You",
      partner,
      message: `tell ${partner} ${t}`
    })
    const path = "eqlog_Rahh_freeport.txt"
    resetTellUi()
    expect(tellUnreadCount({ messages: [], threads: [] }, false, path, true)).toBe(0)
    const partial: TellView = { messages: [tell(1, "Mira"), tell(2, "Mira")], threads: [] }
    expect(tellUnreadCount(partial, false, path, true)).toBe(0)
    const rest: TellView = { messages: [...partial.messages, tell(3, "Soandso"), tell(4, "Guard")], threads: [] }
    expect(tellUnreadCount(rest, false, path, true)).toBe(0)
    expect(tellUnreadCount(rest, false, path, false)).toBe(0)
    const liveTell: TellView = { messages: [...rest.messages, { ...tell(5, "Joan"), live: true }], threads: [] }
    expect(tellUnreadCount(liveTell, false, path, false)).toBe(1)

    resetTellUi()
    expect(tellUnreadCount({ messages: [], threads: [] }, false, path, false)).toBe(0)
    const history: TellView = { messages: [tell(1, "Mira", 1), tell(2, "Guard", 2)], threads: [] }
    expect(tellUnreadCount({ messages: [], threads: [] }, false, path, false, true)).toBe(0)
    expect(tellUnreadCount(history, false, path, false, false)).toBe(0)
    expect(tellUnreadCount(history, false, path, false, false)).toBe(0)

    resetTellUi()
    const other = "eqlog_Other_freeport.txt"
    expect(tellUnreadCount({ messages: [tell(1, "Mira")], threads: [] }, false, other, true)).toBe(0)
    expect(tellUnreadCount({ messages: [tell(1, "Mira"), tell(2, "Joan")], threads: [] }, false, other, true)).toBe(0)
    expect(tellUnreadCount({ messages: [tell(1, "Mira"), tell(2, "Joan")], threads: [] }, false, other, false)).toBe(0)

    resetTellUi()
    const firstSeen: TellView = { messages: [tell(1, "Mira"), { ...tell(2, "Joan"), live: true }], threads: [] }
    expect(tellUnreadCount(firstSeen, false, path, false, true)).toBe(1)
  })

  it("counts a live tell that arrives while older history is still loading", () => {
    const tell = (id: number, partner: string, t = id): TellMessage => ({
      id,
      t,
      stamp: `t${t}`,
      direction: "in",
      from: partner,
      to: "You",
      partner,
      message: `tell ${partner} ${t}`
    })
    const path = "eqlog_Rahh_freeport.txt"
    resetTellUi()
    const tail: TellView = { messages: [tell(1, "Mira", 10), tell(2, "Mira", 11)], threads: [] }
    expect(tellUnreadCount(tail, false, path, true)).toBe(0)
    expect(tellUnreadCount(tail, false, path, false)).toBe(0)
    const backfill: TellView = {
      messages: [tell(1, "Guard", 1), tell(2, "Mira", 10), tell(3, "Mira", 11), { ...tell(4, "Joan", 12), live: true }],
      threads: []
    }
    expect(tellUnreadCount(backfill, false, path, false, true)).toBe(1)
    expect(tellUnreadCount(backfill, false, path, false, false)).toBe(1)
  })

  it("keeps live tells unread when older history finishes after an empty recent tail", () => {
    const tell = (id: number, partner: string, t = id): TellMessage => ({
      id,
      t,
      stamp: `t${t}`,
      direction: "in",
      from: partner,
      to: "You",
      partner,
      message: `tell ${partner} ${t}`
    })
    const path = "eqlog_Rahh_freeport.txt"
    resetTellUi()
    expect(tellUnreadCount({ messages: [], threads: [] }, false, path, true)).toBe(0)
    expect(tellUnreadCount({ messages: [], threads: [] }, false, path, false, true)).toBe(0)
    const liveTell: TellView = { messages: [{ ...tell(1, "Joan", 20), live: true }], threads: [] }
    expect(tellUnreadCount(liveTell, false, path, false, true)).toBe(1)
    const finished: TellView = {
      messages: [tell(1, "Mira", 1), tell(2, "Guard", 2), { ...tell(3, "Joan", 20), live: true }],
      threads: []
    }
    expect(tellUnreadCount(finished, false, path, false, false)).toBe(1)
    expect(tellUnreadCount(finished, false, path, false, false)).toBe(1)
    expect(tellUnreadCount(finished, true, path, false, false)).toBe(0)

    resetTellUi()
    expect(tellUnreadCount({ messages: [], threads: [] }, false, path, false, true)).toBe(0)
    const twoLive: TellView = { messages: [{ ...tell(1, "Joan", 20), live: true }, { ...tell(2, "Soandso", 21), live: true }], threads: [] }
    expect(tellUnreadCount(twoLive, false, path, false, true)).toBe(2)
    const twoFinished: TellView = {
      messages: [tell(1, "Mira", 1), tell(2, "Guard", 2), { ...tell(3, "Joan", 20), live: true }, { ...tell(4, "Soandso", 21), live: true }],
      threads: []
    }
    expect(tellUnreadCount(twoFinished, false, path, false, false)).toBe(2)
    expect(tellUnreadCount(twoFinished, false, path, false, false)).toBe(2)
  })

  it("keeps the first tell in an empty log unread across a later repaint", () => {
    const tell = (id: number, partner: string, t = id): TellMessage => ({
      id,
      t,
      stamp: `t${t}`,
      direction: "in",
      from: partner,
      to: "You",
      partner,
      message: `tell ${partner} ${t}`
    })
    const path = "eqlog_Rahh_freeport.txt"
    resetTellUi()
    expect(tellUnreadCount({ messages: [], threads: [] }, false, path, false)).toBe(0)
    const first: TellView = { messages: [{ ...tell(1, "Joan"), live: true }], threads: [] }
    expect(tellUnreadCount(first, false, path, false)).toBe(1)
    expect(tellUnreadCount(first, false, path, false)).toBe(1)
  })

  it("counts a live tell that is already present in the first renderer snapshot", () => {
    const tell = (id: number, partner: string, t = id, liveTell = false): TellMessage => ({
      id,
      t,
      stamp: `t${t}`,
      direction: "in",
      from: partner,
      to: "You",
      partner,
      message: `tell ${partner} ${t}`,
      ...(liveTell ? { live: true } : {})
    })
    const path = "eqlog_Rahh_freeport.txt"
    resetTellUi()
    const first: TellView = { messages: [tell(1, "Mira", 10), tell(2, "Joan", 20, true)], threads: [] }
    expect(tellUnreadCount(first, false, path, false, true)).toBe(1)
    const finished: TellView = {
      messages: [tell(1, "Guard", 1), tell(2, "Mira", 10), tell(3, "Joan", 20, true)],
      threads: []
    }
    expect(tellUnreadCount(finished, false, path, false, false)).toBe(1)
  })

  it("clears a conversation unread badge when the open Tells tab switches logs", () => {
    const tell = (id: number, partner: string, t = id): TellMessage => ({
      id,
      t,
      stamp: `t${t}`,
      direction: "in",
      from: partner,
      to: "You",
      partner,
      message: `tell ${partner} ${t}`
    })
    resetTellUi()
    const first: TellView = { messages: [tell(1, "Mira")], threads: [] }
    expect(tellUnreadCount(first, false, "eqlog_Rahh_freeport.txt")).toBe(0)
    const unread: TellView = { messages: [...first.messages, { ...tell(2, "Joan"), live: true }], threads: [] }
    expect(tellUnreadCount(unread, false, "eqlog_Rahh_freeport.txt")).toBe(1)
    captureOpenedTellUnread(unread, "eqlog_Rahh_freeport.txt")
    expect(openedTellUnreadCount("Joan")).toBe(1)
    const nextLog: TellView = { messages: [tell(1, "Joan", 20)], threads: [] }
    tellUnreadCount(nextLog, true, "eqlog_Other_freeport.txt")
    expect(openedTellUnreadCount("Joan")).toBe(0)
  })

  it("shows unread incoming tells on the sidebar until Tells is opened", () => {
    window.__showTab?.("meter")
    resetTellUi()
    live({ zone: "Unread Plains" })
    expect(document.getElementById("nav-tells-unread")).toBeNull()
    const next: TellMessage = {
      id: (snapshot.tells.messages.at(-1)?.id ?? 0) + 1,
      t: (snapshot.tells.messages.at(-1)?.t ?? 0) + 1000,
      stamp: "Wed Dec 16 18:00:20 2026",
      direction: "in",
      from: "Joan",
      to: "You",
      partner: "Joan",
      message: "rez please?",
      live: true
    }
    live({
      tells: {
        messages: [...snapshot.tells.messages, next],
        threads: snapshot.tells.threads
      }
    })
    expect(byId("nav-tells-unread").textContent).toBe("1")
    window.__showTab?.("tells")
    expect(document.getElementById("nav-tells-unread")).toBeNull()
    const joan = [...document.querySelectorAll<HTMLElement>(".tell-thread")].find((node) => node.textContent?.includes("Joan"))
    expect(joan?.querySelector(".tell-unread")?.textContent).toBe("1")
    window.__showTab?.("meter")
    expect(document.getElementById("nav-tells-unread")).toBeNull()
  })

  it("hides pet tells by default and can show them again", async () => {
    window.__showTab?.("tells")
    expect((byId("tell-hide-pets") as HTMLInputElement).checked).toBe(true)
    await host.command({ type: "set-hide-pet-tells", on: false })
    snapshot = host.snapshot()
    live()
    expect((byId("tell-hide-pets") as HTMLInputElement).checked).toBe(false)
    await host.command({ type: "set-hide-pet-tells", on: true })
    snapshot = host.snapshot()
    live()
    expect((byId("tell-hide-pets") as HTMLInputElement).checked).toBe(true)
  })

  it("hides and unhides a conversation from the Tells window", async () => {
    window.__showTab?.("tells")
    expect(byId("tell-hidden").textContent).toContain("Hide a conversation")
    const hide = [...document.querySelectorAll<HTMLButtonElement>(".tell-hide")].find((node) => node.getAttribute("aria-label") === "Hide tells from Mira")
    hide?.click()
    await Promise.resolve()
    snapshot = host.snapshot()
    live()
    expect(byId("tell-log").textContent).not.toContain("omw")
    expect(byId("tell-hidden-list").textContent).toContain("Mira")
    byId("tell-unhide-0").click()
    await Promise.resolve()
    snapshot = host.snapshot()
    live()
    expect(byId("tell-log").textContent).toContain("omw")
    expect(byId("tell-hidden").textContent).toContain("Hide a conversation")
  })

  it("opens Tells with __showTab and leaves Ctrl+9 on Patch Notes", () => {
    window.__showTab?.("tells")
    expect(byId("nav-tells").getAttribute("aria-current")).toBe("page")
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "9", ctrlKey: true, bubbles: true }))
    expect(byId("nav-patches").getAttribute("aria-current")).toBe("page")
  })
})
