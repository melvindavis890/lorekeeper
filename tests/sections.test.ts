import { describe, expect, it } from "vitest"
import { SECTIONS, moveSectionId, navOrder, shortcutSectionId } from "../src/renderer/sections"

describe("section registry", () => {
  it("lists the sidebar in order, with Feedback and Settings pinned", () => {
    expect(navOrder().map((section) => section.label)).toEqual([
      "Meter",
      "Breakdown",
      "Procs",
      "Leveling",
      "Epics",
      "Quests",
      "Inventory",
      "Exaltations",
      "Loot",
      "Progress",
      "Farm",
      "Compare",
      "Spawns",
      "Upgrades",
      "Crafting",
      "Deaths",
      "Raids",
      "Races",
      "Alerts",
      "Patch Notes",
      "Feedback",
      "Settings"
    ])
    expect(SECTIONS.find((section) => section.id === "settings")?.pinned).toBe(true)
    expect(SECTIONS.find((section) => section.id === "raids")?.placeholder).toBeUndefined()
    expect(SECTIONS.find((section) => section.id === "alerts")?.placeholder).toBeUndefined()
    expect(SECTIONS.filter((section) => section.pinned).map((section) => section.id)).toEqual(["feedback", "settings"])
  })

  it("maps Ctrl+1 through Ctrl+9 onto the first nine sections, and wraps with the arrows", () => {
    expect(shortcutSectionId("1")).toBe("meter")
    expect(shortcutSectionId("9")).toBe("loot")
    expect(shortcutSectionId("0")).toBeNull()
    expect(moveSectionId("meter", -1)).toBe("settings")
    expect(moveSectionId("settings", 1)).toBe("meter")
    expect(moveSectionId("patches", 1)).toBe("feedback")
    expect(moveSectionId("feedback", 1)).toBe("settings")
    expect(moveSectionId("alerts", 1)).toBe("patches")
  })
})
