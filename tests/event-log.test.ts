import { describe, expect, it } from "vitest"
import { filterFightLines } from "../src/shared/eventlog"
import type { FightLine } from "../src/shared/fold"

const lines: FightLine[] = [
  { t: 1, raw: "you", who: "you" },
  { t: 2, raw: "pet", who: "pet" },
  { t: 3, raw: "in", who: "incoming" },
  { t: 4, raw: "other", who: "other" }
]

describe("event log filter", () => {
  it("keeps every line, or just one side of the fight", () => {
    expect(filterFightLines(lines, "all")).toHaveLength(4)
    expect(filterFightLines(lines, "you").map((line) => line.raw)).toEqual(["you"])
    expect(filterFightLines(lines, "pet").map((line) => line.raw)).toEqual(["pet"])
    expect(filterFightLines(lines, "incoming").map((line) => line.raw)).toEqual(["in"])
  })
})
