import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { detectClasses } from "../src/shared/classes"
import { Session, listedFight } from "../src/shared/fold"
import { inventoryFileLabel } from "../src/shared/inventory"
import { allBuffs, recipientLoadout, type SpellFile } from "../src/shared/loadout"
import { parseLog } from "../src/shared/parse"
import { formatNumber, formatXp } from "../src/shared/text"

const owners = new Map<string, string[]>([
  ["spirit of the puma", ["Shaman"]],
  ["deflux", ["Necromancer"]],
  ["flaming arrow", ["Ranger"]],
  ["vampiric embrace", ["Necromancer", "Shadow Knight"]],
  ["greater healing", ["Shaman", "Cleric"]]
])

const casts = [
  { name: "Spirit of the Puma VII", weight: 59 },
  { name: "Deflux", weight: 106 },
  { name: "Flaming Arrow", weight: 16 },
  { name: "Vampiric Embrace", weight: 176 },
  { name: "Greater Healing", weight: 20 }
]

describe("class detection", () => {
  it("reads a who row as the three classes", () => {
    expect(detectClasses(owners, casts, ["SHD", "NEC", "SHM"])).toEqual(["Shadow Knight", "Necromancer", "Shaman"])
  })

  it("explains casts with the three classes that own them", () => {
    expect(detectClasses(owners, casts, null)).toEqual(["Necromancer", "Shaman", "Ranger"])
  })
})

describe("session figures", () => {
  it("turns a summed xp bar into levels", () => {
    expect(formatXp(1538.4)).toBe("15 levels + 38%")
    expect(formatXp(12.4)).toBe("12% of a level")
    expect(formatXp(0)).toBe("0%")
  })

  it("writes millions with an M", () => {
    expect(formatNumber(5_884_185)).toBe("5.88M")
    expect(formatNumber(497_903)).toBe("498k")
    expect(formatNumber(1_343)).toBe("1,343")
  })

  it("hides an empty one-second fight and keeps a short hit", () => {
    expect(listedFight(fight({ duration: 1000, damage: 0, healing: 0, kills: 0 }))).toBe(false)
    expect(listedFight(fight({ duration: 1000, damage: 900, healing: 0, kills: 1 }))).toBe(false)
    expect(listedFight(fight({ duration: 4000, damage: 900, healing: 0, kills: 1 }))).toBe(true)
  })
})

describe("pets and inventory labels", () => {
  it("folds pet damage into the owner", () => {
    const session = new Session("Rahh", [])
    session.ingest(parseLog(`[Wed Dec 16 12:00:01 2026] You slash a rat for 100 points of damage.
[Wed Dec 16 12:00:01 2026] Xabeker told you, 'Attacking a rat Master.'
[Wed Dec 16 12:00:02 2026] Xabeker slashes a rat for 50 points of damage.
[Wed Dec 16 12:00:03 2026] a rat has been slain by You!`))
    const detail = session.detail("session")
    const you = detail.actors.find((actor) => actor.you)
    expect(you?.damage).toBe(150)
    expect(you?.pets.map((pet) => pet.name)).toEqual(["Xabeker"])
    expect(detail.actors.some((actor) => actor.name === "Xabeker")).toBe(false)
  })

  it("shows the in-game inventory name", () => {
    expect(inventoryFileLabel("/tmp/Rahh_freeport-Inventory_84fe.txt", "Rahh", "freeport")).toBe("Rahh_freeport-Inventory.txt")
  })
})

describe("best buff on a stacking line", () => {
  it("prefers Skin like Steel over Inner Fire for a ranger at 44", () => {
    const spells = JSON.parse(readFileSync("data/spells.json", "utf8")) as SpellFile
    const got = recipientLoadout(allBuffs(spells), ["Shaman", "Necromancer", "Ranger"], 44, null)
    const names = got.recommended.map((buff) => buff.name)
    expect(names).toContain("Skin like Steel")
    expect(names).not.toContain("Inner Fire")
  })
})

function fight(partial: { duration: number; damage: number; healing: number; kills: number }) {
  return {
    id: 1,
    key: "1|Combat",
    label: "Combat",
    zone: "Cabilis",
    kunark: true,
    named: null,
    arrows: 0,
    namedNote: null,
    start: 0,
    end: partial.duration,
    ...partial,
    dps: 0,
    incoming: 0
  }
}
