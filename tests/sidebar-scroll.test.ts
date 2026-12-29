// @vitest-environment jsdom
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { Host } from "../src/main/host"
import type { Snapshot } from "../src/shared/view"

/**
 * Runs the real app.ts and its render(). jsdom has no layout, so the part of
 * Chromium that caused the snap-back is played here: a plain focus() scrolls
 * the boxes around the element back to it.
 */
const ROOT = path.join(__dirname, "..")
const dir = mkdtempSync(path.join(os.tmpdir(), "chron-scroll-"))
let host: Host
let snapshot: Snapshot
let publish: (next: Snapshot) => void
let plainFocus: string[] = []

const byId = (id: string) => document.getElementById(id) as HTMLElement
const nav = () => document.querySelector(".side-nav") as HTMLElement
const live = (change: Partial<Snapshot> = {}) => publish({ ...snapshot, ...change })
const press = (key: string, init: KeyboardEventInit = {}) =>
  (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }))
const current = () => [...document.querySelectorAll(".nav-btn[aria-current]")].map((node) => node.id)

beforeAll(async () => {
  const log = path.join(dir, "eqlog_Rahh_freeport.txt")
  const userData = path.join(dir, "user")
  mkdirSync(userData)
  writeFileSync(log, readFileSync(path.join(ROOT, "fixtures", "death-recap.log")))
  host = new Host({ userData, dataDir: path.join(ROOT, "data"), logPath: log, network: false })
  await host.start()
  await host.whenIdle()
  snapshot = host.snapshot()

  const focus = HTMLElement.prototype.focus
  HTMLElement.prototype.focus = function (this: HTMLElement, options?: FocusOptions) {
    focus.call(this, options)
    if (options?.preventScroll) return
    plainFocus.push(this.id)
    for (let box = this.parentElement; box; box = box.parentElement) box.scrollTop = 0
  }
  HTMLCanvasElement.prototype.getContext = () => null
  window.lorekeeper = {
    command: async () => ({ ok: true }),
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
  live()
  window.__showTab?.("meter")
  nav().scrollTop = 0
  plainFocus = []
})

describe("sidebar across redraws", () => {
  it("stays scrolled down while the top section button holds focus", () => {
    byId("nav-combat").focus({ preventScroll: true })
    nav().scrollTop = 672
    for (let i = 0; i < 5; i++) live()
    expect(nav().scrollTop).toBe(672)
    expect(document.activeElement?.id).toBe("nav-combat")
    expect(plainFocus).toEqual([])
  })

  it("is never rebuilt, so a wheel or scrollbar scroll is not cut short", () => {
    const list = nav()
    const buttons = [...list.children]
    live()
    window.__showTab?.("raids")
    window.__sidebar?.("collapsed")
    window.__sidebar?.("expanded")
    live({ theme: "light", zone: "Somewhere else" })
    expect(nav()).toBe(list)
    expect([...nav().children]).toEqual(buttons)
    expect(buttons).toHaveLength(10)
  })

  it("keeps its place when a lower section is clicked, and moves the highlight", () => {
    nav().scrollTop = 600
    byId("nav-patches").focus({ preventScroll: true })
    byId("nav-patches").click()
    live()
    expect(nav().scrollTop).toBe(600)
    expect(current()).toEqual(["nav-patches"])
    byId("nav-settings").click()
    expect(current()).toEqual(["nav-settings"])
  })

  it("keeps focus on a rebuilt control under the list without scrolling", () => {
    nav().scrollTop = 500
    byId("side-theme").focus({ preventScroll: true })
    live({ theme: "light" })
    expect(document.activeElement?.id).toBe("side-theme")
    expect(byId("side-theme").dataset.label).toBe("Dark theme")
    expect(nav().scrollTop).toBe(500)
    expect(plainFocus).toEqual([])
  })

  it("still refreshes the character block and the collapsed state", () => {
    live({ character: "Zzyzx", zone: "Plane of Tests" })
    expect(document.querySelector(".side-who")?.textContent).toContain("Zzyzx")
    expect(document.querySelectorAll(".side-who, .side-pin, .stage, .side-nav")).toHaveLength(4)
    window.__sidebar?.("collapsed")
    expect(document.querySelector(".sidebar")?.className).toBe("sidebar collapsed")
    expect(byId("side-collapse").dataset.label).toBe("Expand sidebar")
    window.__sidebar?.("expanded")
    expect(document.querySelector(".sidebar")?.className).toBe("sidebar")
  })
})

describe("main pane across redraws", () => {
  it("keeps the same box, so a wheel scroll is not cut short, and refreshes what is in it", () => {
    const main = byId("main")
    const card = main.firstElementChild
    main.scrollTop = 250
    live({ alerts: ["Something to know"] })
    expect(byId("main")).toBe(main)
    expect(main.scrollTop).toBe(250)
    expect(main.contains(card)).toBe(false)
    expect(main.textContent).toContain("Something to know")
    window.__showTab?.("raids")
    expect(byId("main")).toBe(main)
    expect(main.scrollTop).toBe(0)
  })

  it("draws notices above it and progress below it, and takes them away again", () => {
    const order = () => [...(byId("main").parentElement?.children ?? [])].map((node) => node.id || node.className)
    live({ settingsNotice: "Settings were reset.", reincarnationNotice: true, reading: true, progress: 40 })
    live({ settingsNotice: "Settings were reset.", reincarnationNotice: true, reading: true, progress: 60 })
    expect(order()).toEqual(["settings-notice", "reincarnation-notice", "main", "foot", "read-progress"])
    expect(byId("read-progress").textContent).toContain("60%")
    live()
    expect(order()).toEqual(["main", "foot"])
  })

  it("stays scrolled while an off-screen button holds focus", () => {
    window.__showTab?.("alerts")
    const button = [...document.querySelectorAll<HTMLButtonElement>("#main button[id]")].find((node) => !node.disabled)
    expect(button).toBeDefined()
    button?.focus({ preventScroll: true })
    byId("main").scrollTop = 700
    live()
    expect(byId("main").scrollTop).toBe(700)
    expect(document.activeElement?.id).toBe(button?.id)
    expect(plainFocus).toEqual([])
  })

  it("stays scrolled while an off-screen field holds focus and its caret", () => {
    window.__showTab?.("feedback")
    const field = byId("feedback-title") as HTMLInputElement
    field.value = "Sidebar"
    field.dispatchEvent(new Event("input", { bubbles: true }))
    field.focus({ preventScroll: true })
    field.setSelectionRange(3, 3)
    byId("main").scrollTop = 400
    // Typing holds live redraws, so this is a redraw the user asked for.
    window.__openSwitcher?.(false)
    const after = byId("feedback-title") as HTMLInputElement
    expect(after).not.toBe(field)
    expect(document.activeElement).toBe(after)
    expect(after.selectionStart).toBe(3)
    expect(byId("main").scrollTop).toBe(400)
    expect(plainFocus).toEqual([])
  })
})

describe("keyboard section changes", () => {
  /** jsdom reports no sizes: a 200px tall list of 40px buttons. */
  function layOut() {
    const list = nav()
    const box = (top: number, height: number) => () => ({ top, bottom: top + height, height, left: 0, right: 0, width: 0, x: 0, y: top, toJSON: () => null })
    list.getBoundingClientRect = box(0, 200)
    ;[...list.children].forEach((node, i) => {
      node.getBoundingClientRect = () => box(i * 40 - list.scrollTop, 40)()
    })
  }

  it("brings the chosen section into view, then leaves the list alone", () => {
    layOut()
    byId("nav-combat").focus({ preventScroll: true })
    for (let i = 0; i < 8; i++) press("ArrowDown")
    expect(current()).toEqual([nav().children[8].id])
    expect(nav().scrollTop).toBe(9 * 40 - 200)
    press("1", { ctrlKey: true })
    expect(current()).toEqual(["nav-combat"])
    expect(nav().scrollTop).toBe(0)
    nav().scrollTop = 300
    live()
    expect(nav().scrollTop).toBe(300)
  })
})
