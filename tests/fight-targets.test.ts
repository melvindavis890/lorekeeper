import { describe, expect, it } from "vitest"
import { Session } from "../src/shared/fold"
import { parseLog } from "../src/shared/parse"

const stamp = (body: string, clock: string) => `[Sat Jan 02 ${clock} 2027] ${body}`
function play(lines: string[]) {
  const session = new Session("Tessa", [])
  session.ingest(parseLog(lines.join("\n")))
  return session
}

describe("targets that cannot end a fight", () => {
  it("does not let a mob's vanished pet join two pulls", () => {
    const fights = play([
      stamp("You slash a swamp hag for 100 points of damage.", "12:00:00"),
      stamp("You slash a swamp hag pet for 5 points of damage.", "12:00:02"),
      stamp("You have slain a swamp hag!", "12:00:04"),
      stamp("You slash a swamp hag pet for 5 points of damage.", "12:00:05"),
      stamp("You slash a cave bat for 100 points of damage.", "12:00:09"),
      stamp("You have slain a cave bat!", "12:00:12")
    ]).fightSummaries()
    expect(fights.map((fight) => [fight.label, fight.damage])).toEqual([["a swamp hag", 110], ["a cave bat", 100]])
  })

  it("does not let another player hold a fight open", () => {
    const fights = play([
      stamp("Mira has joined the group.", "11:59:00"),
      stamp("You slash a rat for 100 points of damage.", "12:00:00"),
      stamp("You hit Mira for 5 points of magic damage by Word of Pain.", "12:00:01"),
      stamp("You have slain a rat!", "12:00:04"),
      stamp("You slash a bat for 100 points of damage.", "12:00:09")
    ]).fightSummaries()
    expect(fights).toHaveLength(2)
  })

  it("lets go of a mob nobody has touched for a while", () => {
    const lines = [
      stamp("You slash a rat for 100 points of damage.", "12:00:00"),
      stamp("You slash a bat for 100 points of damage.", "12:00:01"),
      ...["12:00:12", "12:00:23", "12:00:34", "12:00:45", "12:00:56", "12:01:05"].map((clock) => stamp("You slash a bat for 100 points of damage.", clock)),
      stamp("You have slain a bat!", "12:01:06"),
      stamp("You slash a wolf for 100 points of damage.", "12:01:08")
    ]
    expect(play(lines).fightSummaries()).toHaveLength(2)
    // The rat is still biting, so it is the same fight.
    const biting = [...lines.slice(0, 6), stamp("a rat bites YOU for 3 points of damage.", "12:00:50"), ...lines.slice(6)]
    expect(play(biting).fightSummaries()).toHaveLength(1)
  })

  it("keeps an add you held for most of a minute in the fight", () => {
    const fights = play([
      stamp("You slash a rat for 100 points of damage.", "12:00:00"),
      ...["12:00:01", "12:00:12", "12:00:23", "12:00:34", "12:00:45"].map((clock) => stamp("You slash a bat for 100 points of damage.", clock)),
      stamp("You have slain a bat!", "12:00:46"),
      stamp("You slash a rat for 100 points of damage.", "12:00:50")
    ]).fightSummaries()
    expect(fights.map((fight) => fight.damage)).toEqual([700])
  })

  it.each(["You slash a swamp hag pet for 5 points of damage.", "a swamp hag pet slashes YOU for 5 points of damage."])("finishes a dead mob's pet in the same fight: %s", (swing) => {
    const fights = play([
      stamp("You slash a swamp hag for 100 points of damage.", "12:00:00"),
      stamp("You slash a swamp hag pet for 5 points of damage.", "12:00:02"),
      stamp("You have slain a swamp hag!", "12:00:04"),
      stamp(swing, "12:00:05")
    ]).fightSummaries()
    expect(fights).toHaveLength(1)
  })

  it("does not stretch your fight with another player's next kill", () => {
    const [fight] = play([
      stamp("You slash a rat for 100 points of damage.", "12:00:00"),
      stamp("You have slain a rat!", "12:00:04"),
      stamp("Mira slashes a rat for 100 points of damage.", "12:00:09"),
      stamp("Mira slashes a rat for 100 points of damage.", "12:00:14")
    ]).fightSummaries()
    expect(fight.duration).toBe(1000)
  })
})
