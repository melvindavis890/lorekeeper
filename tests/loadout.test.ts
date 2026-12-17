import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { allBuffs, recipientLoadout, type SpellFile } from "../src/shared/loadout"
import { spellsAboveCap, spellsWithinCap } from "../src/shared/spells"
import { formatRanked } from "../src/shared/text"

const spells = JSON.parse(readFileSync("data/spells.json", "utf8")) as SpellFile
const fixture = JSON.parse(readFileSync("tests/fixtures/loadouts-sk-nec-shm.json", "utf8"))
const trio = ["Shadow Knight", "Necromancer", "Shaman"]
const buffs = allBuffs(spells)

function names(rows: { name: string }[]) {
  return rows.map((r) => r.name)
}

describe("SK NEC SHM loadout", () => {
  it("hides spells above the level cap", () => {
    expect(spells.level_cap.value).toBe(55)
    expect(spellsAboveCap(spells, "Shadow Knight").every((s) => s.level >= 56)).toBe(true)
    expect(spellsWithinCap(spells, "Shaman", 55).some((s) => s.level > 55)).toBe(false)
    expect(spells.classes_pending).toEqual([])
    expect(spellsWithinCap(spells, "Wizard", 10).length).toBeGreaterThan(0)
    expect(spellsWithinCap(spells, "Berserker", 55)).toEqual([])
    expect(spells.classes["Berserker"].has_spell_list).toBe(false)
  })

  it("matches the worked example for each band and both modes", () => {
    for (const band of fixture.group_mode.bands) {
      for (const [recipient, expected] of Object.entries(band.recipients) as [string, any][]) {
        const got = recipientLoadout(buffs, trio, band.level_used, recipient)
        expect(names(got.recommended), `${band.band} ${recipient} recommended`).toEqual(names(expected.recommended))
        expect(names(got.stackingUnknown), `${band.band} ${recipient} unknown`).toEqual(names(expected.stacking_unknown))
        expect(names(got.shortDuration), `${band.band} ${recipient} short`).toEqual(names(expected.short_duration_under_60s_separate))
        expect(names(got.healOverTime), `${band.band} ${recipient} hot`).toEqual(names(expected.heal_over_time_separate))
        expect(names(got.petBuffs), `${band.band} ${recipient} pets`).toEqual(names(expected.pet_buffs_separate))
        expect(got.overwritten.map((r) => `${r.name}>${r.conflictsWith}`).sort()).toEqual(
          expected.overwritten_or_overwrites.map((r: { name: string; conflicts_with: string }) => `${r.name}>${r.conflicts_with}`).sort()
        )
      }
    }
    for (const band of fixture.single_character_mode.bands) {
      const expected = Object.values(band.recipients)[0] as any
      const got = recipientLoadout(buffs, trio, band.level_used, null)
      expect(names(got.recommended), `single ${band.band}`).toEqual(names(expected.recommended))
      expect(names(got.stackingUnknown), `single unknown ${band.band}`).toEqual(names(expected.stacking_unknown))
    }
  })

  it("shows the rank the player has and a higher rank from the rank table", () => {
    const owned = new Map<string, number>([["spirit of the puma", 7]])
    const got = recipientLoadout(buffs, trio, 55, null, {
      owned,
      catalog: null,
      durations: null
    })
    const pools = [...got.recommended, ...got.stackingUnknown, ...got.shortDuration]
    const puma = pools.find((b) => b.name === "Spirit of the Puma")
    expect(puma?.yourRank).toBe(7)
    expect(puma?.yourRankLabel).toBe(formatRanked("Spirit of the Puma", 7))
    expect(puma?.higherRanks).toEqual([8, 9, 10, 11])
  })
})
