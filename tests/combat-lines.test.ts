import { describe, expect, it } from "vitest"
import { Session } from "../src/shared/fold"
import { FarmMeter } from "../src/shared/farm"
import { parseLine, parseLog } from "../src/shared/parse"
import { ProgressionBook } from "../src/shared/progression"

const stamp = (body: string, clock: string) => `[Sat Jan 02 ${clock} 2027] ${body}`
function play(lines: string[]) {
  const session = new Session("Tessa", [])
  session.ingest(parseLog(lines.join("\n")))
  return session
}

describe("combat lines that were dropped or misread", () => {
  const line = (body: string) => parseLine(stamp(body, "12:00:00"))

  it("reads plain misses, tagged misses, and blows a rune absorbs", () => {
    expect(line("Gabann tries to crush a rat, but misses!")).toMatchObject({ kind: "miss", source: "Gabann", target: "a rat", ability: "crush", how: "misses" })
    expect(line("Gabann tries to crush a rat, but misses! (Flurry)")).toMatchObject({ kind: "miss", target: "a rat", how: "misses" })
    expect(line("Gabann tries to crush a rat, but a rat parries! (Riposte)")).toMatchObject({ kind: "miss", target: "a rat", how: "parries" })
    expect(line("Gabann tries to crush a rat, but a rat's magical skin absorbs the blow!")).toMatchObject({ kind: "miss", target: "a rat", how: "absorbs" })
    expect(line("a rat tries to bite YOU, but misses!")).toMatchObject({ kind: "miss", source: "a rat", target: "YOU", how: "misses" })
    expect(line("a rat tries to bite YOU, but YOU dodge!")).toMatchObject({ kind: "miss", target: "YOU", how: "dodge" })
    expect(line("You try to slash a rat, but miss! (Flurry)")).toMatchObject({ kind: "miss", source: "You", target: "a rat", how: "miss" })
    expect(line("You try to frenzy on a rat, but miss!")).toMatchObject({ kind: "miss", target: "a rat", ability: "frenzy" })
    expect(line("Mira tries to cast a spell on you, but you are protected.")).toBeNull()
  })

  it("puts enemy misses in the open fight without starting one", () => {
    const session = play([
      stamp("a rat tries to bite YOU, but misses!", "12:00:00"),
      stamp("You slash a rat for 10 points of damage.", "12:00:05"),
      stamp("a rat tries to bite YOU, but misses!", "12:00:06"),
      stamp("a rat tries to bite YOU, but YOU dodge!", "12:00:07")
    ])
    expect(session.fightSummaries()).toHaveLength(1)
    expect(session.detail(1).actors.find((actor) => actor.name === "a rat")?.misses).toBe(2)
  })

  it("names the target of a frenzy", () => {
    expect(line("a rat frenzies on YOU for 22 points of damage.")).toMatchObject({ kind: "damage", source: "a rat", target: "YOU", ability: "Frenzy" })
    const session = play([stamp("a rat frenzies on YOU for 22 points of damage.", "12:00:00")])
    expect(session.detail("session").incoming).toBe(22)
  })

  it("does not credit you for a tick with no caster", () => {
    const session = play([
      stamp("Mira has taken 37 damage by Scourge.", "12:00:00"),
      stamp("You slash a rat for 10 points of damage.", "12:00:01"),
      stamp("a rat has taken 40 damage by Boil Blood.", "12:00:02"),
      stamp("a rat has taken 7 damage from your Flame Lick.", "12:00:03")
    ])
    expect(session.detail("session").damage).toBe(17)
    expect(session.detail(1).targets.map((target) => target.name)).toEqual(["a rat"])
  })

  it("does not credit you for a from-spell tick that names no caster", () => {
    expect(parseLine(stamp("a rat has taken 40 damage from Flame Lick.", "12:00:00"))).toMatchObject({ kind: "damage", source: "unknown caster", amount: 40 })
    const session = play([
      stamp("You slash a rat for 10 points of damage.", "12:00:01"),
      stamp("a rat has taken 40 damage from Flame Lick.", "12:00:02"),
      stamp("a rat has taken 7 damage from your Flame Lick.", "12:00:03")
    ])
    expect(session.detail("session").damage).toBe(17)
  })

  it("keeps the instance label when /who names only the zone", () => {
    const who = "[49 WAR/BRD/BER] Tessa (Ogre) <Some Guild> ZONE: The Ruins of Sebilis 12345 (sebilis)"
    const session = play([stamp("You have entered The Ruins of Sebilis 4 (Refined).", "12:00:00"), stamp(who, "12:00:10")])
    expect(session.zone).toMatchObject({ base: "The Ruins of Sebilis", tier: 4, difficulty: "Refined" })
    const other = play([stamp("You have entered Karnor's Castle 4 (Refined).", "12:00:00"), stamp(who, "12:00:10")])
    expect(other.zone).toMatchObject({ base: "The Ruins of Sebilis", tier: null })
  })

  it("keeps it for the farm meter and progression too", () => {
    const lines = parseLog([
      stamp("You have entered The Ruins of Sebilis 4 (Refined).", "12:00:00"),
      stamp("[49 WAR/BRD/BER] Tessa (Ogre) <Some Guild> ZONE: The Ruins of Sebilis 12345 (sebilis)", "12:00:10")
    ].join("\n"))
    const farm = new FarmMeter()
    const book = new ProgressionBook("Tessa")
    const zones: string[][] = []
    for (const ev of lines) {
      farm.note(ev, { kill: false, self: true })
      book.note(ev)
      zones.push([(farm as unknown as { zone: string }).zone, (book as unknown as { zone: string }).zone])
    }
    expect(zones[0][0]).toContain("Refined")
    expect(zones[1]).toEqual(zones[0])
  })
})
