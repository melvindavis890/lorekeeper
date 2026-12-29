import { describe, expect, it } from "vitest"
import { CHARM_PATTERNS, charmBreakFromWorn, matchCharm, onCharmBreak, type CharmPattern } from "../src/shared/charm"
import { Session } from "../src/shared/fold"
import { parseLine, parseLog } from "../src/shared/parse"

const stamp = (body: string, clock = "12:00:01") => `[Wed Dec 16 ${clock} 2026] ${body}`

function play(lines: string[]) {
  const session = new Session("Rahh", [])
  session.ingest(parseLog(lines.join("\n")))
  return session
}

describe("charm patterns", () => {
  it("keeps the wording configurable and unverified", () => {
    expect(CHARM_PATTERNS.length).toBeGreaterThan(3)
    expect(CHARM_PATTERNS.every((pattern) => /unverified/i.test(pattern.note))).toBe(true)
    const custom: CharmPattern[] = [{
      id: "mesmerize",
      kind: "charm",
      note: "Unverified stand-in for a test.",
      re: /^You mesmerize (.+)\.$/,
      nameGroup: 1
    }]
    expect(matchCharm("You mesmerize a bat.", custom)).toMatchObject({ kind: "charm", name: "a bat", id: "mesmerize" })
    expect(matchCharm("You mesmerize a bat.", [])).toBeNull()
  })

  it("reads classic charm and break lines", () => {
    expect(parseLine(stamp("You have charmed a goblin."))).toMatchObject({ kind: "charm", name: "a goblin" })
    expect(parseLine(stamp("a goblin has been charmed."))).toMatchObject({ kind: "charm", name: "a goblin" })
    expect(parseLine(stamp("a goblin is no longer charmed."))).toMatchObject({ kind: "charmBreak", name: "a goblin" })
    expect(parseLine(stamp("a goblin snaps out of the charm."))).toMatchObject({ kind: "charmBreak", name: "a goblin" })
    expect(parseLine(stamp("Your charm spell has worn off."))).toMatchObject({ kind: "worn", spell: "charm" })
    expect(charmBreakFromWorn("charm", "a goblin")).toEqual({ name: "a goblin" })
    expect(charmBreakFromWorn("Greater Healing")).toBeNull()
    expect(charmBreakFromWorn("Solon's Bewitching Bravura", "a goblin")).toEqual({ name: "a goblin" })
    expect(charmBreakFromWorn("Solon`s Bewitching Bravura", "a goblin")).toEqual({ name: "a goblin" })
  })
})

describe("charmed pets", () => {
  it("counts charm damage for the owner, stops on the break, and drops the enemy target", () => {
    const breaks: string[] = []
    const stop = onCharmBreak((ev) => breaks.push(ev.name || ""))
    const session = play([
      stamp("You slash a goblin for 100 points of damage.", "12:00:01"),
      stamp("You have charmed a goblin.", "12:00:02"),
      stamp("a goblin slashes a rat for 40 points of damage.", "12:00:03"),
      stamp("You slash a rat for 10 points of damage.", "12:00:04"),
      stamp("a goblin snaps out of the charm.", "12:00:05"),
      stamp("a goblin slashes a rat for 99 points of damage.", "12:00:06"),
      stamp("You slash a goblin for 15 points of damage.", "12:00:07")
    ])
    stop()
    const detail = session.detail("session")
    const fight = session.detail(1)
    const you = detail.actors.find((actor) => actor.you)
    expect(detail.damage).toBe(165)
    expect(you?.damage).toBe(165)
    expect(you?.pets.map((pet) => pet.name)).toEqual([])
    expect(fight.actors.find((actor) => actor.you)?.pets.map((pet) => pet.name)).toEqual(["a goblin"])
    expect(fight.actors.find((actor) => actor.you)?.pets[0]?.damage).toBe(40)
    expect(detail.targets.map((target) => target.name).sort()).toEqual(["a goblin", "a rat"])
    expect(session.charmBreaks.map((row) => row.name)).toEqual(["a goblin"])
    expect(breaks).toEqual(["a goblin"])
  })

  it("stops on the worn-off line and does not keep counting after a zone", () => {
    const session = play([
      stamp("You have entered West Karana.", "12:00:00"),
      stamp("You have charmed a bat.", "12:00:01"),
      stamp("a bat slashes a rat for 5 points of damage.", "12:00:02"),
      stamp("Your charm spell has worn off.", "12:00:03"),
      stamp("a bat slashes a rat for 8 points of damage.", "12:00:04"),
      stamp("You have entered East Karana.", "12:00:20"),
      stamp("You have charmed a wolf.", "12:00:21"),
      stamp("a wolf slashes a bear for 6 points of damage.", "12:00:22"),
      stamp("You have entered North Karana.", "12:00:40"),
      stamp("a wolf slashes a bear for 30 points of damage.", "12:00:41")
    ])
    expect(session.detail("session").damage).toBe(11)
    expect(session.detail("zone").damage).toBe(0)
    expect(session.charmBreaks).toHaveLength(1)
    expect(session.charmBreaks[0]?.raw).toContain("Your charm spell has worn off.")
  })

  it("ends the charm on a break so a later same-name mob is an enemy target", () => {
    const session = play([
      stamp("a goblin has been charmed.", "12:00:01"),
      stamp("a goblin slashes a rat for 40 points of damage.", "12:00:02"),
      stamp("a goblin is no longer charmed.", "12:00:03"),
      stamp("You slash a goblin for 25 points of damage.", "12:00:20"),
      stamp("a goblin slashes YOU for 8 points of damage.", "12:00:21")
    ])
    expect(session.detail("session").actors.find((actor) => actor.you)?.pets.map((pet) => pet.name) ?? []).toEqual([])
    expect(session.detail("zone").actors.find((actor) => actor.you)?.pets.map((pet) => pet.name) ?? []).toEqual([])
    const later = session.fightSummaries().at(-1)!
    expect(later.label).toBe("a goblin")
    expect(session.detail(later.id).targets.map((target) => target.name)).toEqual(["a goblin"])
    expect(session.detail("session").damage).toBe(65)
  })

  it("ends the charm on a zone line so the same name can be fought later", () => {
    const session = play([
      stamp("You have entered The Ruins of Sebilis.", "12:00:00"),
      stamp("froglok jin shaman has been charmed.", "12:00:01"),
      stamp("froglok jin shaman slashes a rat for 40 points of damage.", "12:00:02"),
      stamp("You have entered East Commonlands.", "12:10:00"),
      stamp("You slash froglok jin shaman for 100 points of damage.", "12:10:11"),
      stamp("froglok jin shaman slashes YOU for 20 points of damage.", "12:10:12")
    ])
    expect(session.detail("session").actors.find((actor) => actor.you)?.pets.map((pet) => pet.name) ?? []).toEqual([])
    expect(session.fightSummaries().at(-1)?.label).toBe("froglok jin shaman")
    expect(session.detail("session").damage).toBe(140)
  })

  it("ends the charm on login so the same name can be fought later", () => {
    const session = play([
      stamp("a bat has been charmed.", "12:00:01"),
      stamp("a bat slashes a rat for 12 points of damage.", "12:00:02"),
      stamp("Welcome to EverQuest Legends!", "12:05:00"),
      stamp("You slash a bat for 50 points of damage.", "12:05:10"),
      stamp("a bat slashes YOU for 6 points of damage.", "12:05:11")
    ])
    expect(session.detail("session").actors.find((actor) => actor.you)?.pets.map((pet) => pet.name) ?? []).toEqual([])
    expect(session.fightSummaries().at(-1)?.label).toBe("a bat")
    expect(session.detail("session").damage).toBe(62)
  })

  it("ends the charm on player death so the same name can be fought later", () => {
    const session = play([
      stamp("a wolf has been charmed.", "12:00:01"),
      stamp("a wolf slashes a rat for 9 points of damage.", "12:00:02"),
      stamp("You have been slain by a wolf!", "12:00:10"),
      stamp("You slash a wolf for 30 points of damage.", "12:00:20"),
      stamp("a wolf slashes YOU for 5 points of damage.", "12:00:21")
    ])
    expect(session.detail("session").actors.find((actor) => actor.you)?.pets.map((pet) => pet.name) ?? []).toEqual([])
    expect(session.fightSummaries().at(-1)?.label).toBe("a wolf")
    expect(session.detail("session").damage).toBe(39)
  })

  it("ends the charm when the charmed mob itself dies", () => {
    const session = play([
      stamp("You have entered The Ruins of Sebilis.", "12:00:00"),
      stamp("froglok jin shaman has been charmed.", "12:00:01"),
      stamp("froglok jin shaman slashes a froglok dar knight for 40 points of damage.", "12:00:02"),
      stamp("froglok jin shaman has been slain by a froglok dar knight!", "12:00:08"),
      stamp("You slash froglok jin shaman for 70 points of damage.", "12:00:20"),
      stamp("froglok jin shaman slashes YOU for 11 points of damage.", "12:00:21")
    ])
    const sessionDetail = session.detail("session")
    const zone = session.detail("zone")
    expect(sessionDetail.actors.find((actor) => actor.you)?.pets.map((pet) => pet.name) ?? []).toEqual([])
    expect(zone.actors.find((actor) => actor.you)?.pets.map((pet) => pet.name) ?? []).toEqual([])
    expect(session.fightSummaries().at(-1)?.label).toBe("froglok jin shaman")
    expect(session.detail(session.fightSummaries().at(-1)!.id).targets.map((target) => target.name)).toEqual(["froglok jin shaman"])
    expect(sessionDetail.damage).toBe(110)
    expect(sessionDetail.actors.find((actor) => actor.name === "froglok jin shaman")?.role).toBe("npc")
  })

  it("ends the charm after a 30-minute gap so the same name can be fought later", () => {
    const session = play([
      "[Wed Dec 16 12:00:01 2026] a bear has been charmed.",
      "[Wed Dec 16 12:00:02 2026] a bear slashes a rat for 14 points of damage.",
      "[Wed Dec 16 12:31:00 2026] You slash a bear for 45 points of damage.",
      "[Wed Dec 16 12:31:01 2026] a bear slashes YOU for 7 points of damage."
    ])
    expect(session.detail("session").actors.find((actor) => actor.you)?.pets.map((pet) => pet.name) ?? []).toEqual([])
    expect(session.detail("zone").actors.find((actor) => actor.you)?.pets.map((pet) => pet.name) ?? []).toEqual([])
    expect(session.fightSummaries().at(-1)?.label).toBe("a bear")
    expect(session.detail("session").damage).toBe(59)
  })

  it("hides expired charms from Zone overall Show pets after a break in the same zone", () => {
    const session = play([
      stamp("You have entered The Ruins of Sebilis.", "12:00:00"),
      stamp("froglok dar knight has been charmed.", "12:00:01"),
      stamp("froglok dar knight slashes a rat for 18 points of damage.", "12:00:02"),
      stamp("froglok dar knight is no longer charmed.", "12:00:03"),
      stamp("You slash a rat for 10 points of damage.", "12:00:04")
    ])
    const zone = session.detail("zone")
    const fight = session.detail(1)
    expect(zone.actors.find((actor) => actor.you)?.damage).toBe(28)
    expect(zone.actors.find((actor) => actor.you)?.pets.map((pet) => pet.name) ?? []).toEqual([])
    expect(fight.actors.find((actor) => actor.you)?.pets.map((pet) => pet.name)).toEqual(["froglok dar knight"])
  })
})
