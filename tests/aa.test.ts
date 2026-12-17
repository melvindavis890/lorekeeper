import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { aaMetaFromJson, aaSeries, aaTemplatesFromJson, configureAaTemplates, levelSeries, parseAaText } from "../src/shared/aa"
import { Session } from "../src/shared/fold"
import { parseLine } from "../src/shared/parse"

const json = JSON.parse(readFileSync("data/aa.json", "utf8"))
const templates = aaTemplatesFromJson(json)

describe("ability points", () => {
  it("parses every template example and ignores the living-shield line", () => {
    const rows = json.aa_log_templates as { id: string; examples: string[] }[]
    expect(templates).toHaveLength(4)
    for (const row of rows) {
      for (const example of row.examples) expect(parseAaText(example, templates)?.gained != null || parseAaText(example, templates)?.spent != null).toBe(true)
    }
    expect(parseAaText('You have gained 2 ability point(s)!  You now have 7 ability point(s).', templates)).toMatchObject({ gained: 2, unspent: 7, spent: 0 })
    expect(parseAaText("You have gained an ability point!  You now have 8 ability points.", templates)).toMatchObject({ gained: 1, unspent: 8 })
    expect(parseAaText("You have improved Combat Stability 6 at a cost of 12 ability points.", templates)).toMatchObject({
      spent: 12,
      ability: "Combat Stability",
      rank: 6,
      unspent: null
    })
    expect(parseAaText('You have gained the ability "Point Blank Fire" at a cost of 0 ability points.', templates)).toMatchObject({
      ability: "Point Blank Fire",
      spent: 0
    })
    expect(parseAaText("You have gained the ability to act as a Living Shield for others!", templates)).toBeNull()
    expect(aaMetaFromJson(json).listCount).toBe(182)
  })

  it("keeps earned, spent, and unspent cumulative, and trusts a later bank total", () => {
    const series = aaSeries([
      { t: 1, gained: 1, spent: 0, unspent: 1 },
      { t: 2, gained: 2, spent: 0, unspent: 3 },
      { t: 3, gained: 0, spent: 2, unspent: null }
    ])
    expect(series).toMatchObject({ earned: 3, spent: 2, unspent: 1 })
    expect(series.points.map((point) => point.earned)).toEqual([1, 3, 3])
    const reset = aaSeries([
      { t: 1, gained: 3, spent: 0, unspent: 3 },
      { t: 2, gained: 0, spent: 2, unspent: null },
      { t: 3, gained: 2, spent: 0, unspent: 9 }
    ])
    expect(reset.unspent).toBe(9)
    expect(reset.earned).toBe(5)
  })

  it("draws a class swap as a dashed break and a same-class drop as a real step", () => {
    const swapped = levelSeries([
      { t: 1, level: 20, classes: ["SHM"] },
      { t: 2, level: 21, classes: ["SHM"] },
      { t: 3, level: 44, classes: ["WAR", "MNK", "ROG"] }
    ])
    expect(swapped.map((point) => point.level)).toEqual([20, 21, 44])
    expect(swapped.map((point) => point.dashed)).toEqual([false, false, true])
    const reincarnated = levelSeries([
      { t: 1, level: 50, classes: ["SHM"] },
      { t: 2, level: 1, classes: ["SHM"] }
    ])
    expect(reincarnated.map((point) => point.dashed)).toEqual([false, false])
    expect(reincarnated[1].level).toBe(1)
  })

  it("folds template lines onto the session", () => {
    configureAaTemplates(templates)
    const session = new Session("Rahh", [])
    session.ingest([
      parseLine("[Mon Dec 01 10:00:00 2026] You have gained an ability point!  You now have 4 ability points.")!,
      parseLine("[Mon Dec 01 10:05:00 2026] You have improved Combat Stability 1 at a cost of 2 ability points.")!
    ])
    expect(session.aaMarks).toEqual([
      { t: Date.parse("2026-12-01T10:00:00Z"), gained: 1, spent: 0, unspent: 4 },
      { t: Date.parse("2026-12-01T10:05:00Z"), gained: 0, spent: 2, unspent: null }
    ])
  })
})
