import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { Session } from "../src/shared/fold"
import { parseLog } from "../src/shared/parse"

function play(file: string, character = "Rahh") {
  const session = new Session(character, [])
  session.ingest(parseLog(readFileSync(file, "utf8")))
  return session
}

describe("trimmed log fixtures", () => {
  it("keeps Field of Bone and ignores the bind-affinity line", () => {
    const session = play("fixtures/field-of-bone.log")
    expect(session.zone?.base).toBe("Kaesora")
    expect(session.zone?.difficulty).toBe("Refined")
    const detail = session.detail("session")
    expect(detail.damage).toBeGreaterThan(0)
    expect(detail.kills).toBeGreaterThan(0)
  })

  it("normalizes a refined raid and a solo instance", () => {
    const karnor = play("fixtures/karnors-refined.log")
    expect(karnor.zone?.base).toBe("Karnor's Castle")
    expect(karnor.zone?.difficulty).toBe("Refined")
    const sebilis = play("fixtures/sebilis-solo.log")
    expect(sebilis.zone?.base).toBe("The Ruins of Sebilis")
    expect(sebilis.zone?.scope).toBe("Solo")
    expect(sebilis.zone?.difficulty).toBe("Refined")
  })

  it("names Chottal and Dregzak from the sourced list", () => {
    const chottal = play("fixtures/chottal.log")
    const dregzak = play("fixtures/dregzak.log")
    expect(chottal.fightSummaries().some((f) => f.named === "Emperor Chottal")).toBe(true)
    expect(dregzak.fightSummaries().some((f) => f.named === "Soothsayer Dregzak")).toBe(true)
  })

  it("keeps Tail Rake as a special and Reaving Strike as an uncast hit", () => {
    const tail = play("fixtures/tail-rake.log")
    expect(tail.strikeSkill).toBe("Eagle Strike")
    const reave = play("fixtures/reaving-strike.log")
    const proc = reave.detail("session").procs.find((p) => p.name === "Reaving Strike")
    expect(proc?.count).toBe(2)
    expect(proc?.sourceType).toBe("unclassified")
  })
})
