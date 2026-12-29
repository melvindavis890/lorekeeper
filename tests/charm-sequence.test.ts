import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { Session } from "../src/shared/fold"
import { parseLog } from "../src/shared/parse"

// A made-up log in the order a Legends bard charm writes its lines. Every name and number is invented.
const text = readFileSync(path.join(__dirname, "..", "fixtures", "charm-sequence.log"), "utf8").replace(/\r\n/g, "\n")
const stamp = (body: string, clock: string) => `[Sat Jan 02 ${clock} 2027] ${body}`
const you = (session: Session, id: number | "session" | "zone") => session.detail(id).actors.find((actor) => actor.you)
const pets = (session: Session, id: number | "session" | "zone") => you(session, id)?.pets.map((pet) => `${pet.name}:${pet.damage}`) ?? []

function play(lines: string[]) {
  const session = new Session("Tessa", [])
  session.ingest(parseLog(lines.join("\n")))
  return session
}

describe.each([["LF", text], ["CRLF", text.replace(/\n/g, "\r\n")]])("a charm announced only by its attack tell (%s)", (ending, log) => {
  const all = log.split(/\r?\n/).filter((line) => line.trim())
  const until = (clock: string) => {
    const session = new Session("Tessa", [])
    session.ingest(parseLog(all.filter((line) => line.slice(12, 20) <= clock).join(ending === "CRLF" ? "\r\n" : "\n")))
    return session
  }

  it("never credits what that name did before the charm", () => {
    const before = until("10:01:01").detail("session")
    const after = until("10:01:04").detail("session")
    expect(before.damage).toBe(350)
    expect(after.damage).toBe(350)
    expect(after.incoming).toBe(before.incoming)
  })

  it("counts the charm while it lasts and an enemy of the same name as an enemy", () => {
    const session = until("10:01:26")
    // 350 before, then 60 + 90, 25 + 300, and 15. The 11 that hit you is another dar knight.
    expect(session.detail("session").damage).toBe(840)
    expect(pets(session, "session")).toEqual(["Gabann:100", "Froglok dar knight:100"])
  })

  it("is an enemy again once Solon's Bewitching Bravura wears off", () => {
    const session = until("10:02:32")
    const detail = session.detail("session")
    expect(detail.damage).toBe(840 + 400 + 500)
    expect(detail.incoming).toBe(70 + 30 + 40 + 11 + 80 + 90)
    expect(pets(session, "session")).toEqual(["Gabann:100"])
    expect(session.yourPetTellNames()).toEqual(["gabann"])
    const last = session.fightSummaries().at(-1)!
    expect(last).toMatchObject({ label: "froglok dar knight", damage: 500, incoming: 90, kills: 1 })
    expect(session.charmBreaks.map((row) => row.name)).toEqual(["froglok dar knight"])
  })

  it("gives the same total when read as older history", () => {
    const older = new Session("Tessa", [])
    older.useCompact()
    older.ingest(parseLog(log))
    const live = new Session("Tessa", [])
    live.absorbHistory(older.exportHistory())
    expect(live.detail("session").damage).toBe(1740)
    expect(live.yourPetTellNames()).toEqual(["gabann"])
  })
})

describe("ending a charm that only told you it was attacking", () => {
  const start = [
    stamp("You have entered The Ruins of Sebilis.", "11:00:00"),
    stamp("Imperial Crypt Guardian told you, 'Attacking a rat Master.'", "11:00:01"),
    stamp("Imperial Crypt Guardian slashes a rat for 10 points of damage.", "11:00:02")
  ]
  const enemy = [
    stamp("Imperial Crypt Guardian slashes YOU for 33 points of damage.", "11:40:01"),
    stamp("You slash Imperial Crypt Guardian for 200 points of damage.", "11:40:02")
  ]
  it.each([
    ["zone", stamp("You have entered East Commonlands.", "11:20:00")],
    ["login", stamp("Welcome to EverQuest Legends!", "11:20:00")],
    ["your death", stamp("You have been slain by a rat!", "11:20:00")],
    ["its own death", stamp("Imperial Crypt Guardian has been slain by a rat!", "11:00:05")],
    ["half an hour of silence", ""]
  ])("%s", (_name, end) => {
    const session = play([...start, ...(end ? [end] : []), ...enemy])
    const detail = session.detail("session")
    expect(detail.damage).toBe(210)
    expect(detail.incoming).toBe(33)
    expect(pets(session, "session")).toEqual([])
    expect(session.fightSummaries().at(-1)).toMatchObject({ label: "Imperial Crypt Guardian", damage: 200 })
  })

  it("treats a leader line from a mob the same way", () => {
    const session = play([
      stamp("Froglok bok knight says, 'My leader is Tessa.'", "11:00:01"),
      stamp("Froglok bok knight slashes a rat for 10 points of damage.", "11:00:02"),
      stamp("You have entered East Commonlands.", "11:00:10"),
      stamp("Froglok bok knight slashes YOU for 33 points of damage.", "11:00:20")
    ])
    expect(session.detail("session")).toMatchObject({ damage: 10, incoming: 33 })
  })

  it("keeps a summoned pet through a zone", () => {
    const session = play([
      stamp("Gabann told you, 'Attacking a rat Master.'", "11:00:01"),
      stamp("You have entered East Commonlands.", "11:00:10"),
      stamp("Gabann slashes a rat for 44 points of damage.", "11:00:20")
    ])
    expect(session.detail("session").damage).toBe(44)
  })
})
