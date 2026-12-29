import { describe, expect, it } from "vitest"
import { Session } from "../src/shared/fold"
import { parseLog } from "../src/shared/parse"

const stamp = (body: string, clock: string) => `[Sat Jan 02 ${clock} 2027] ${body}`
function play(lines: string[]) {
  const session = new Session("Tessa", [])
  session.ingest(parseLog(lines.join("\n")))
  return session
}

describe("totals on long and old logs", () => {
  it("keeps damage a pet did before anything named it, live or as history", () => {
    const lines = [
      stamp("Gabann slashes a rat for 50 points of damage.", "12:00:00"),
      stamp("You slash a rat for 5 points of damage.", "12:00:01"),
      stamp("Gabann told you, 'Attacking a rat Master.'", "12:01:00"),
      stamp("Gabann slashes a rat for 50 points of damage.", "12:01:01")
    ]
    const older = new Session("Tessa", [])
    older.useCompact()
    older.ingest(parseLog(lines.join("\n")))
    expect(older.exportHistory().damage).toBe(105)
    expect(play(lines).detail("session").damage).toBe(105)
  })

  it.each([false, true])("keeps the clock of fights past the 4,000 summary cap (history %s)", (compact) => {
    const session = new Session("Tessa", [])
    if (compact) session.useCompact()
    const total = 5000
    const t0 = new Date(2027, 0, 2).getTime()
    for (let i = 0; i < total; i++) {
      const t = t0 + i * 20000
      const hit = { stamp: "", raw: "", kind: "damage" as const, source: "You", target: "a rat", lane: "melee" as const, ability: "Slash", crit: false, tags: [], amount: 30 }
      session.apply({ ...hit, t })
      session.apply({ ...hit, t: t + 2000 })
      session.apply({ t: t + 2000, stamp: "", raw: "", kind: "death", victim: "a rat", killer: "You" })
    }
    let read = session
    if (compact) {
      read = new Session("Tessa", [])
      read.absorbHistory(session.exportHistory())
    }
    const listed = read.fightSummaries()
    expect(listed.length).toBeLessThan(total)
    const ms = listed.reduce((sum, fight) => sum + fight.duration, read.droppedFightMs)
    expect(ms).toBe(total * 2000)
    expect(read.detail("session").damage / (ms / 1000)).toBe(30)
  })
})
