import { describe, expect, it } from "vitest"
import { SECTIONS, moveSectionId, navOrder, resolveView, sectionOf, shortcutSectionId, viewsOf } from "../src/renderer/sections"

describe("section registry", () => {
  it("lists ten scrolling sections in order, with Feedback and Settings pinned", () => {
    expect(navOrder().map((section) => section.label)).toEqual([
      "Combat",
      "Progress",
      "Farm",
      "Gear",
      "Quests",
      "Raids",
      "Spawns",
      "Alerts",
      "Patch Notes",
      "Tells",
      "Feedback",
      "Settings"
    ])
    expect(SECTIONS.filter((section) => section.pinned).map((section) => section.id)).toEqual(["feedback", "settings"])
    expect(SECTIONS.filter((section) => section.placeholder)).toEqual([])
  })

  it("groups the old tabs into sub-tabs", () => {
    const layout = Object.fromEntries(SECTIONS.filter((section) => section.subs).map((section) => [section.label, section.subs?.map((sub) => sub.label)]))
    expect(layout).toEqual({
      Combat: ["Meter", "Breakdown", "Procs", "Compare", "Bows", "Deaths"],
      Progress: ["Leveling", "XP & AA", "Motes", "Tradeskills"],
      Farm: ["Rates", "Drops"],
      Gear: ["Inventory", "Worn & looted", "Upgrades +11", "Exaltations", "Crafting"],
      Quests: ["Quests", "Epics", "Races"]
    })
  })

  it("gives every view one id and one owner", () => {
    const views = SECTIONS.flatMap(viewsOf)
    expect(new Set(views).size).toBe(views.length)
    for (const section of SECTIONS) for (const view of viewsOf(section)) expect(sectionOf(view).id).toBe(section.id)
  })

  it("maps Ctrl+1 through Ctrl+9 onto the first nine scrolling sections", () => {
    expect([..."123456789"].map((key) => shortcutSectionId(key))).toEqual([
      "combat", "progress", "farm", "gear", "quests", "raids", "spawns", "alerts", "patches"
    ])
    expect(shortcutSectionId("0")).toBeNull()
  })

  it("walks all twelve sections with the arrows, and wraps", () => {
    const walk = (direction: -1 | 1) => {
      const seen = ["combat"]
      for (let i = 0; i < 12; i++) seen.push(moveSectionId(seen[seen.length - 1], direction))
      return seen
    }
    const order = navOrder().map((section) => section.id)
    expect(walk(1)).toEqual([...order, "combat"])
    expect(walk(-1)).toEqual(["combat", ...order.slice(1).reverse(), "combat"])
  })
})

describe("old section ids", () => {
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
    ["races", "quests", "races"],
    ["raids", "raids", "raids"],
    ["spawns", "spawns", "spawns"],
    ["alerts", "alerts", "alerts"],
    ["patches", "patches", "patches"],
    ["tells", "tells", "tells"],
    ["feedback", "feedback", "feedback"],
    ["settings", "settings", "settings"]
  ])("%s opens %s / %s", (old, section, view) => {
    const found = resolveView(old)
    expect(found).toBe(view)
    expect(sectionOf(found ?? "").id).toBe(section)
  })

  it("opens a new section id at its first sub-tab, and ignores an unknown id", () => {
    expect(resolveView("combat")).toBe("meter")
    expect(resolveView("gear")).toBe("inventory")
    expect(resolveView("nope")).toBeNull()
    expect(resolveView("toString")).toBeNull()
  })
})
