import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { Host } from "../src/main/host"
import { bowStats } from "../src/shared/archery"
import { bowRows, parseStats } from "../src/shared/compare"
import { Session, type ProcRule } from "../src/shared/fold"
import { parseLog } from "../src/shared/parse"

/** Invented: two bows on one dummy, a minute each. No line comes from a real log. */
const DUMMY = readFileSync(path.join(__dirname, "fixtures", "archery-dummy.log"), "utf8")

const at = (sec: number, body: string) => `[Tue Mar 02 20:${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")} 2027] ${body}`
function play(lines: string | string[], rules: ProcRule[] = []) {
  const session = new Session("Mira", rules)
  session.ingest(parseLog(typeof lines === "string" ? lines : lines.join("\n")))
  return session
}
const bowOf = (session: Session, id: number | "session" | "zone" = "session") => {
  const detail = session.detail(id)
  return bowStats(detail.bow, detail.coverage.duration)
}
const arrow = (sec: number, target = "a straw man", tag = "") => at(sec, `You shoot ${target} for 50 points of damage.${tag ? ` (${tag})` : ""}`)
const frost = (sec: number, target = "a straw man") => at(sec, `You hit ${target} for 136 points of cold damage by Frost Dagger.`)

describe("arrows", () => {
  it("reads two bows on a dummy as two fights", () => {
    const session = play(DUMMY)
    expect(session.fightSummaries().map((fight) => [fight.label, fight.arrows, fight.duration])).toEqual([["a target dummy", 20, 60_000], ["a target dummy", 13, 60_000]])
    expect(bowOf(session, 1)).toMatchObject({
      hits: 19, misses: 1, damage: 3800, min: 100, max: 300, crits: 1, doubled: 18, doubledDamage: 3700, pairs: 2, triples: 1, unclear: 0,
      average: 200, hitRate: 0.95, perMinute: 20, procFires: 4, ppm: 4,
      procs: [{ name: "Frost Dagger", fires: 4, resists: 1, damage: 408 }]
    })
    expect(bowOf(session, 1)?.dps).toBeCloseTo(4208 / 60)
    expect(bowOf(session, 1)?.baseAverage).toBeCloseTo(1950 / 19)
    expect(bowOf(session, 2)).toMatchObject({ hits: 13, misses: 0, hitRate: null, average: 250, baseAverage: 130, ppm: 2, procs: [{ name: "Whirlwind", fires: 2, resists: 0, damage: 200 }] })
  })

  it("reads the same from a CRLF log", () => {
    const lf = DUMMY.replace(/\r\n/g, "\n")
    expect(play(lf.replace(/\n/g, "\r\n")).detail(1).bow).toEqual(play(lf).detail(1).bow)
  })

  it("keeps arrow damage out of the melee row", () => {
    const lanes = play([arrow(1), at(2, "You slash a straw man for 30 points of damage."), arrow(3)]).detail(1).lanes
    expect(lanes).toMatchObject({ melee: 30, archery: 100 })
  })

  it.each(["Double Bow Shot", "Critical Double Bow Shot", "Finishing Blow Double Bow Shot", "Strikethrough Double Bow Shot"])("counts (%s) as one doubled arrow", (tag) => {
    expect(bowOf(play([arrow(1, "a straw man", tag), arrow(5)]))).toMatchObject({ hits: 2, doubled: 1, doubledDamage: 50, doubledShare: 0.5, pairs: 0 })
  })

  it("counts yours only, and nothing when you shot nothing", () => {
    expect(play([at(1, "You slash a straw man for 30 points of damage."), at(2, "Torvin shoots a straw man for 90 points of damage.")]).detail(1).bow).toBeNull()
  })

  const QUOTED = [
    "You shoot a straw man for 50 points of damage.",
    "You shoot a straw man for 50 points of damage. (Double Bow Shot)",
    "You try to shoot a straw man, but miss!",
    "You hit a straw man for 136 points of cold damage by Frost Dagger.",
    "A straw man resisted your Frost Dagger!"
  ]
  const CHAT = [
    "Torvin tells you, '#'", "You told Torvin, '#'", "Torvin says, '#'", "You say, '#'", "Torvin tells the group, '#'", "You tell your party, '#'",
    "Torvin tells the guild, '#'", "You say to your guild, '#'", "Torvin tells the raid, '#'", "Torvin says out of character, '#'", "You say out of character, '#'",
    "Torvin shouts, '#'", "You shout, '#'", "Torvin auctions, '#'", "You auction, '#'", "Torvin tells General1:1, '#'", "You tell General1:1, '#'", "Torvin tells you, 'look: #'"
  ]
  it.each(CHAT)("never counts an arrow quoted in chat: %s", (chat) => {
    const said = QUOTED.map((body, i) => at(5 + i, chat.replace("#", body)))
    const quiet = play(said)
    expect(quiet.detail("session")).toMatchObject({ bow: null, damage: 0 })
    expect(quiet.fightSummaries()).toEqual([])
    // Said in the middle of a real fight, they change nothing either.
    expect(play([arrow(4), ...said, arrow(12)]).detail("session").bow).toEqual(play([arrow(4), arrow(12)]).detail("session").bow)
  })

  it("never counts a shot by your pet, another player, their pet, or a mob", () => {
    const others = ["Torvin", "Mira`s warder", "Torvin`s warder", "Gonab", "a gnoll archer"].flatMap((who, i) => [
      at(5 + i, `${who} shoots a straw man for 90 points of damage. (Double Bow Shot)`),
      at(5 + i, `${who} tries to shoot a straw man, but misses!`),
      at(5 + i, `${who} hit a straw man for 136 points of cold damage by Frost Dagger.`)
    ])
    const pet = [at(3, "Gonab says, 'Attacking a straw man Master.'")]
    const atYou = [at(11, "A gnoll archer shoots YOU for 70 points of damage."), at(11, "A gnoll archer tries to shoot YOU, but misses!")]
    const all = play([...pet, ...others, ...atYou])
    expect(all.detail("session").bow).toBeNull()
    expect(all.fightSummaries().every((fight) => fight.arrows === 0)).toBe(true)
    // Their arrows and procs in your arrow's own second add nothing to yours.
    expect(play([...pet, arrow(5), ...others, ...atYou, arrow(20)]).detail("session").bow).toEqual(play([arrow(5), arrow(20)]).detail("session").bow)
  })

  it("does not join a volley across a kill", () => {
    const session = play([arrow(1), arrow(4), at(4, "You have slain a straw man!"), arrow(4, "a clay man"), arrow(8, "a clay man")])
    expect(bowOf(session)).toMatchObject({ hits: 4, pairs: 0 })
  })
})

describe("bow procs", () => {
  it("takes a proc printed before or after its arrow", () => {
    expect(bowOf(play([arrow(1), frost(5), arrow(5), arrow(9), frost(9)]))?.procs).toEqual([{ name: "Frost Dagger", fires: 2, resists: 0, damage: 272 }])
  })

  it("leaves out a proc with a melee swing in the same second, and says so", () => {
    const slash = (sec: number) => at(sec, "You slash a straw man for 30 points of damage.")
    const miss = (sec: number) => at(sec, "You try to slash a straw man, but miss!")
    for (const lines of [[arrow(1), frost(1), slash(1)], [slash(1), arrow(1), frost(1)], [frost(1), miss(1), arrow(1)]]) {
      expect(bowOf(play(lines))).toMatchObject({ procs: [], unclear: 1 })
    }
  })

  it("needs the arrow in the same second and on the same target", () => {
    expect(bowOf(play([arrow(1), frost(2), arrow(3), frost(3, "a clay man")]))).toMatchObject({ procs: [], unclear: 0 })
  })

  it("leaves out a spell you also cast by hand, however long ago", () => {
    const session = play([at(1, "You begin casting Frost Dagger."), arrow(4), frost(4), arrow(40), frost(40)])
    expect(bowOf(session)?.procs).toEqual([])
  })

  it("leaves out a proc that is known to come from a stance or invocation", () => {
    const rule: ProcRule = { name: "Frost Dagger", sourceType: "invocation", trigger: null, note: "" }
    expect(bowOf(play([arrow(1), frost(1)], [rule]))?.procs).toEqual([])
  })
})

describe("combined and deleted fights", () => {
  it("adds and takes away arrows and procs", () => {
    const session = play(DUMMY)
    const both = session.detailOf([1, 2], "Both", true)
    expect(both.bow).toMatchObject({ hits: 32, misses: 1, damage: 7050, min: 100, max: 300 })
    expect(both.bow?.procs).toHaveLength(2)
    expect(session.sessionWithout([1]).bow).toMatchObject({ hits: 13, misses: 0, pairs: 0, triples: 0, procs: [{ name: "Whirlwind", fires: 2 }] })
    // Reading a view must not change what the session holds.
    expect(session.detail("session").bow).toMatchObject({ hits: 32, damage: 7050 })
    expect(session.detail(1).bow).toMatchObject({ hits: 19 })
  })

  it("finds the smallest and biggest arrow again after a delete", () => {
    const shot = (sec: number, n: number) => at(sec, `You shoot a straw man for ${n} points of damage.`)
    const session = play([shot(1, 5), shot(4, 900), shot(4, 60), shot(60, 60), shot(64, 80)])
    expect(session.detail("session").bow).toMatchObject({ min: 5, max: 900 })
    expect(session.sessionWithout([1]).bow).toMatchObject({ hits: 2, min: 60, max: 80 })
    expect(session.sessionWithout([1, 2]).bow).toMatchObject({ hits: 0, min: 0, max: 0 })
    expect(session.detail("session").bow).toMatchObject({ min: 5, max: 900 })
    expect(session.detail(1).bow).not.toHaveProperty("sizes")
  })

  it("lists no arrows for a fight that keeps only its totals", () => {
    const session = new Session("Mira", [])
    session.useCompact()
    session.ingest(parseLog(DUMMY))
    expect(session.exportHistory().fights.map((fight) => fight.arrows)).toEqual([0, 0])
  })
})

describe("comparing bows", () => {
  it("shows B against A", () => {
    const session = play(DUMMY)
    const [a, b] = [1, 2].map((id) => parseStats(String(id), "", session.detail(id)).bow)
    const row = (label: string) => bowRows(a, b).find((item) => item.label === label)
    expect(row("Bow DPS")).toMatchObject({ a: "70.1", b: "57.5", tone: "worse" })
    expect(row("Average arrow")).toMatchObject({ a: "200.0", b: "250.0", tone: "better" })
    expect(row("Average arrow, doubling removed")).toMatchObject({ a: "102.6", b: "130.0" })
    expect(row("Bow procs per minute")).toMatchObject({ a: "4.00", b: "2.00", tone: "worse" })
    expect(row("Doubled arrows")).toMatchObject({ a: "94.7%", b: "92.3%", tone: "same" })
    expect(row("Hit rate")).toMatchObject({ a: "95.0%", b: "—", delta: "" })
    expect(row("Frost Dagger per minute")).toMatchObject({ a: "4.00", b: "0.00" })
    expect(row("Whirlwind damage")).toMatchObject({ a: "0", b: "200" })
    expect(bowRows(a, null).every((item) => item.b === "—")).toBe(true)
  })
})

describe("the host", () => {
  const open: { host: Host; dir: string }[] = []
  afterEach(() => {
    for (const { host, dir } of open.splice(0)) {
      host.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("offers the fights that have arrows, and compares two", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "chron-bow-"))
    const log = path.join(dir, "eqlog_Mira_testserver.txt")
    writeFileSync(log, `${DUMMY}${at(300, "You slash a clay man for 30 points of damage.")}\n${at(305, "You slash a clay man for 30 points of damage.")}\n${at(400, "You try to shoot a tin man, but miss!")}\n${at(405, "You try to shoot a tin man, but miss!")}\n`)
    const host = new Host({ userData: path.join(dir, "data"), dataDir: path.join(__dirname, "..", "data"), logPath: log, network: false })
    open.push({ host, dir })
    await host.start()
    await host.whenIdle()
    const fights = host.snapshot().compare.options.filter((row) => row.group === "fight")
    expect(fights).toHaveLength(3)
    const bows = host.snapshot().bows.options.filter((row) => row.group === "fight")
    // Newest first. A fight where every arrow missed is here, though the Meter hides it.
    expect(bows.map((row) => row.arrows)).toEqual([2, 13, 20])
    await host.command({ type: "set-bows", a: bows[2].id, b: bows[1].id })
    const { bows: picked, compare } = host.snapshot()
    expect([picked.sideA?.bow?.procs[0].name, picked.sideB?.bow?.procs[0].name]).toEqual(["Frost Dagger", "Whirlwind"])
    expect([compare.a, compare.b]).toEqual([null, null])
    await host.command({ type: "set-compare", a: "session", b: null })
    expect(host.snapshot().bows).toMatchObject({ a: bows[2].id, b: bows[1].id })
    await host.command({ type: "set-bows", a: bows[0].id, b: null })
    expect(host.snapshot().bows.sideA?.bow).toMatchObject({ hits: 0, misses: 2, hitRate: 0 })
  })
})
