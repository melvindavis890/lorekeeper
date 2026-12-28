import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import {
  BuffTimerBook,
  DurationBook,
  MANUAL_BUFF_PROCS,
  applyRankData,
  buildBuffProcIndex,
  interpretEvent,
  normalizeFade,
  procsMentioned
} from "../src/shared/buffprocs"
import { Session } from "../src/shared/fold"
import { parseLine, parseLog } from "../src/shared/parse"
import { rankIndexFromJson } from "../src/shared/ranks"
import { configureSpellNames, splitRank, spellBase } from "../src/shared/text"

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
    const answer = book.resolve("Spirit of the Puma", 7, 60, null)
    expect(answer.source).toBe("observed")
    expect(answer.seconds).toBe(61)
  })

  it("labels a derived duration as estimated from the rank formula", () => {
    const answer = book.resolve("Augment Death", 5, 120, rankIndexFromJson({
      derived_per_rank: [{
        spell: "Augment Death",
        upgrade_category: "pet",
        type: "Pet Buff",
        derived_duration_s_by_rank: { V: { additive: 90, compound: 96 } }
      }]
    }))
    expect(answer.source).toBe("estimated")
    expect(answer.seconds).toBe(96)
    expect(answer.detail).toContain("Estimated from rank formula")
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

describe("rank 11 and names that already end in a numeral", () => {
  it("reads XI and refuses to peel Harm Touch X or Cannibalize III", () => {
    configureSpellNames(["Cannibalize", "Cannibalize III", "Harm Touch X", "Frenzied Spirit X"])
    expect(splitRank("Odium XI")).toMatchObject({ base: "Odium", rank: 11, rankLabel: "XI" })
    expect(splitRank("Harm Touch X")).toMatchObject({ base: "Harm Touch X", rank: null })
    expect(splitRank("Frenzied Spirit X")).toMatchObject({ base: "Frenzied Spirit X", rank: null })
    expect(splitRank("Cannibalize III")).toMatchObject({ base: "Cannibalize III", rank: null })
    expect(splitRank("Cannibalize III IV")).toMatchObject({ base: "Cannibalize III", rank: 4, rankLabel: "IV" })
  })
})

describe("observed timings beat the rank formula", () => {
  const ranks = rankIndexFromJson(JSON.parse(readFileSync("data/ranks.json", "utf8")))

  it("uses the sample-log seed for Spirit of the Puma VII and Slug's Healing", () => {
    const book = new DurationBook()
    const puma = book.resolve("Spirit of the Puma", 7, 60, ranks)
    expect(puma.seconds).toBe(159)
    expect(puma.source).toBe("observed")
    expect(puma.detail).toContain("Sample log")
    const slug = book.resolve("Slugs Healing", 6, 24, ranks)
    expect(slug.seconds).toBe(50)
    expect(slug.source).toBe("observed")
    const odiumSeen = book.resolve("Odium", 8, 30, ranks)
    expect(odiumSeen.seconds).toBe(45)
    expect(odiumSeen.source).toBe("observed")
    const odium = book.resolve("Odium", 1, 30, ranks)
    expect(odium.source).toBe("estimated")
    expect(odium.detail).toContain("Estimated from rank formula")
    expect(odium.seconds).toBeGreaterThan(30)
  })

  it("lets three fades from your log replace the seed", () => {
    const book = new DurationBook()
    book.add("Spirit of the Puma", 7, 150)
    book.add("Spirit of the Puma", 7, 152)
    book.add("Spirit of the Puma", 7, 154)
    const answer = book.resolve("Spirit of the Puma", 7, 60, ranks)
    expect(answer.seconds).toBe(152)
    expect(answer.detail).toContain("your log")
  })

  it("lets one buff timing beat the formula when the seed has nothing", () => {
    const book = new DurationBook()
    book.add("Talisman of Jasinth", 1, 400)
    const answer = book.resolve("Talisman of Jasinth", 1, 60, ranks)
    expect(answer.seconds).toBe(400)
    expect(answer.detail).toContain("instead of the rank formula")
  })

  it("keeps an unknown-rank seed off a known rank", () => {
    const book = new DurationBook()
    const unknown = book.resolve("Alacrity", null, 660, ranks)
    const known = book.resolve("Alacrity", 4, 660, ranks)
    expect(unknown.seconds).toBe(1218)
    expect(unknown.detail).toContain("Sample log")
    expect(known.seconds).not.toBe(1218)
  })
})

describe("fade lines and same-name procs", () => {
  it("does not guess when one fade line belongs to two open buffs", () => {
    const index = buildBuffProcIndex([], [])
    index.fades.set(normalizeFade("Your speed returns to normal."), ["Spirit of Wolf", "Spirit of Cheetah"])
    const timers = new BuffTimerBook(new DurationBook(), index, ["Spirit of Wolf", "Spirit of Cheetah"])
    timers.onCast(splitRank("Spirit of Wolf"), 1_000)
    timers.onCast(splitRank("Spirit of Cheetah"), 2_000)
    expect(timers.onFadeLine("Your speed returns to normal.", 3_000)).toBeNull()
    expect(timers.open.map((row) => row.base)).toEqual(["Spirit of Wolf", "Spirit of Cheetah"])
  })

  it("closes the only open buff when the shared line has one match", () => {
    const index = buildBuffProcIndex([], [])
    index.fades.set(normalizeFade("Your speed returns to normal."), ["Spirit of Wolf", "Spirit of Cheetah"])
    const book = new DurationBook()
    const timers = new BuffTimerBook(book, index, ["Spirit of Wolf", "Spirit of Cheetah"])
    timers.onCast(splitRank("Spirit of Wolf"), 1_000)
    const learned = timers.onFadeLine("Your speed returns to normal.", 61_000)
    expect(learned?.base).toBe("Spirit of Wolf")
    expect(book.get("Spirit of Wolf", null)?.samples).toEqual([60])
  })

  it("does not let a lower rank replace a higher one", () => {
    const index = buildBuffProcIndex([puma], MANUAL_BUFF_PROCS)
    const timers = new BuffTimerBook(new DurationBook(), index, ["Spirit of the Puma"])
    timers.onCast(splitRank("Spirit of the Puma VII"), 1_000)
    timers.onCast(splitRank("Spirit of the Puma V"), 2_000)
    expect(timers.open).toHaveLength(1)
    expect(timers.open[0].rank).toBe(7)
  })

  it("keeps the cast rank when the worn-off line drops it, including Cannibalize III IV", () => {
    configureSpellNames(["Cannibalize III"])
    const index = buildBuffProcIndex([], [])
    const timers = new BuffTimerBook(new DurationBook(), index, ["Cannibalize III"])
    timers.onCast(splitRank("Cannibalize III IV"), 1_000)
    const learned = timers.onWorn("Cannibalize III", "Rahh", 31_000)
    expect(learned).toMatchObject({ base: "Cannibalize III", rank: 4, seconds: 30 })
  })

  it("keeps two fades of the same length when they happened at different times", () => {
    const book = new DurationBook()
    const timers = new BuffTimerBook(book, buildBuffProcIndex([puma], MANUAL_BUFF_PROCS), ["Spirit of the Puma"])
    timers.onCast(splitRank("Spirit of the Puma VII"), 1_000)
    timers.onWorn("Spirit of the Puma", "Vectron", 61_000)
    timers.onCast(splitRank("Spirit of the Puma VII"), 120_000)
    timers.onWorn("Spirit of the Puma", "Vectron", 180_000)
    expect(book.get("Spirit of the Puma", 7)?.samples).toEqual([60, 60])
  })

  it("does not store the same fade twice when that fade is read again", () => {
    const book = new DurationBook()
    book.add("Spirit of Wolf", null, 60, "1000:61000:")
    book.add("Spirit of Wolf", null, 60, "1000:61000:")
    book.add("Spirit of Wolf", null, 60, "120000:180000:")
    expect(book.get("Spirit of Wolf", null)?.samples).toEqual([60, 60])
  })

  it("lets a replay claim a saved sample that has no fade identity yet", () => {
    const book = new DurationBook()
    book.load([{ base: "Spirit of Wolf", rank: null, samples: [60, 61] }])
    book.claimLegacy = true
    book.add("Spirit of Wolf", null, 60, "1000:61000:")
    book.add("Spirit of Wolf", null, 61, "2000:63000:")
    book.claimLegacy = false
    expect(book.get("Spirit of Wolf", null)?.samples).toEqual([60, 61])
    book.add("Spirit of Wolf", null, 60, "3000:63000:")
    expect(book.get("Spirit of Wolf", null)?.samples).toEqual([60, 61, 60])
  })

  it("times a pet buff without learning an expiry", () => {
    const index = buildBuffProcIndex([], [])
    const book = new DurationBook()
    const timers = new BuffTimerBook(book, index, ["Augment Death"], ["Augment Death"])
    timers.onCast(splitRank("Augment Death V"), 0)
    const ranks = rankIndexFromJson({
      derived_per_rank: [{
        spell: "Augment Death",
        upgrade_category: "pet",
        type: "Pet Buff",
        derived_duration_s_by_rank: { V: { compound: 10 } }
      }]
    })
    const live = timers.active(4_000, (base, rank) => book.resolve(base, rank, null, ranks))
    expect(live[0].timerOnly).toBe(true)
    expect(live[0].detail).toContain("Timer only")
    expect(live[0].remaining).toBe(6)
    timers.onWorn("Augment Death", "a skeleton", 9_000)
    expect(book.get("Augment Death", 5)).toBeNull()
  })

  it("uses the last known rank when Quick Buff lands", () => {
    const index = buildBuffProcIndex([], [])
    const timers = new BuffTimerBook(new DurationBook(), index, ["Quickness"])
    timers.lands.set(normalizeFade("You feel much faster."), ["Quickness"])
    timers.onCast(splitRank("Quickness IV"), 0)
    timers.onWorn("Quickness", "Rahh", 1_000)
    timers.onQuickBuff(2_000)
    expect(timers.onLandLine("You feel much faster.", 3_000)).toBe(true)
    expect(timers.open[0]).toMatchObject({ base: "Quickness", rank: 4 })
    expect(timers.onLandLine("You feel stronger.", 3_100)).toBe(false)
  })

  it("treats Vampiric Embrace IV as an inferred proc while VIII stays a cast", () => {
    const index = buildBuffProcIndex([embrace], MANUAL_BUFF_PROCS)
    applyRankData(index, rankIndexFromJson({
      buff_grants_proc: [{
        buff: "Vampiric Embrace",
        buff_grants_proc: "Vampiric Embrace (same name)",
        note: "Inferred, not stated by any source.",
        buff_rank_observed: "VIII",
        proc_rank_observed: "IV"
      }]
    }))
    const session = new Session("Rahh", [], index)
    session.ingest(parseLog([
      "[Sun Dec 13 18:00:00 2026] You begin casting Vampiric Embrace VIII.",
      "[Sun Dec 13 18:00:02 2026] You begin casting Vampiric Embrace IV.",
      "[Sun Dec 13 18:00:02 2026] You hit a scarab for 40 points of magic damage by Vampiric Embrace IV."
    ].join("\n")))
    expect(session.casts.has("vampiric embrace")).toBe(true)
    expect(session.buffRanks.get("vampiric embrace")).toBe(8)
    const proc = session.detail("session").procs.find((row) => row.name === "Vampiric Embrace")
    expect(proc?.count).toBe(1)
    expect(proc?.ranks).toEqual([4])
    expect(proc?.damage).toBe(40)
    expect(proc?.note).toContain("Inferred")
    expect(proc?.trigger).toBe("Vampiric Embrace VIII")
  })
})
