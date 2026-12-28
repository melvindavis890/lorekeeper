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

  it("does not keep old charmed names as pets or skip them as targets after zone, login, or death", () => {
    const session = play([
      stamp("You have entered The Ruins of Sebilis.", "12:00:00"),
      stamp("froglok jin shaman has been charmed.", "12:00:01"),
      stamp("froglok dar knight has been charmed.", "12:00:02"),
      stamp("froglok krup knight has been charmed.", "12:00:03"),
      stamp("froglok jin shaman slashes a froglok krup knight for 40 points of damage.", "12:00:04"),
      stamp("You have entered East Commonlands.", "12:10:00"),
      stamp("Welcome to EverQuest Legends!", "18:00:00"),
      stamp("You have entered The Ruins of Sebilis.", "18:00:10"),
      stamp("You slash froglok jin shaman for 100 points of damage.", "18:00:11"),
      stamp("froglok jin shaman slashes YOU for 20 points of damage.", "18:00:12"),
      stamp("You have slain froglok jin shaman!", "18:00:20"),
      stamp("You have been slain by a froglok dar knight!", "18:00:40"),
      stamp("You slash froglok dar knight for 80 points of damage.", "18:00:50"),
      stamp("You have slain froglok dar knight!", "18:00:55"),
      stamp("You slash froglok krup knight for 70 points of damage.", "18:01:10")
    ])
    const sessionDetail = session.detail("session")
    const you = sessionDetail.actors.find((actor) => actor.you)
    expect(you?.pets.map((pet) => pet.name) ?? []).toEqual([])
    expect(sessionDetail.targets.map((target) => target.name)).toEqual(expect.arrayContaining([
      "froglok jin shaman",
      "froglok dar knight",
      "froglok krup knight"
    ]))
    const later = session.fightSummaries().filter((fight) => fight.damage >= 70)
    expect(later.map((fight) => fight.label)).toEqual([
      "froglok jin shaman",
      "froglok dar knight",
      "froglok krup knight"
    ])
    expect(session.detail(later[0].id).targets.map((target) => target.name)).toEqual(["froglok jin shaman"])
    expect(session.detail("session").damage).toBe(40 + 100 + 80 + 70)
  })
})
