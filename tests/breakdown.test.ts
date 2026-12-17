import { describe, expect, it } from "vitest"
import { hitRange, missPct, resistPct } from "../src/shared/breakdownStats"
import { filterFightLines } from "../src/shared/eventlog"
import { Session } from "../src/shared/fold"
import { parseLog } from "../src/shared/parse"
import { groupLanes } from "../src/shared/timeline"

const stamp = (body: string, clock: string) => `[Wed Dec 16 ${clock} 2026] ${body}`

function play(lines: string[]) {
  const session = new Session("Rahh", [])
  session.ingest(parseLog(lines.join("\n")))
  return session
}

describe("ability percents", () => {
  it("formats miss, resist, and the hit range", () => {
    expect(missPct(2, 1)).toBe("33.3%")
    expect(missPct(1, 1)).toBe("50%")
    expect(missPct(0, 0)).toBe("—")
    expect(resistPct(2, 1)).toBe("33.3%")
    expect(resistPct(0, 2)).toBe("100%")
    expect(hitRange(5, 20, 2)).toBe("5–20")
    expect(hitRange(0, 0, 0)).toBe("—")
  })
})

describe("richer breakdown", () => {
  const session = play([
    stamp("You have entered West Karana.", "12:00:00"),
    stamp("Xabeker told you, 'Attacking a rat Master.'", "12:00:01"),
    stamp("You try to slash a rat, but a rat dodges!", "12:00:02"),
    stamp("You slash a rat for 20 points of damage.", "12:00:03"),
    stamp("You slash a rat for 5 points of damage. (Critical)", "12:00:04"),
    stamp("You hit a rat for 30 points of fire damage by Burst of Flame.", "12:00:05"),
    stamp("A rat resisted your Burst of Flame!", "12:00:06"),
    stamp("You hit a rat for 10 points of fire damage by Burst of Flame.", "12:00:07"),
    stamp("A rat is burned by YOUR flames for 15 points of non-melee damage.", "12:00:08"),
    stamp("A rat is burned by YOUR flames for 4 points of non-melee damage.", "12:00:09"),
    stamp("Xabeker slashes a rat for 8 points of damage.", "12:00:10"),
    stamp("Enraged ravener bites YOU for 9 points of damage.", "12:00:11")
  ])
  const detail = session.detail(1)
  const ability = (name: string) => detail.abilities.find((row) => row.name === name)

  it("records misses, resists, min and max, crits, and damage shields", () => {
    const slash = ability("Slash")
    expect(slash).toMatchObject({ hits: 2, misses: 1, crits: 1, min: 5, max: 20, shield: 0 })
    expect(missPct(slash?.hits || 0, slash?.misses || 0)).toBe("33.3%")
    const burst = ability("Burst of Flame")
    expect(burst).toMatchObject({ hits: 2, resists: 1, min: 10, max: 30, crits: 0 })
    expect(resistPct(burst?.hits || 0, burst?.resists || 0)).toBe("33.3%")
    const flames = ability("Flames")
    expect(flames).toMatchObject({ hits: 2, min: 4, max: 15, shield: 19, damage: 19 })
    expect(detail.shield).toBe(19)
    expect(detail.incoming).toBe(9)
  })

  it("draws one lane per spell and a single pet lane", () => {
    const lanes = groupLanes(detail.marks)
    expect(lanes.map((lane) => lane.name)).toEqual(["Burst of Flame", "Slash", "Flames", "Pet"])
    expect(lanes.find((lane) => lane.name === "Pet")?.marks.map((mark) => mark.amount)).toEqual([8])
    expect(lanes.find((lane) => lane.name === "Slash")?.marks.some((mark) => mark.kind === "miss")).toBe(true)
    expect(lanes.find((lane) => lane.name === "Burst of Flame")?.marks.some((mark) => mark.kind === "resist")).toBe(true)
    const hit = detail.marks.find((mark) => mark.amount === 20)
    expect(hit?.raw).toBe("[Wed Dec 16 12:00:03 2026] You slash a rat for 20 points of damage.")
  })

  it("keeps the fight lines and can filter them", () => {
    expect(filterFightLines(detail.lines, "you").every((line) => line.who === "you")).toBe(true)
    expect(filterFightLines(detail.lines, "pet").map((line) => line.raw).some((raw) => raw.includes("Xabeker slashes"))).toBe(true)
    expect(filterFightLines(detail.lines, "incoming").map((line) => line.raw).some((raw) => raw.includes("bites YOU"))).toBe(true)
    expect(filterFightLines(detail.lines, "you").some((line) => line.who === "pet")).toBe(false)
  })
})

describe("zone overall", () => {
  it("aggregates only the current zone visit", () => {
    const session = play([
      stamp("You have entered West Karana.", "12:00:00"),
      stamp("You slash a wolf for 100 points of damage.", "12:00:02"),
      stamp("You have entered East Karana.", "12:00:20"),
      stamp("You slash a bear for 7 points of damage.", "12:00:21"),
      stamp("You slash a bear for 9 points of damage.", "12:00:22")
    ])
    expect(session.detail("session").damage).toBe(116)
    const zone = session.detail("zone")
    expect(zone.scope).toBe("zone")
    expect(zone.label).toContain("East Karana")
    expect(zone.damage).toBe(16)
    expect(zone.abilities.find((row) => row.name === "Slash")).toMatchObject({ hits: 2, min: 7, max: 9, damage: 16 })
    expect(zone.marks).toHaveLength(2)
  })
})
