import { describe, expect, it } from "vitest"
import { Session } from "../src/shared/fold"
import { parseLog } from "../src/shared/parse"

function clock(fight: number, sec: number): string {
  const total = fight * 20 + sec
  const mm = String(Math.floor(total / 60)).padStart(2, "0")
  const ss = String(total % 60).padStart(2, "0")
  return `12:${mm}:${ss}`
}

/** Fifty two-arrow pulls, each long enough to list. Every line is invented. */
function fiftyFights(): string {
  const lines: string[] = []
  for (let i = 0; i < 50; i++) {
    lines.push(`[Tue Mar 02 ${clock(i, 0)} 2027] You shoot a straw man for 40 points of damage.`)
    lines.push(`[Tue Mar 02 ${clock(i, 4)} 2027] You shoot a straw man for 55 points of damage.`)
    lines.push(`[Tue Mar 02 ${clock(i, 5)} 2027] You have slain a straw man!`)
  }
  return lines.join("\n")
}

describe("pruned fight arrows", () => {
  it("counts 100 bow hits across 50 fights, and 98 after the oldest is deleted", () => {
    const session = new Session("Mira", [])
    session.ingest(parseLog(fiftyFights()))
    expect(session.fightSummaries()).toHaveLength(50)
    expect(session.detail("session").bow?.hits).toBe(100)
    const oldest = session.fightSummaries()[0]
    expect(oldest.id).toBeLessThan(0)
    expect(oldest.arrows).toBe(2)
    const left = session.sessionWithout([oldest.id]).bow
    expect(left?.hits).toBe(98)
    expect(left?.min).toBe(40)
    expect(left?.max).toBe(55)
  })
})
