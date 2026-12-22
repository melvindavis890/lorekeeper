import { describe, expect, it } from "vitest"
import { MANUAL_BUFF_PROCS, buildBuffProcIndex, interpretEvent } from "../src/shared/buffprocs"
import { PROC_RECENT_CAP, Session } from "../src/shared/fold"
import { parseLine } from "../src/shared/parse"

const puma = {
  name: "Spirit of the Puma",
  effects: "1: Procs Puma Maw (5× rate)",
  is_buff: true,
  buff: {
    effect_summary: "1: Procs Puma Maw (5× rate)",
    log_messages: { wears_off: "The spirit of the puma departs." }
  }
}
const index = buildBuffProcIndex([puma], MANUAL_BUFF_PROCS)

function play(lines: string[]): Session {
  const session = new Session("Rahh", [], index)
  for (const line of lines) {
    const ev = parseLine(line)
    if (ev) session.apply(interpretEvent(ev, index))
  }
  return session
}

const at = (sec: number, body: string) => `[Sun Dec 13 18:36:${String(sec).padStart(2, "0")} 2026] ${body}`

const opening = [
  at(0, "Xabeker told you, 'Attacking a leprous scarab Master.'"),
  at(1, "You begin casting Spirit of the Puma VII.")
]

describe("procs by owner", () => {
  it("keeps your procs and your pet's procs of the same name apart", () => {
    const session = play([
      ...opening,
      at(2, "You hit a leprous scarab for 181 points of prismatic damage by Puma Maw III."),
      at(3, "Xabeker hit a leprous scarab for 90 points of prismatic damage by Puma Maw III."),
      at(4, "Xabeker hit a leprous scarab for 95 points of prismatic damage by Puma Maw III.")
    ])
    const procs = session.detail("session").procs.filter((row) => row.name === "Puma Maw")
    const mine = procs.find((row) => row.ownerKind === "you")
    const pet = procs.find((row) => row.ownerKind === "pet")
    expect(mine).toMatchObject({ owner: "Rahh", count: 1, hits: 1, damage: 181, max: 181 })
    expect(pet).toMatchObject({ owner: "Xabeker", count: 2, hits: 2, damage: 185, max: 95 })
    expect(pet?.recent.map((hit) => hit.amount)).toEqual([90, 95])
    expect(pet?.recent[0]).toMatchObject({ target: "a leprous scarab", kind: "damage" })
  })

  it("counts a resist of a known proc as a fire that did no damage", () => {
    const session = play([
      ...opening,
      at(2, "You hit a leprous scarab for 181 points of prismatic damage by Puma Maw III."),
      at(3, "A leprous scarab resisted your Puma Maw III!")
    ])
    const mine = session.detail("session").procs.find((row) => row.name === "Puma Maw" && row.ownerKind === "you")
    expect(mine).toMatchObject({ count: 2, hits: 1, resists: 1, damage: 181 })
    expect(mine?.recent.at(-1)).toMatchObject({ kind: "resist", target: "A leprous scarab", amount: 0 })
  })

  it("does not count a resist of a spell you cast by hand", () => {
    const session = play([
      ...opening,
      at(2, "You begin casting Lava Bolt VIII."),
      at(3, "A leprous scarab resisted your Lava Bolt VIII!")
    ])
    expect(session.detail("session").procs.some((row) => row.name === "Lava Bolt")).toBe(false)
  })

  it("counts a resist that comes before the proc ever lands", () => {
    const session = play([...opening, at(2, "A leprous scarab resisted your Puma Maw III!")])
    const mine = session.detail("session").procs.find((row) => row.name === "Puma Maw")
    expect(mine).toMatchObject({ ownerKind: "you", count: 1, hits: 0, resists: 1, damage: 0 })
  })

  it("tracks crits and keeps only the newest hits", () => {
    const lines = [...opening]
    for (let i = 0; i < PROC_RECENT_CAP + 5; i++) {
      const crit = i === 3 ? " (Critical)" : ""
      lines.push(at(2 + (i % 50), `You hit a leprous scarab for ${100 + i} points of prismatic damage by Puma Maw III.${crit}`))
    }
    const mine = session(lines)
    expect(mine?.hits).toBe(PROC_RECENT_CAP + 5)
    expect(mine?.recent).toHaveLength(PROC_RECENT_CAP)
    expect(mine?.recent.at(-1)?.amount).toBe(100 + PROC_RECENT_CAP + 4)
    expect(mine?.max).toBe(100 + PROC_RECENT_CAP + 4)
    expect(mine?.crits).toBe(1)

    function session(input: string[]) {
      return play(input).detail("session").procs.find((row) => row.name === "Puma Maw")
    }
  })

  it("merges older history by owner", () => {
    const older = play([...opening, at(2, "Xabeker hit a leprous scarab for 90 points of prismatic damage by Puma Maw III.")])
    const newer = play([...opening, at(5, "You hit a leprous scarab for 181 points of prismatic damage by Puma Maw III.")])
    newer.absorbHistory(older.exportHistory())
    const procs = newer.detail("session").procs.filter((row) => row.name === "Puma Maw")
    expect(procs.map((row) => `${row.ownerKind}:${row.owner}:${row.count}`).sort()).toEqual(["pet:Xabeker:1", "you:Rahh:1"])
  })
})
