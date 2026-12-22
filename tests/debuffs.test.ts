import { readFileSync } from "node:fs"
import { beforeEach, describe, expect, it } from "vitest"
import { debuffCatalog, debuffKind, debuffWarnAt, DebuffTracker, type DebuffNotice } from "../src/shared/debuffs"
import type { SpellFile } from "../src/shared/loadout"
import { parseLine } from "../src/shared/parse"
import { configureSpellNames, parseTimestamp } from "../src/shared/text"

const spells = JSON.parse(readFileSync("data/spells.json", "utf8")) as SpellFile
const landings = JSON.parse(readFileSync("data/debuffs.json", "utf8")) as unknown
const all = Object.values(spells.classes).flatMap((row) => row.spells)
configureSpellNames(all.map((row) => row.name))
const catalog = debuffCatalog(all, landings)
const logLines = (text: string) => text.split(/\r?\n/).filter(Boolean)
const LOG = readFileSync("fixtures/debuff-session.log", "utf8")
const fixture = logLines(LOG)

let tracker: DebuffTracker
let learned: [string, number | null, number][]
beforeEach(() => {
  learned = []
  tracker = new DebuffTracker(
    catalog,
    (spell) => ({ seconds: spell.seconds, estimated: false }),
    (name, rank, seconds) => learned.push([name, rank, seconds])
  )
})

const at = (time: string) => parseTimestamp(`Tue Dec 22 ${time} 2026`)
function say(time: string, body: string): DebuffNotice | null {
  const line = `[Tue Dec 22 ${time} 2026] ${body}`
  return tracker.note(parseLine(line), body, at(time))
}
function playUntil(time: string, lines = fixture): DebuffNotice[] {
  const out: DebuffNotice[] = []
  for (const line of lines) {
    const t = parseTimestamp(line.slice(1, 25))
    if (t > at(time)) break
    const notice = tracker.note(parseLine(line), line.slice(27), t)
    if (notice) out.push(notice)
  }
  return out
}
const rows = (time: string) =>
  tracker.view(at(time), 20).flatMap((mob) => mob.timers.map((row) => `${mob.target}|${row.name}|${row.remaining}`)).sort()

describe("debuff catalog", () => {
  const kind = (name: string) => debuffKind(all.find((row) => row.name === name)!)

  it("sorts wiki spells into the tracked kinds", () => {
    expect(kind("Turgur's Insects")).toBe("slow")
    expect(kind("Shackle of Spirit")).toBe("slow")
    expect(kind("Tashani")).toBe("resist")
    expect(kind("Malosi")).toBe("resist")
    expect(kind("Odium")).toBe("dot")
    expect(kind("Bond of Death")).toBe("dot")
    expect(kind("Dazzle")).toBe("mez")
    expect(kind("Root")).toBe("root")
    expect(kind("Ensnare")).toBe("snare")
    expect(kind("Cascading Darkness")).toBe("snare")
  })

  it("leaves out buffs, heals, charm, and nukes", () => {
    for (const name of ["Spirit of Wolf", "Slugs Healing", "Impassivity", "Charm", "Ice"]) expect(kind(name)).toBeNull()
  })

  it("has a landing line for nearly every tracked spell", () => {
    const missing = [...catalog.values()].filter((row) => !row.lands).map((row) => row.name)
    expect(catalog.size).toBeGreaterThan(130)
    expect(missing).toEqual(["Entrancing Lights"])
  })

  it("reads back every spell's own landing line", () => {
    const lines = new Map((landings as { spells: { spell: string; lands_on_other: string | null }[] }).spells.map((row) => [row.spell, row.lands_on_other]))
    for (const spell of catalog.values()) {
      const tail = lines.get(spell.name)
      if (!tail) continue
      tracker.clear()
      say("10:00:00", `You begin casting ${spell.name} IV.`)
      const t = at("10:00:00") + spell.castSec * 1000
      const body = `a gnoll${tail}`
      tracker.note(parseLine(`[Tue Dec 22 10:00:05 2026] ${body}`), body, t)
      expect(tracker.view(t, 20), spell.name).toMatchObject([{ target: "a gnoll", timers: [{ name: `${spell.name} IV` }] }])
    }
  })

  it("keeps the wiki credit with the data", () => {
    expect((landings as { license: string }).license).toContain("CC BY-SA 4.0")
  })
})

describe("debuff timers from a log", () => {
  it("plays a CRLF log the same as LF", () => {
    const lf = LOG.replace(/\r\n/g, "\n")
    const lines = logLines(lf.replace(/\n/g, "\r\n"))
    expect(lines).toEqual(logLines(lf))
    playUntil("19:01:01", lines)
    expect(rows("19:01:31")).toEqual(["a goblin legate|Tashani|810"])
  })

  it("starts a timer when the spell lands, not when the cast begins", () => {
    playUntil("19:01:00")
    expect(rows("19:01:00")).toEqual([])
    playUntil("19:01:01")
    expect(rows("19:01:31")).toEqual(["a goblin legate|Tashani|810"])
  })

  it("tracks every kind per mob, skips the resist, and carries the rank", () => {
    playUntil("19:01:33")
    expect(rows("19:01:33")).toEqual([
      "a goblin legate|Envenomed Bolt VIII|30",
      "a goblin legate|Shiftless Deeds|194",
      "a goblin legate|Tashani|808",
      "a goblin warrior|Mesmerize|13"
    ])
  })

  it("reports a mez that ended early", () => {
    const [notice] = playUntil("19:01:34")
    expect(notice).toMatchObject({ phase: "break", kind: "mez", spell: "Mesmerize", target: "a goblin warrior" })
    expect(rows("19:01:34").some((row) => row.includes("Mesmerize"))).toBe(false)
  })

  it("clears only the dead mob on a death line", () => {
    playUntil("19:01:50")
    expect(rows("19:01:50")).toEqual(["a goblin warrior|Ensnare|832", "a goblin warrior|Root|36"])
  })

  it("clears everything on a zone change", () => {
    playUntil("19:02:10")
    expect(tracker.view(at("19:02:10"), 20)).toEqual([])
  })
})

describe("landing evidence", () => {
  it("ignores another player's landing line", () => {
    say("10:00:00", "a gnoll has been mesmerized.")
    say("10:00:01", "Vectron begins casting Mesmerize.")
    say("10:00:03", "a gnoll has been mesmerized.")
    expect(rows("10:00:03")).toEqual([])
  })

  it("does not start a timer after a resist, a fizzle, an interrupt, or a blocked spell", () => {
    for (const line of [
      "a gnoll resisted your Mesmerize!",
      "Your spell fizzles!",
      "Your spell is interrupted.",
      "Your Mesmerize spell is interrupted.",
      "Your Mesmerize spell did not take hold on a gnoll. (Blocked by Dazzle.)"
    ]) {
      say("10:00:00", "You begin casting Mesmerize.")
      say("10:00:01", line)
      say("10:00:03", "a gnoll has been mesmerized.")
      expect(rows("10:00:03"), line).toEqual([])
    }
  })

  it("does not credit a landing line long after the cast", () => {
    say("10:00:00", "You begin casting Mesmerize.")
    say("10:00:20", "a gnoll has been mesmerized.")
    expect(rows("10:00:20")).toEqual([])
  })

  it("still lands when a proc logs its own begin-casting line mid-cast", () => {
    say("10:00:00", "You begin casting Shiftless Deeds.")
    say("10:00:01", "You begin casting Blood Draw Strike III.")
    say("10:00:06", "a gnoll slows down.")
    expect(rows("10:00:06")).toEqual(["a gnoll|Shiftless Deeds|210"])
  })

  it("reads possessive landing lines and any pronoun", () => {
    say("10:00:00", "You begin casting Asystole.")
    say("10:00:03", "A gnoll clutches his chest.")
    say("10:00:05", "You begin casting Paralyzing Earth.")
    say("10:00:08", "a gnoll's feet adhere to the ground.")
    expect(rows("10:00:08")).toEqual(["a gnoll|Asystole|37", "a gnoll|Paralyzing Earth|180"])
  })

  it("is not fooled by chat that quotes a landing line", () => {
    say("10:00:00", "You begin casting Mesmerize.")
    say("10:00:03", "Vectron says, 'a gnoll has been mesmerized.'")
    expect(rows("10:00:03")).toEqual([])
  })

  it("picks up a DoT from its damage line when the landing was missed", () => {
    say("10:00:00", "a gnoll has taken 481 damage from your Odium VIII.")
    say("10:00:06", "a gnoll has taken 481 damage from your Odium VIII.")
    expect(rows("10:00:06")).toEqual(["a gnoll|Odium VIII|24"])
  })

  it("does not track a DoT that is on you or on someone else's bill", () => {
    say("10:00:00", "You have taken 40 damage from Odium by a gnoll shaman.")
    say("10:00:01", "a gnoll has taken 40 damage from Odium by Vectron.")
    expect(rows("10:00:01")).toEqual([])
  })
})

describe("refresh, wear-off, and same-named mobs", () => {
  const mez = (start: string, land: string, target = "a gnoll") => {
    say(start, "You begin casting Mesmerize.")
    say(land, `${target} has been mesmerized.`)
  }

  it("restarts the timer when the spell is refreshed", () => {
    mez("10:00:00", "10:00:03")
    mez("10:00:15", "10:00:18")
    expect(rows("10:00:18")).toEqual(["a gnoll|Mesmerize|24"])
  })

  it("does not refresh a DoT on a tick", () => {
    say("10:00:00", "You begin casting Odium.")
    say("10:00:03", "a gnoll staggers under a dark curse.")
    say("10:00:20", "You begin casting Odium.")
    say("10:00:21", "a gnoll has taken 300 damage from your Odium.")
    expect(rows("10:00:21")).toEqual(["a gnoll|Odium|12"])
  })

  it("counts same-named mobs hit by one area mez, and drops them one at a time", () => {
    say("10:00:00", "You begin casting Mesmerization.")
    for (let i = 0; i < 3; i++) say("10:00:03", "a gnoll has been mesmerized.")
    expect(tracker.view(at("10:00:03"), 20)[0].timers[0].count).toBe(3)
    expect(say("10:00:08", "Your Mesmerization spell has worn off of a gnoll.")?.phase).toBe("break")
    expect(tracker.view(at("10:00:08"), 20)[0].timers[0].count).toBe(2)
    say("10:00:09", "You have slain a gnoll!")
    expect(tracker.view(at("10:00:09"), 20)[0].timers[0].count).toBe(1)
  })

  it("does not count one mob twice when an area spell logs a hit and a landing", () => {
    say("10:00:00", "You begin casting Entrapping Roots.")
    say("10:00:03", "a gnoll is entrapped by roots.")
    say("10:00:03", "You hit a gnoll for 175 points of magic damage by Entrapping Roots.")
    expect(tracker.view(at("10:00:03"), 20)[0].timers[0].count).toBe(1)
  })

  it("keeps the newer mez when a first same-named mob wakes on schedule", () => {
    mez("10:00:00", "10:00:03")
    mez("10:00:09", "10:00:12")
    expect(say("10:00:27", "Your Mesmerize spell has worn off of a gnoll.")?.phase).toBe("break")
    expect(rows("10:00:27")).toEqual(["a gnoll|Mesmerize|9"])
  })

  it("treats a wear-off at the end of the timer as normal", () => {
    mez("10:00:00", "10:00:03")
    expect(say("10:00:27", "Your Mesmerize spell has worn off of a gnoll.")).toBeNull()
    expect(rows("10:00:27")).toEqual([])
    expect(learned).toEqual([["Mesmerize", null, 24]])
  })

  it("learns nothing from a break", () => {
    mez("10:00:00", "10:00:03")
    say("10:00:10", "Your Mesmerize spell has worn off of a gnoll.")
    expect(learned).toEqual([])
  })

  it("keeps the refresh when the log wears off the copy it replaced", () => {
    mez("10:00:00", "10:00:03")
    mez("10:00:09", "10:00:12")
    expect(say("10:00:12", "Your Mesmerize spell has worn off of a gnoll.")).toBeNull()
    expect(rows("10:00:12")).toEqual(["a gnoll|Mesmerize|24"])
  })

  it("learns a slow's real length even when the estimate was far too long", () => {
    const high = new DebuffTracker(catalog, (spell) => ({ seconds: spell.seconds * 2.6, estimated: true }), (name, rank, seconds) => learned.push([name, rank, seconds]))
    const feed = (time: string, body: string) => high.note(parseLine(`[Tue Dec 22 ${time} 2026] ${body}`), body, at(time))
    feed("10:00:00", "You begin casting Languid Pace X.")
    feed("10:00:02", "a gnoll slows down.")
    feed("10:07:02", "Your Languid Pace spell has worn off of a gnoll.")
    expect(learned).toEqual([["Languid Pace", 10, 420]])
  })

  it("breaks on an awakened line and names who did it", () => {
    mez("10:00:00", "10:00:03")
    expect(say("10:00:06", "a gnoll has been awakened by Vectron.")).toMatchObject({ kind: "mez", target: "a gnoll", by: "Vectron" })
    expect(say("10:00:06", "Your Mesmerize spell has worn off of a gnoll.")).toBeNull()
  })

  it("drops an overwritten debuff but not the refresh that overwrote it", () => {
    say("10:00:00", "You begin casting Languid Pace.")
    say("10:00:02", "a gnoll slows down.")
    say("10:00:30", "You begin casting Languid Pace.")
    say("10:00:32", "a gnoll slows down.")
    say("10:00:32", "Your Languid Pace spell on a gnoll has been overwritten.")
    expect(rows("10:00:32")).toEqual(["a gnoll|Languid Pace|210"])
    say("10:01:00", "Your Languid Pace spell on a gnoll has been overwritten.")
    expect(rows("10:01:00")).toEqual([])
  })

  it("matches mob names whatever the capital letter", () => {
    mez("10:00:00", "10:00:03", "A gnoll")
    say("10:00:05", "A gnoll has been slain by Vectron!")
    expect(rows("10:00:05")).toEqual([])
  })

  it("does not bring a dead mob's DoT back from its last tick", () => {
    say("10:00:00", "You begin casting Odium.")
    say("10:00:03", "a gnoll staggers under a dark curse.")
    say("10:00:09", "You have slain a gnoll!")
    say("10:00:09", "a gnoll has taken 300 damage from your Odium.")
    expect(rows("10:00:09")).toEqual([])
  })

  it("keeps the original start when a same-named mob is still ticking after a death", () => {
    say("10:00:00", "You begin casting Odium.")
    say("10:00:03", "a gnoll staggers under a dark curse.")
    say("10:00:09", "You have slain a gnoll!")
    say("10:00:15", "a gnoll has taken 300 damage from your Odium.")
    expect(rows("10:00:15")).toEqual(["a gnoll|Odium|18"])
  })

  it("hides a timer that ran out without a wear-off line", () => {
    mez("10:00:00", "10:00:03")
    expect(tracker.view(at("10:00:30"), 20)[0].timers[0]).toMatchObject({ remaining: 0, overdue: true })
    expect(rows("10:01:30")).toEqual([])
  })
})

describe("wear-off warnings", () => {
  it("scales the warning to short debuffs", () => {
    expect(debuffWarnAt(24, 20)).toBe(6)
    expect(debuffWarnAt(210, 20)).toBe(20)
    expect(debuffWarnAt(6, 20)).toBe(3)
  })

  it("warns once per landing, again after a refresh, and never after expiry", () => {
    say("10:00:00", "You begin casting Mesmerize.")
    say("10:00:03", "a gnoll has been mesmerized.")
    expect(tracker.due(at("10:00:15"), 20)).toEqual([])
    expect(tracker.due(at("10:00:22"), 20)).toMatchObject([{ phase: "warn", kind: "mez", target: "a gnoll", seconds: 5 }])
    expect(tracker.due(at("10:00:23"), 20)).toEqual([])
    say("10:00:22", "You begin casting Mesmerize.")
    say("10:00:25", "a gnoll has been mesmerized.")
    expect(tracker.due(at("10:01:25"), 20)).toEqual([])
    expect(tracker.due(at("10:00:45"), 20)).toHaveLength(1)
  })
})
