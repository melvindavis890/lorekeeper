import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import {
  BuffTimerBook,
  DurationBook,
  MANUAL_BUFF_PROCS,
  buildBuffProcIndex,
  interpretEvent,
  normalizeFade,
  procsMentioned
} from "../src/shared/buffprocs"
import { Session } from "../src/shared/fold"
import { parseLine, parseLog } from "../src/shared/parse"
import { splitRank, spellBase } from "../src/shared/text"

const puma = {
  name: "Spirit of the Puma",
  effects: "1: Procs Puma Maw (5× rate)",
  is_buff: true,
  buff: {
    effect_summary: "1: Procs Puma Maw (5× rate)",
    log_messages: { wears_off: "The spirit of the puma departs." }
  }
}

const embrace = {
  name: "Vampiric Embrace",
  effects: "1: Procs Vampiric Embrace",
  is_buff: true,
  buff: { effect_summary: "1: Procs Vampiric Embrace", log_messages: { wears_off: null } }
}

describe("spell ranks", () => {
  it("splits a trailing Roman rank and leaves the base name", () => {
    expect(splitRank("Augment Death V")).toEqual({ base: "Augment Death", rank: 5, rankLabel: "V", raw: "Augment Death V" })
    expect(splitRank("Puma Maw III").rank).toBe(3)
    expect(splitRank("Arch Shielding V").rank).toBe(5)
    expect(splitRank("Harnessing of Spirit IV").rank).toBe(4)
    expect(splitRank("Lava Bolt VIII").rankLabel).toBe("VIII")
    expect(splitRank("Spirit of the Puma")).toMatchObject({ base: "Spirit of the Puma", rank: null })
    expect(spellBase("Plague V")).toBe("Plague")
  })
})

describe("buff grants proc", () => {
  const index = buildBuffProcIndex([puma, embrace], MANUAL_BUFF_PROCS)

  it("reads Procs lines and keeps the manual Puma Maw override", () => {
    expect(procsMentioned(puma.effects)).toEqual(["Puma Maw"])
    const link = index.byProc.get("puma maw")
    expect(link?.buff).toBe("Spirit of the Puma")
    expect(link?.castIsProcFire).toBe(true)
    expect(link?.source).toBe("manual")
    expect(index.fades.get(normalizeFade("The spirit of the puma departs."))).toContain("Spirit of the Puma")
    expect(index.byProc.has("vampiric embrace")).toBe(false)
  })

  it("does not treat a Puma Maw begin-cast as a cast or a buff timer", () => {
    const lines = [
      "[Sun Dec 13 18:36:16 2026] You begin casting Spirit of the Puma VII.",
      "[Sun Dec 13 18:36:18 2026] You begin casting Puma Maw III.",
      "[Sun Dec 13 18:36:18 2026] You hit a leprous scarab for 181 points of prismatic damage by Puma Maw III.",
      "[Sun Dec 13 18:36:18 2026] Vectron begins casting Puma Maw III."
    ]
    const events = lines.map((line) => interpretEvent(parseLine(line)!, index))
    expect(events.map((e) => e.kind)).toEqual(["cast", "proc-fire", "damage", "proc-fire"])
    const cast = events[0]
    expect(cast.kind === "cast" && cast.rank).toBe(7)
    const fire = events[1]
    expect(fire.kind === "proc-fire" && fire.buff).toBe("Spirit of the Puma")
    expect(fire.kind === "proc-fire" && fire.rank).toBe(3)

    const session = new Session("Rahh", [], index)
    session.ingest(events)
    expect(session.casts.has("spirit of the puma")).toBe(true)
    expect(session.casts.has("puma maw")).toBe(false)
    expect(session.buffRanks.get("spirit of the puma")).toBe(7)
    const detail = session.detail("session")
    const proc = detail.procs.find((row) => row.name === "Puma Maw")
    expect(proc?.sourceType).toBe("buff")
    expect(proc?.trigger).toBe("Spirit of the Puma VII")
    expect(proc?.count).toBe(1)
    expect(proc?.damage).toBe(181)
    expect(proc?.ranks).toEqual([3])
  })
})

describe("durations learned from fades", () => {
  const index = buildBuffProcIndex([puma], MANUAL_BUFF_PROCS)
  const book = new DurationBook()
  const timers = new BuffTimerBook(book, index, ["Spirit of the Puma"])

  it("pairs a cast with the worn-off line and keeps the cast rank", () => {
    const t0 = Date.parse("2026-12-13T18:36:16Z")
    timers.onCast(splitRank("Spirit of the Puma VII"), t0)
    const learned = timers.onWorn("Spirit of the Puma", "Vectron", t0 + 60_000)
    expect(learned).toMatchObject({ base: "Spirit of the Puma", rank: 7, seconds: 60 })
    const answer = book.resolve("Spirit of the Puma", 7, 60, null)
    expect(answer.source).toBe("estimated")
    expect(answer.seconds).toBe(60)
  })

  it("uses the custom fade line, and prefers several samples over the wiki", () => {
    const start = Date.parse("2026-12-13T19:00:00Z")
    for (let i = 0; i < 3; i++) {
      timers.onCast(splitRank("Spirit of the Puma VII"), start + i * 120_000)
      const learned = timers.onFadeLine("The spirit of the puma departs.", start + i * 120_000 + 61_000)
      expect(learned?.rank).toBe(7)
    }
    const answer = book.resolve("Spirit of the Puma", 7, 60, {
      spells: [{ name: "Spirit of the Puma", ranks: [{ rank: 7, durationSec: 90 }] }]
    })
    expect(answer.source).toBe("observed")
    expect(answer.seconds).toBe(61)
  })

  it("uses ranks.json when the log has not timed that rank", () => {
    const answer = book.resolve("Augment Death", 5, 120, {
      note: "research",
      spells: [{ name: "Augment Death", ranks: [{ rank: 5, durationSec: 96, note: "rank table" }] }]
    })
    expect(answer.source).toBe("ranks")
    expect(answer.seconds).toBe(96)
    expect(answer.detail).toContain("rank table")
  })

  it("does not open a timer from a proc fire", () => {
    const fresh = new BuffTimerBook(new DurationBook(), index, ["Spirit of the Puma"])
    const fire = interpretEvent(parseLine("[Sun Dec 13 18:36:18 2026] You begin casting Puma Maw III.")!, index)
    expect(fire.kind).toBe("proc-fire")
    if (fire.kind === "cast") fresh.onCast(splitRank(fire.spell), fire.t)
    expect(fresh.open).toHaveLength(0)
  })
})

describe("sample log shape", () => {
  it("parses the owner's Puma lines when the file is present", () => {
    const path = "/agent/uploads/eqlog_Rahh_freeport_last20MB_14f8.txt"
    let text = ""
    try {
      text = readFileSync(path, "utf8")
    } catch {
      return
    }
    const snippet = text.split(/\r?\n/).filter((line) => /You begin casting Spirit of the Puma VII\.|You begin casting Puma Maw III\.|The spirit of the puma departs\./.test(line))
    const events = parseLog(snippet.join("\n"))
    const casts = events.filter((e) => e.kind === "cast" && e.base === "Spirit of the Puma")
    const maws = events.filter((e) => e.kind === "cast" && e.base === "Puma Maw")
    expect(casts.length).toBeGreaterThan(0)
    expect(casts.every((e) => e.kind === "cast" && e.rank === 7)).toBe(true)
    expect(maws.length).toBeGreaterThan(0)
    expect(maws.every((e) => e.kind === "cast" && e.rank === 3)).toBe(true)
    const index = buildBuffProcIndex([puma], MANUAL_BUFF_PROCS)
    expect(maws.every((e) => interpretEvent(e, index).kind === "proc-fire")).toBe(true)
    expect(snippet.some((line) => /spirit of the puma departs/i.test(line))).toBe(true)
  })
})
