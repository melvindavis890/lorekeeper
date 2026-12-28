import { describe, expect, it } from "vitest"
import { Session } from "../src/shared/fold"
import { parseLine, parseLog } from "../src/shared/parse"

const stamp = (body: string, clock: string) => `[Wed Dec 16 ${clock} 2026] ${body}`
const lf = (text: string) => text.replace(/\r\n/g, "\n")
const crlf = (text: string) => lf(text).replace(/\n/g, "\r\n")

function play(lines: string[], ending: (text: string) => string = lf) {
  const session = new Session("Rahh", [])
  session.ingest(parseLog(ending(lines.join("\n"))))
  return session
}

describe("fight boundaries and DPS", () => {
  it("reads a player death line so charms and the open fight can end", () => {
    expect(parseLine(stamp("You have been slain by a froglok dar knight!", "12:00:01"))).toMatchObject({
      kind: "death",
      victim: "You",
      killer: "a froglok dar knight"
    })
    expect(parseLine(stamp("You have been slain!", "12:00:02"))).toMatchObject({
      kind: "death",
      victim: "You",
      killer: ""
    })
  })

  it("does not let post-death HoT ticks stretch a 30s fight into minutes", () => {
    const lines = [
      stamp("You slash a froglok krup knight for 10000 points of damage.", "12:00:00"),
      stamp("You slash a froglok krup knight for 10000 points of damage.", "12:00:05"),
      stamp("You slash a froglok krup knight for 10000 points of damage.", "12:00:10"),
      stamp("You slash a froglok krup knight for 10000 points of damage.", "12:00:15"),
      stamp("You slash a froglok krup knight for 10000 points of damage.", "12:00:20"),
      stamp("You slash a froglok krup knight for 10000 points of damage.", "12:00:25"),
      stamp("You slash a froglok krup knight for 10000 points of damage.", "12:00:30"),
      stamp("You have slain a froglok krup knight!", "12:00:31"),
      stamp("You healed You over time for 80 hit points by Chloroplast.", "12:00:36"),
      stamp("You healed You over time for 80 hit points by Chloroplast.", "12:00:42"),
      stamp("You healed You over time for 80 hit points by Chloroplast.", "12:00:48"),
      stamp("You healed You over time for 80 hit points by Chloroplast.", "12:00:54"),
      stamp("You healed You over time for 80 hit points by Chloroplast.", "12:01:00"),
      stamp("You healed You over time for 80 hit points by Chloroplast.", "12:02:00"),
      stamp("You healed You over time for 80 hit points by Chloroplast.", "12:03:00"),
      stamp("You healed You over time for 80 hit points by Chloroplast.", "12:04:00"),
      stamp("You healed You over time for 80 hit points by Chloroplast.", "12:04:30")
    ]
    const session = play(lines)
    const fights = session.fightSummaries()
    expect(fights).toHaveLength(1)
    expect(fights[0]).toMatchObject({ damage: 70000, duration: 30000 })
    expect(fights[0].dps).toBeCloseTo(70000 / 30)
    expect(session.detail(1).healing).toBe(0)
    expect(parseLog(crlf(lines.join("\n")))).toEqual(parseLog(lf(lines.join("\n"))))
  })

  it("starts a new fight when the next pull has the same name", () => {
    const session = play([
      stamp("You slash a froglok krup knight for 1000 points of damage.", "12:00:00"),
      stamp("You slash a froglok krup knight for 1000 points of damage.", "12:00:05"),
      stamp("You have slain a froglok krup knight!", "12:00:06"),
      stamp("You slash a froglok krup knight for 500 points of damage.", "12:00:10"),
      stamp("You have slain a froglok krup knight!", "12:00:14")
    ])
    const fights = session.fightSummaries()
    expect(fights).toHaveLength(2)
    expect(fights[0]).toMatchObject({ damage: 2000, duration: 5000, label: "a froglok krup knight" })
    expect(fights[1]).toMatchObject({ damage: 500, duration: 1000, label: "a froglok krup knight" })
    expect(session.openFightId()).toBe(2)
  })

  it("starts a new fight when a same-name mob hits you after the last pull dies", () => {
    const lines = [
      stamp("You slash a froglok krup knight for 1000 points of damage.", "12:00:00"),
      stamp("a froglok krup knight slashes YOU for 20 points of damage.", "12:00:01"),
      stamp("You have slain a froglok krup knight!", "12:00:04"),
      stamp("a froglok krup knight slashes YOU for 18 points of damage.", "12:00:08"),
      stamp("You slash a froglok krup knight for 500 points of damage.", "12:00:09"),
      stamp("You have slain a froglok krup knight!", "12:00:12")
    ]
    const session = play(lines)
    const fights = session.fightSummaries()
    expect(fights).toHaveLength(2)
    expect(fights[0]).toMatchObject({ damage: 1000, label: "a froglok krup knight" })
    expect(fights[1]).toMatchObject({ damage: 500, label: "a froglok krup knight" })
    expect(session.detail(1).healing).toBe(0)
    expect(parseLog(crlf(lines.join("\n")))).toEqual(parseLog(lf(lines.join("\n"))))
  })

  it("starts a new fight when a same-name mob hits your pet after the last pull dies", () => {
    const session = play([
      stamp("Labn says, 'My leader is Rahh.'", "12:00:00"),
      stamp("You slash a froglok krup knight for 1000 points of damage.", "12:00:01"),
      stamp("You have slain a froglok krup knight!", "12:00:04"),
      stamp("a froglok krup knight slashes Labn for 18 points of damage.", "12:00:08"),
      stamp("You slash a froglok krup knight for 500 points of damage.", "12:00:09"),
      stamp("You healed You for 40 hit points by Light Healing.", "12:00:10"),
      stamp("You have slain a froglok krup knight!", "12:00:12")
    ])
    const fights = session.fightSummaries()
    expect(fights).toHaveLength(2)
    expect(fights[0]).toMatchObject({ damage: 1000, label: "a froglok krup knight" })
    expect(session.detail(1).healing).toBe(0)
    expect(fights[1]).toMatchObject({ damage: 500, label: "a froglok krup knight" })
    expect(session.detail(2).healing).toBe(40)
  })

  it("does not let HoTs bridge the quiet gap into the next same-name pull", () => {
    const session = play([
      stamp("You slash a froglok krup knight for 1000 points of damage.", "12:00:00"),
      stamp("You have slain a froglok krup knight!", "12:00:04"),
      stamp("You healed You over time for 40 hit points by Chloroplast.", "12:00:10"),
      stamp("You healed You over time for 40 hit points by Chloroplast.", "12:00:16"),
      stamp("You slash a froglok krup knight for 800 points of damage.", "12:00:18")
    ])
    const fights = session.fightSummaries()
    expect(fights).toHaveLength(2)
    expect(fights[0].damage).toBe(1000)
    expect(fights[0].duration).toBe(1000)
    expect(fights[1]).toMatchObject({ damage: 800, label: "a froglok krup knight" })
  })

  it("keeps one fight when two same-name mobs are up and the survivor hits first", () => {
    const session = play([
      stamp("Labn says, 'My leader is Rahh.'", "12:00:00"),
      stamp("You slash a froglok krup knight for 400 points of damage.", "12:00:01"),
      stamp("a froglok krup knight slashes YOU for 20 points of damage.", "12:00:02"),
      stamp("a froglok krup knight slashes Labn for 16 points of damage.", "12:00:02"),
      stamp("You slash a froglok krup knight for 400 points of damage.", "12:00:03"),
      stamp("You have slain a froglok krup knight!", "12:00:04"),
      stamp("a froglok krup knight slashes YOU for 18 points of damage.", "12:00:05"),
      stamp("You slash a froglok krup knight for 350 points of damage.", "12:00:06"),
      stamp("You have slain a froglok krup knight!", "12:00:08")
    ])
    const fights = session.fightSummaries()
    expect(fights).toHaveLength(1)
    expect(fights[0]).toMatchObject({ damage: 1150, label: "a froglok krup knight", kills: 2 })
  })

  it("keeps one fight when your side hits the surviving same-name mob first", () => {
    const session = play([
      stamp("Labn says, 'My leader is Rahh.'", "12:00:00"),
      stamp("You slash a froglok krup knight for 400 points of damage.", "12:00:01"),
      stamp("a froglok krup knight slashes YOU for 20 points of damage.", "12:00:02"),
      stamp("a froglok krup knight slashes Labn for 16 points of damage.", "12:00:02"),
      stamp("You have slain a froglok krup knight!", "12:00:03"),
      stamp("You slash a froglok krup knight for 350 points of damage.", "12:00:04"),
      stamp("You have slain a froglok krup knight!", "12:00:07")
    ])
    const fights = session.fightSummaries()
    expect(fights).toHaveLength(1)
    expect(fights[0]).toMatchObject({ damage: 750, label: "a froglok krup knight", kills: 2 })
  })

  it("keeps one fight when your side misses the surviving same-name mob first", () => {
    const session = play([
      stamp("Labn says, 'My leader is Rahh.'", "12:00:00"),
      stamp("You slash a froglok krup knight for 400 points of damage.", "12:00:01"),
      stamp("a froglok krup knight slashes YOU for 20 points of damage.", "12:00:02"),
      stamp("a froglok krup knight slashes Labn for 16 points of damage.", "12:00:02"),
      stamp("You have slain a froglok krup knight!", "12:00:03"),
      stamp("You try to slash a froglok krup knight, but a froglok krup knight dodges!", "12:00:04"),
      stamp("You slash a froglok krup knight for 350 points of damage.", "12:00:05"),
      stamp("You have slain a froglok krup knight!", "12:00:08")
    ])
    const fights = session.fightSummaries()
    expect(fights).toHaveLength(1)
    expect(fights[0]).toMatchObject({ damage: 750, label: "a froglok krup knight", kills: 2 })
  })

  it("keeps one fight when the surviving same-name mob only misses", () => {
    const session = play([
      stamp("Labn says, 'My leader is Rahh.'", "12:00:00"),
      stamp("You slash a froglok krup knight for 400 points of damage.", "12:00:01"),
      stamp("a froglok krup knight slashes YOU for 20 points of damage.", "12:00:02"),
      stamp("a froglok krup knight slashes Labn for 16 points of damage.", "12:00:02"),
      stamp("You have slain a froglok krup knight!", "12:00:03"),
      stamp("a froglok krup knight tries to slash YOU, but YOU dodge!", "12:00:04"),
      stamp("You slash a froglok krup knight for 350 points of damage.", "12:00:05"),
      stamp("You have slain a froglok krup knight!", "12:00:08")
    ])
    const fights = session.fightSummaries()
    expect(fights).toHaveLength(1)
    expect(fights[0]).toMatchObject({ damage: 750, label: "a froglok krup knight", kills: 2 })
  })

  it("closes a fight whose only targets were skipped charmed names once the charm is over", () => {
    const session = play([
      stamp("a bat has been charmed.", "12:00:00"),
      stamp("a bat is no longer charmed.", "12:00:01"),
      stamp("You slash a bat for 100 points of damage.", "12:00:02"),
      stamp("You have slain a bat!", "12:00:04"),
      stamp("You slash a rat for 50 points of damage.", "12:00:08")
    ])
    const fights = session.fightSummaries()
    expect(fights).toHaveLength(2)
    expect(fights[0]).toMatchObject({ damage: 100, label: "a bat" })
    expect(fights[1]).toMatchObject({ damage: 50, label: "a rat" })
    expect(session.detail(1).targets.map((target) => target.name)).toEqual(["a bat"])
  })
})
