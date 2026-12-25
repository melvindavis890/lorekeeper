import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { Host } from "../src/main/host"
import { catalogFromJson } from "../src/shared/exaltations"
import { exaltItemKey, lookupFocusEffect, spellTypesFromJson, UNKNOWN_FOCUS_NOTE } from "../src/shared/focusLookup"
import { Session } from "../src/shared/fold"
import { parseLine, parseLog } from "../src/shared/parse"

const catalog = catalogFromJson(JSON.parse(readFileSync("data/exaltations.json", "utf8")))
const spellTypes = spellTypesFromJson(JSON.parse(readFileSync("data/spells.json", "utf8")))
const lf = (text: string) => text.replace(/\r\n/g, "\n")
const crlf = (text: string) => lf(text).replace(/\n/g, "\r\n")

function play(text: string) {
  const session = new Session("Rahh", [], undefined, undefined, catalog)
  session.setSpellTypes(spellTypes)
  session.ingest(parseLog(text))
  return session
}

function proc(session: Session, name: string) {
  return session.detail("session").procs.find((row) => row.name === name)
}

describe("exaltation parse", () => {
  it("reads all four (Exaltation) phrases, including sparkles", () => {
    expect(parseLine("[Tue Dec 22 20:56:02 2026] Your Necklace of Refuge (Exaltation) sparkles.")).toMatchObject({
      kind: "exaltation",
      item: "Necklace of Refuge",
      phrase: "sparkles"
    })
    expect(parseLine("[Wed Dec 23 18:08:06 2026] Your Bone-Clasped Girdle (Exaltation) feels alive with power.")).toMatchObject({
      kind: "exaltation",
      item: "Bone-Clasped Girdle",
      phrase: "feels alive with power"
    })
    expect(parseLine("[Wed Dec 16 21:02:37 2026] Your Brell's Girdle (Exaltation) shimmers briefly.")).toMatchObject({
      kind: "exaltation",
      phrase: "shimmers briefly"
    })
    expect(parseLine("[Wed Dec 23 18:09:20 2026] Your Obulus Death Shroud (Exaltation) flickers with a pale light.")).toMatchObject({
      kind: "exaltation",
      phrase: "flickers with a pale light"
    })
  })

  it("leaves a flicker line without (Exaltation) unmatched", () => {
    expect(parseLine("[Wed Dec 16 20:00:00 2026] Your Thurible of Efficacy flickers with a pale light.")).toBeNull()
  })
})

describe("focus effect lookup", () => {
  it("maps Djarn's Amethyst Ring onto the catalog Djarns Amethyst Ring row", () => {
    expect(lookupFocusEffect(catalog, "Djarn's Amethyst Ring", "shimmers briefly")).toMatchObject({
      effect: "Spell Haste II"
    })
    expect(lookupFocusEffect(catalog, "Djarns Amethyst Ring", "shimmers briefly").effect).toBe("Spell Haste II")
  })

  it("normalizes backtick apostrophes on catalog item names", () => {
    expect(exaltItemKey("Sarnak Summoner's Dagger")).toBe(exaltItemKey("Sarnak Summoner`s Dagger"))
    expect(exaltItemKey("Djarn's Amethyst Ring")).toBe(exaltItemKey("Djarns Amethyst Ring"))
    expect(lookupFocusEffect(catalog, "Sarnak Summoner's Dagger", "feels alive with power").effect).toBeNull()
    expect(lookupFocusEffect(catalog, "Sarnak Summoner`s Dagger", "feels alive with power").note).toBe(UNKNOWN_FOCUS_NOTE)
  })

  it("resolves Bone-Clasped Girdle to Burning Affliction III", () => {
    expect(lookupFocusEffect(catalog, "Bone-Clasped Girdle", "feels alive with power").effect).toBe("Burning Affliction III")
  })

  it("disambiguates items that list more than one focus", () => {
    expect(lookupFocusEffect(catalog, "Mask of Efficiency", "flickers with a pale light").effect).toBe("Mana Preservation II")
    expect(lookupFocusEffect(catalog, "Mask of Efficiency", "shimmers briefly").effect).toBe("Spell Haste II")
    expect(lookupFocusEffect(catalog, "Thurible of Efficacy", "feels alive with power").effect).toBe("Improved Damage III")
    expect(lookupFocusEffect(catalog, "Thurible of Efficacy", "flickers with a pale light").effect).toBe("Mana Preservation III")
  })

  it("falls back cleanly when the item is not in the catalog", () => {
    expect(lookupFocusEffect(catalog, "Mystery Focus Widget", "feels alive with power")).toMatchObject({
      effect: null,
      note: UNKNOWN_FOCUS_NOTE
    })
  })
})

describe("exaltation spell pairing", () => {
  const fixture = readFileSync("fixtures/exaltation-focus.log", "utf8")

  it("pairs Bone-Clasped Girdle with Malaria V on the same second and one second later", () => {
    const session = play(fixture)
    const girdle = proc(session, "Bone-Clasped Girdle")
    expect(girdle?.effect).toBe("Burning Affliction III")
    expect(girdle?.count).toBe(4)
    expect(girdle?.note).toContain("Burning Affliction III")
    expect(girdle?.note).toContain("Malaria V")
    expect(girdle?.recent.some((hit) => hit.spell === "Malaria V")).toBe(true)
    expect(girdle?.recent.every((hit) => hit.target !== "Malaria V")).toBe(true)
    expect(girdle?.trigger).toBe("Bone-Clasped Girdle")
    const plusOne = parseLog([
      "[Wed Dec 23 18:08:06 2026] Your Bone-Clasped Girdle (Exaltation) feels alive with power.",
      "[Wed Dec 23 18:08:07 2026] A frenzied guardian wurm has taken 106 damage from your Malaria V."
    ].join("\n"))
    const delayed = play(plusOne.map((ev) => `[${ev.stamp}] ${ev.raw}`).join("\n"))
    expect(proc(delayed, "Bone-Clasped Girdle")?.note).toContain("Seen with Malaria V")
  })

  it("keeps every focus that fires on the same Malaria V cast", () => {
    const session = play([
      "[Wed Dec 23 18:09:20 2026] You begin casting Malaria V.",
      "[Wed Dec 23 18:09:20 2026] Your Obulus Death Shroud (Exaltation) flickers with a pale light.",
      "[Wed Dec 23 18:09:20 2026] Your Bone-Clasped Girdle (Exaltation) feels alive with power.",
      "[Wed Dec 23 18:09:20 2026] Guardian wurm has taken 97 damage from your Malaria V."
    ].join("\n"))
    expect(proc(session, "Obulus Death Shroud")).toMatchObject({
      effect: "Mana Preservation III",
      trigger: "Obulus Death Shroud"
    })
    expect(proc(session, "Obulus Death Shroud")?.note).toContain("Seen with Malaria V")
    expect(proc(session, "Bone-Clasped Girdle")).toMatchObject({
      effect: "Burning Affliction III",
      trigger: "Bone-Clasped Girdle"
    })
    expect(proc(session, "Bone-Clasped Girdle")?.note).toContain("Seen with Malaria V")
  })

  it("pairs Obulus Death Shroud and Idol of the Underking with Superior Healing", () => {
    const session = play([
      "[Wed Dec 16 20:09:35 2026] You begin casting Superior Healing IV.",
      "[Wed Dec 16 20:09:38 2026] Your Obulus Death Shroud (Exaltation) flickers with a pale light.",
      "[Wed Dec 16 20:09:38 2026] Your Idol of the Underking (Exaltation) feels alive with power.",
      "[Wed Dec 16 20:09:38 2026] You feel much better.",
      "[Wed Dec 16 20:09:38 2026] You healed Rahh for 841 hit points by Superior Healing."
    ].join("\n"))
    expect(proc(session, "Obulus Death Shroud")?.note).toContain("Mana Preservation III")
    expect(proc(session, "Obulus Death Shroud")?.note).toContain("Superior Healing")
    expect(proc(session, "Idol of the Underking")).toMatchObject({
      effect: "Improved Healing III",
      trigger: "Idol of the Underking"
    })
    expect(proc(session, "Idol of the Underking")?.note).toContain("Seen with Superior Healing")
  })

  it("pairs Brell's Girdle haste with the following summon cast", () => {
    const session = play([
      "[Wed Dec 16 21:02:37 2026] Your Brell's Girdle (Exaltation) shimmers briefly.",
      "[Wed Dec 16 21:02:37 2026] You begin casting Kintaz's Animation VI."
    ].join("\n"))
    expect(proc(session, "Brell's Girdle")).toMatchObject({
      effect: "Summoning Haste III",
      trigger: "Brell's Girdle"
    })
    expect(proc(session, "Brell's Girdle")?.note).toContain("Seen with Kintaz's Animation VI")
    expect(proc(session, "Brell's Girdle")?.recent[0]?.spell).toBe("Kintaz's Animation VI")
  })

  it("records Necklace of Refuge sparkles as Extended Enhancement III without guessing a spell", () => {
    const session = play([
      "[Tue Dec 22 20:56:02 2026] Your Necklace of Refuge (Exaltation) sparkles.",
      "[Tue Dec 22 20:56:02 2026] An aura of spiritual light envelops you."
    ].join("\n"))
    const necklace = proc(session, "Necklace of Refuge")
    expect(necklace?.effect).toBe("Extended Enhancement III")
    expect(necklace?.note).toContain("Extended Enhancement III")
    expect(necklace?.note).not.toMatch(/Seen with /)
    expect(necklace?.trigger).toBe("Necklace of Refuge")
  })

  it("falls back for an unknown exaltation item and still pairs the following spell", () => {
    const session = play([
      "[Wed Dec 16 20:41:00 2026] Your Mystery Focus Widget (Exaltation) feels alive with power.",
      "[Wed Dec 16 20:41:00 2026] You hit decayed soldier for 33 points of magic damage by Chaotic Feedback."
    ].join("\n"))
    const unknown = proc(session, "Mystery Focus Widget")
    expect(unknown?.effect).toBeNull()
    expect(unknown?.note).toContain(UNKNOWN_FOCUS_NOTE)
    expect(unknown?.note).toContain("Chaotic Feedback")
  })

  it("reads Djarn's Amethyst Ring as Spell Haste II from an apostrophe log name", () => {
    const session = play("[Wed Dec 16 21:02:37 2026] Your Djarn's Amethyst Ring (Exaltation) shimmers briefly.")
    expect(proc(session, "Djarn's Amethyst Ring")).toMatchObject({
      effect: "Spell Haste II"
    })
  })

  it("reads the fixture the same with LF and CRLF line endings", () => {
    const left = play(lf(fixture))
    const right = play(crlf(fixture))
    expect(parseLog(crlf(fixture))).toEqual(parseLog(lf(fixture)))
    expect(right.detail("session").procs).toEqual(left.detail("session").procs)
    expect(proc(left, "Polished Mithril Mask")?.effect).toBe("Improved Damage II")
    expect(proc(left, "Bloodmoon")?.effect).toBe("Improved Vampirism III")
    expect(proc(left, "Serpentine Bracer")?.effect).toBe("Burning Affliction II")
    expect(proc(left, "Bone-Clasped Girdle")?.count).toBe(4)
    expect(proc(left, "Serpentine Bracer")?.note).toContain("Gasping Embrace")
  })

  it("does not pair Improved Healing with a Malaria tick that lands just before a heal", () => {
    const session = play([
      "[Wed Dec 16 20:09:38 2026] Your Idol of the Underking (Exaltation) feels alive with power.",
      "[Wed Dec 16 20:09:38 2026] Your Shroud of Veeshan (Exaltation) feels alive with power.",
      "[Wed Dec 16 20:09:38 2026] A frenzied guardian wurm has taken 106 damage from your Malaria V.",
      "[Wed Dec 16 20:09:38 2026] You healed Rahh for 841 hit points by Superior Healing."
    ].join("\n"))
    expect(proc(session, "Idol of the Underking")?.note).toContain("Seen with Superior Healing")
    expect(proc(session, "Idol of the Underking")?.note).not.toContain("Malaria")
    expect(proc(session, "Shroud of Veeshan")?.note).toContain("Seen with Superior Healing")
    expect(proc(session, "Shroud of Veeshan")?.recent[0]?.spell).toBe("Superior Healing")
  })

  it("does not guess a sparkles pair from a cast in the previous two seconds", () => {
    const session = play([
      "[Tue Dec 22 20:56:00 2026] You begin casting Superior Healing IV.",
      "[Tue Dec 22 20:56:02 2026] Your Necklace of Refuge (Exaltation) sparkles.",
      "[Tue Dec 22 20:56:02 2026] An aura of spiritual light envelops you.",
      "[Tue Dec 22 20:56:05 2026] You slash a rat for 10 points of damage."
    ].join("\n"))
    const necklace = proc(session, "Necklace of Refuge")
    expect(necklace?.effect).toBe("Extended Enhancement III")
    expect(necklace?.note).not.toMatch(/Seen with /)
    expect(necklace?.trigger).toBe("Necklace of Refuge")
    expect(necklace?.recent[0]?.spell).toBeUndefined()
    expect(necklace?.recent[0]?.target).toBe("")
  })

  it("stamps two same-second fires of one item in order", () => {
    const session = play([
      "[Wed Dec 23 18:08:12 2026] Your Bone-Clasped Girdle (Exaltation) feels alive with power.",
      "[Wed Dec 23 18:08:12 2026] Your Bone-Clasped Girdle (Exaltation) feels alive with power.",
      "[Wed Dec 23 18:08:12 2026] A frenzied guardian wurm has taken 108 damage from your Malaria V.",
      "[Wed Dec 23 18:08:12 2026] Guardian wurm has taken 97 damage from your Malaria V."
    ].join("\n"))
    const girdle = proc(session, "Bone-Clasped Girdle")
    expect(girdle?.count).toBe(2)
    expect(girdle?.recent.map((hit) => hit.spell)).toEqual(["Malaria V", "Malaria V"])
    expect(girdle?.recent.every((hit) => hit.target === "")).toBe(true)
  })

  it("pairs a spell two seconds later and leaves a three-second gap unpaired", () => {
    const paired = play([
      "[Wed Dec 23 18:08:06 2026] Your Bone-Clasped Girdle (Exaltation) feels alive with power.",
      "[Wed Dec 23 18:08:08 2026] A frenzied guardian wurm has taken 106 damage from your Malaria V."
    ].join("\n"))
    expect(proc(paired, "Bone-Clasped Girdle")?.note).toContain("Seen with Malaria V")
    const missed = play([
      "[Wed Dec 23 18:08:06 2026] Your Bone-Clasped Girdle (Exaltation) feels alive with power.",
      "[Wed Dec 23 18:08:09 2026] A frenzied guardian wurm has taken 106 damage from your Malaria V."
    ].join("\n"))
    expect(proc(missed, "Bone-Clasped Girdle")?.note).not.toMatch(/Seen with /)
  })

  it("falls a mana flicker back to a cast 12 seconds earlier and not 13", () => {
    const paired = play([
      "[Wed Dec 23 18:00:00 2026] You begin casting Malaria V.",
      "[Wed Dec 23 18:00:12 2026] Your Obulus Death Shroud (Exaltation) flickers with a pale light.",
      "[Wed Dec 23 18:00:15 2026] You slash a rat for 10 points of damage."
    ].join("\n"))
    expect(proc(paired, "Obulus Death Shroud")?.note).toContain("Seen with Malaria V")
    const missed = play([
      "[Wed Dec 23 18:00:00 2026] You begin casting Malaria V.",
      "[Wed Dec 23 18:00:13 2026] Your Obulus Death Shroud (Exaltation) flickers with a pale light.",
      "[Wed Dec 23 18:00:16 2026] You slash a rat for 10 points of damage."
    ].join("\n"))
    expect(proc(missed, "Obulus Death Shroud")?.note).not.toMatch(/Seen with /)
  })

  it("keeps target and trigger clean while the recent fire still names the spell", () => {
    const session = play([
      "[Wed Dec 23 18:08:12 2026] Your Bone-Clasped Girdle (Exaltation) feels alive with power.",
      "[Wed Dec 23 18:08:12 2026] A frenzied guardian wurm has taken 108 damage from your Malaria V."
    ].join("\n"))
    const girdle = proc(session, "Bone-Clasped Girdle")
    expect(girdle?.trigger).toBe("Bone-Clasped Girdle")
    expect(girdle?.recent[0]).toMatchObject({ target: "", spell: "Malaria V", kind: "line" })
    expect(girdle?.note).toBe("Burning Affliction III. Seen with Malaria V.")
  })

  it("loads the exaltation catalog on a cold Host start and after a character switch", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "chron-exalt-"))
    const rahh = path.join(dir, "eqlog_Rahh_freeport.txt")
    const mira = path.join(dir, "eqlog_Mira_freeport.txt")
    writeFileSync(rahh, [
      "[Wed Dec 23 18:08:12 2026] Your Bone-Clasped Girdle (Exaltation) feels alive with power.",
      "[Wed Dec 23 18:08:12 2026] A frenzied guardian wurm has taken 108 damage from your Malaria V.",
      ""
    ].join("\n"))
    writeFileSync(mira, [
      "[Wed Dec 16 20:09:38 2026] Your Idol of the Underking (Exaltation) feels alive with power.",
      "[Wed Dec 16 20:09:38 2026] You healed Mira for 841 hit points by Superior Healing.",
      ""
    ].join("\n"))
    mkdirSync(path.join(dir, "user"))
    const host = new Host({ userData: path.join(dir, "user"), dataDir: path.resolve("data"), logPath: rahh, network: false })
    try {
      await host.start()
      await host.whenIdle()
      const first = host.snapshot().logProcs.find((row) => row.name === "Bone-Clasped Girdle")
      expect(first?.effect).toBe("Burning Affliction III")
      expect(first?.note).toContain("Seen with Malaria V")
      expect(first?.trigger).toBe("Bone-Clasped Girdle")
      await host.command({ type: "select-log", path: mira })
      await host.whenIdle()
      const switched = host.snapshot().logProcs.find((row) => row.name === "Idol of the Underking")
      expect(switched?.effect).toBe("Improved Healing III")
      expect(switched?.note).toContain("Seen with Superior Healing")
    } finally {
      host.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
