// @vitest-environment jsdom
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { Host } from "../src/main/host"
import { SECTIONS } from "../src/renderer/sections"
import type { Command, Snapshot } from "../src/shared/view"

/** Runs the real app.ts, as sidebar-scroll.test.ts does, and plays Chromium's scroll on a plain focus(). */
const ROOT = path.join(__dirname, "..")
const dir = mkdtempSync(path.join(os.tmpdir(), "chron-subs-"))
let host: Host
let snapshot: Snapshot
let publish: (next: Snapshot) => void
let sent: Command[] = []
let plainFocus: string[] = []
let focused: string[] = []
const errors: string[] = []

const byId = (id: string) => document.getElementById(id) as HTMLElement
const nav = () => document.querySelector(".side-nav") as HTMLElement
const bar = () => document.querySelector("#main .tabs") as HTMLElement
const live = (change: Partial<Snapshot> = {}) => publish({ ...snapshot, ...change })
const section = () => [...document.querySelectorAll(".nav-btn[aria-current]")].map((node) => node.id).join()
const sub = () => [...document.querySelectorAll("#main .tabs [aria-selected='true']")].map((node) => node.id).join()
const at = () => [section(), sub()]
const text = () => byId("sub-panel")?.textContent ?? byId("main").textContent ?? ""
const press = (key: string, init: KeyboardEventInit = {}) =>
  (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }))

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
    focused.push(this.id)
    if (options?.preventScroll) return
    plainFocus.push(this.id)
    for (let box = this.parentElement; box; box = box.parentElement) box.scrollTop = 0
  }
  HTMLCanvasElement.prototype.getContext = () => null
  window.addEventListener("error", (event) => errors.push(event.message))
  window.lorekeeper = {
    command: async (cmd) => {
      sent.push(cmd)
      return { ok: true }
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
  live()
  for (const id of ["leveling", "farm", "inventory", "quests", "meter"]) window.__showTab?.(id)
  nav().scrollTop = 0
  sent = []
  plainFocus = []
  focused = []
  errors.length = 0
})

/** Text only that view draws, so a wrong route cannot pass. */
const VIEWS: [section: string, sub: string, marker: string][] = [
  ["combat", "meter", "damage per second"],
  ["combat", "breakdown", "Your abilities"],
  ["combat", "procs", "The whole log has"],
  ["combat", "compare", "Two parses side by side"],
  ["combat", "bows", "Two bows side by side"],
  ["combat", "deaths", "Death recap"],
  ["progress", "leveling", "Recommended loadout"],
  ["progress", "xp", "All loaded"],
  ["progress", "motes", "Motes owned"],
  ["progress", "tradeskills", "radeskill"],
  ["farm", "rates", "Farming rates"],
  ["farm", "drops", "Timeframe"],
  ["gear", "inventory", "Run /outputfile inventory in game to refresh."],
  ["gear", "worn", "Worn slots"],
  ["gear", "upgrades", "Mote and +11 planner"],
  ["gear", "exaltations", "Exaltation planner"],
  ["gear", "crafting", "What your bags can make"],
  ["quests", "quests", "QUESTS"],
  ["quests", "epics", "Plane of Sky"],
  ["quests", "races", "Race unlocks"]
]

describe("sub-tabs", () => {
  it.each(VIEWS)("%s > %s opens its own view from the bar", (parent, view, marker) => {
    byId(`nav-${parent}`).click()
    byId(`sub-${view}`).click()
    expect(at()).toEqual([`nav-${parent}`, `sub-${view}`])
    expect(text().toLowerCase()).toContain(marker.toLowerCase())
    expect(errors).toEqual([])
  })

  it("covers every sub-tab in the registry", () => {
    expect(VIEWS.map(([parent, view]) => `${parent}/${view}`)).toEqual(
      SECTIONS.flatMap((item) => (item.subs ?? []).map((entry) => `${item.id}/${entry.id}`))
    )
  })

  it("draws one bar, one panel, and no repeated id in any view, also after live redraws", () => {
    for (const [, view] of VIEWS) {
      window.__showTab?.(view)
      live()
      live()
      expect(document.querySelectorAll("#main .tabs")).toHaveLength(1)
      expect(document.querySelectorAll("#main #sub-panel")).toHaveLength(1)
      expect(byId("sub-panel").children).toHaveLength(1)
      const ids = [...document.querySelectorAll("[id]")].map((node) => node.id)
      expect(ids.filter((id, i) => ids.indexOf(id) !== i), view).toEqual([])
    }
  })

  it("points every sub-tab at the panel it fills", () => {
    for (const [, view] of VIEWS) {
      window.__showTab?.(view)
      expect([...bar().children].map((node) => document.getElementById(node.getAttribute("aria-controls") ?? ""))).toEqual([...bar().children].map(() => byId("sub-panel")))
    }
  })

  it("moves focus straight to the picked sub-tab, not through the old one", () => {
    byId("sub-meter").focus({ preventScroll: true })
    focused = []
    for (const key of ["ArrowRight", "End", "Home", "ArrowLeft"]) press(key)
    expect(focused).toEqual(["sub-breakdown", "sub-deaths", "sub-meter", "sub-deaths"])
    live()
    expect(document.activeElement?.id).toBe("sub-deaths")
  })

  it("describes only the open pane before a log has progress", () => {
    const empty = { ...snapshot.progression, stamp: "empty", note: "" }
    const line = (view: string) => {
      window.__showTab?.(view)
      live({ progression: empty })
      return document.querySelector("#sub-panel .card .faint")?.textContent
    }
    expect(["xp", "motes", "tradeskills", "worn"].map(line)).toEqual([
      "Experience and AA from the log.",
      "Motes and fragments from the log and the inventory export.",
      "Tradeskill gains from the log.",
      "Worn, bagged, and looted gear from the log and the inventory export."
    ])
  })

  it("draws no bar in a section without sub-tabs", () => {
    for (const id of ["raids", "spawns", "alerts", "patches", "tells", "feedback", "settings"]) {
      window.__showTab?.(id)
      expect(at()).toEqual([`nav-${id}`, ""])
      expect(bar()).toBeNull()
    }
  })

  it("returns to the sub-tab a section was left on", () => {
    byId("sub-deaths").click()
    byId("nav-gear").click()
    expect(sub()).toBe("sub-inventory")
    byId("nav-combat").click()
    expect(sub()).toBe("sub-deaths")
  })

  it("opens the main pane at the top when the sub-tab changes, and on nothing else", () => {
    byId("main").scrollTop = 300
    live()
    byId("sub-meter").click()
    expect(byId("main").scrollTop).toBe(300)
    byId("sub-breakdown").click()
    expect(byId("main").scrollTop).toBe(0)
  })

  it("moves through the bar with Left, Right, Home, and End, and keeps focus on it", () => {
    byId("sub-meter").focus({ preventScroll: true })
    const go = (key: string) => {
      press(key)
      return [document.activeElement?.id, sub()]
    }
    expect(go("ArrowRight")).toEqual(["sub-breakdown", "sub-breakdown"])
    expect(go("End")).toEqual(["sub-deaths", "sub-deaths"])
    expect(go("ArrowRight")).toEqual(["sub-meter", "sub-meter"])
    expect(go("ArrowLeft")).toEqual(["sub-deaths", "sub-deaths"])
    expect(go("Home")).toEqual(["sub-meter", "sub-meter"])
    expect(plainFocus).toEqual([])
    expect([...bar().children].map((node) => (node as HTMLElement).tabIndex)).toEqual([0, -1, -1, -1, -1, -1])
  })
})

describe("jumps to the old tabs", () => {
  it.each([
    ["meter", "combat", "meter"],
    ["breakdown", "combat", "breakdown"],
    ["procs", "combat", "procs"],
    ["compare", "combat", "compare"],
    ["bows", "combat", "bows"],
    ["deaths", "combat", "deaths"],
    ["leveling", "progress", "leveling"],
    ["progress", "progress", "xp"],
    ["farm", "farm", "rates"],
    ["loot", "farm", "drops"],
    ["inventory", "gear", "inventory"],
    ["upgrades", "gear", "upgrades"],
    ["exaltations", "gear", "exaltations"],
    ["crafting", "gear", "crafting"],
    ["quests", "quests", "quests"],
    ["epics", "quests", "epics"],
    ["races", "quests", "races"]
  ])("__showTab(%s) lands on %s > %s", (old, parent, view) => {
    // Leave each section on its last sub-tab, so an old id has to pick the right one itself.
    for (const id of ["deaths", "tradeskills", "drops", "crafting", "races", "raids"]) window.__showTab?.(id)
    window.__showTab?.(old)
    expect(at()).toEqual([`nav-${parent}`, `sub-${view}`])
  })

  it("ignores an unknown id", () => {
    window.__showTab?.("breakdown")
    window.__showTab?.("nope")
    expect(at()).toEqual(["nav-combat", "sub-breakdown"])
  })

  it("opens Compare from two ticked fights on the Meter", () => {
    const fight = snapshot.fights[0]
    live({ fights: [fight, { ...fight, id: fight.id + 1, key: `${fight.key}b` }] })
    byId("fights-select").click()
    byId(`fight-${fight.id}`).click()
    byId(`fight-${fight.id + 1}`).click()
    byId("fights-compare").click()
    expect(at()).toEqual(["nav-combat", "sub-compare"])
    expect(sent.some((cmd) => cmd.type === "set-compare")).toBe(true)
  })

  it("opens each epic pane under Quests", () => {
    for (const [pane, marker] of [["sky", "Sky"], ["keys", "Old Sebilis"], ["steps", "Your classes"]]) {
      window.__showTab?.("meter")
      window.__showEpicPane?.(pane)
      expect(at()).toEqual(["nav-quests", "sub-epics"])
      expect(text()).toContain(marker)
    }
  })

  it("opens Alerts and Settings for a queued import, and Alerts for a log line", () => {
    window.__queueAlertImport?.("x")
    live()
    expect(section()).toBe("nav-alerts")
    window.__showTab?.("procs")
    window.__queueSetupImport?.("x")
    live()
    expect(section()).toBe("nav-settings")
    window.__showTab?.("procs")
    live({ alertDraft: { ...snapshot.alertRules[0], id: "draft-from-line" } })
    expect(section()).toBe("nav-alerts")
    expect(byId("alert-editor")).not.toBeNull()
  })

  it("opens Feedback from Settings, About", () => {
    window.__showTab?.("settings")
    const link = [...document.querySelectorAll<HTMLButtonElement>("#main button")].find((node) => node.textContent === "Send feedback or report a bug")
    link?.click()
    expect(section()).toBe("nav-feedback")
  })
})

describe("live redraws under a sub-tab", () => {
  it("keeps focus on the sub-tab and every scroll offset", () => {
    for (const [, view] of VIEWS) {
      window.__showTab?.(view)
      byId(`sub-${view}`).focus({ preventScroll: true })
      nav().scrollTop = 120
      byId("main").scrollTop = 420
      bar().scrollLeft = 35
      for (let i = 0; i < 3; i++) live({ zone: `Zone ${i}` })
      expect([view, document.activeElement?.id, nav().scrollTop, byId("main").scrollTop, bar().scrollLeft]).toEqual([view, `sub-${view}`, 120, 420, 35])
      expect(at()).toEqual([section(), `sub-${view}`])
    }
    expect(plainFocus).toEqual([])
  })

  it("keeps focus on an epic pane button", () => {
    window.__showTab?.("epics")
    for (const pane of ["sky", "keys", "steps"]) {
      byId(`epic-pane-${pane}`).focus({ preventScroll: true })
      byId(`epic-pane-${pane}`).click()
      live()
      expect(document.activeElement?.id).toBe(`epic-pane-${pane}`)
    }
  })

  it("keeps the bar's sideways scroll when the sub-tab changes, and starts another section's bar at its left", () => {
    bar().scrollLeft = 60
    byId("sub-deaths").click()
    expect(bar().scrollLeft).toBe(60)
    byId("nav-gear").click()
    expect(bar().scrollLeft).toBe(0)
  })

  it("reveals a sub-tab inside the bar's padding", () => {
    const style = document.createElement("style")
    style.textContent = ".tabs { padding: 8px 24px 0 }"
    document.head.append(style)
    // A 200px wide bar of 100px sub-tabs.
    const real = Element.prototype.getBoundingClientRect
    Element.prototype.getBoundingClientRect = function (this: Element) {
      const at = this.parentElement === bar() ? [...bar().children].indexOf(this) * 100 + 24 - bar().scrollLeft : 0
      return new DOMRect(at, 0, this === bar() ? 200 : 100, 40)
    }
    try {
      byId("sub-procs").click()
      expect(bar().scrollLeft).toBe(24 + 300 - (200 - 24))
      byId("sub-breakdown").click()
      expect(bar().scrollLeft).toBe(100)
      byId("sub-meter").click()
      expect(bar().scrollLeft).toBe(0)
    } finally {
      Element.prototype.getBoundingClientRect = real
      style.remove()
    }
  })

  it("does not replace a sub-tab between press and release", async () => {
    const button = byId("sub-procs")
    button.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }))
    live({ zone: "Mid press" })
    expect(byId("sub-procs")).toBe(button)
    button.dispatchEvent(new MouseEvent("pointerup", { bubbles: true }))
    button.click()
    await new Promise((done) => setTimeout(done, 5))
    expect(sub()).toBe("sub-procs")
    expect(document.querySelector(".side-who")?.textContent).toContain("Mid press")
  })

  it("keeps a filter field's focus, caret, and value in a view that moved", () => {
    window.__showTab?.("motes")
    const field = byId("progress-filter-motes") as HTMLInputElement
    field.focus({ preventScroll: true })
    field.value = "frag"
    field.setSelectionRange(2, 2)
    field.dispatchEvent(new Event("input", { bubbles: true }))
    const after = byId("progress-filter-motes") as HTMLInputElement
    expect([document.activeElement?.id, after.value, after.selectionStart]).toEqual(["progress-filter-motes", "frag", 2])
    window.__showTab?.("worn")
    expect((byId("progress-filter-gear") as HTMLInputElement).value).toBe("")
    window.__showTab?.("motes")
    expect((byId("progress-filter-motes") as HTMLInputElement).value).toBe("frag")
  })
})

describe("keys across the sections", () => {
  it("jumps with Ctrl+1 to Ctrl+9", () => {
    const seen = [..."123456789"].map((key) => {
      press(key, { ctrlKey: true })
      return section()
    })
    expect(seen).toEqual([...nav().children].slice(0, 9).map((node) => node.id))
  })

  it("walks all twelve with the down arrow from any sub-tab", () => {
    window.__showTab?.("deaths")
    const seen: string[] = []
    for (let i = 0; i < 12; i++) {
      press("ArrowDown")
      seen.push(section())
    }
    expect(seen).toEqual(["progress", "farm", "gear", "quests", "raids", "spawns", "alerts", "patches", "tells", "feedback", "settings", "combat"].map((id) => `nav-${id}`))
    expect(sub()).toBe("sub-deaths")
  })
})
