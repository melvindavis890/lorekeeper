import { mkdtempSync, readFileSync, rmSync, writeFileSync, appendFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { Host } from "../src/main/host"
import { DISCORD_LIMIT, block, columns, compareRows, discordCompare, discordParse, parseStats } from "../src/shared/compare"
import { MERGED_ID, applyFightEdits, deleteFights, mergeFights, playSessions, readFightEdits, restoreFights, splitFight } from "../src/shared/fightEdits"
import { PLAY_GAP_MS, Session, listedFight } from "../src/shared/fold"
import { parseLog } from "../src/shared/parse"

const TEXT = readFileSync(path.join(__dirname, "..", "fixtures", "loadout-compare.log"), "utf8")
const EMPTY = { hidden: [], merged: [] }

function play(text = TEXT) {
  const session = new Session("Rahh", [])
  session.ingest(parseLog(text))
  return session
}

const hosts: { host: Host; dir: string }[] = []
afterEach(() => {
  for (const { host, dir } of hosts.splice(0)) {
    host.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

async function open(dir = mkdtempSync(path.join(os.tmpdir(), "chron-compare-")), text = TEXT) {
  const log = path.join(dir, "eqlog_Rahh_freeport.txt")
  writeFileSync(log, text)
  const host = new Host({ userData: path.join(dir, "data"), dataDir: path.join(__dirname, "..", "data"), logPath: log, network: false })
  await host.start()
  await host.whenIdle()
  hosts.push({ host, dir })
  return { host, dir, log }
}

describe("a parse", () => {
  it("splits damage by source, and takes procs out of the spell row", () => {
    const stats = parseStats("x", "x", play().detail(1))
    expect(stats.lanes).toEqual({ melee: 235, archery: 0, spells: 90, procs: 75, shields: 0, other: 0 })
    expect(stats.damage).toBe(400)
    expect(stats.procFires).toBe(2)
    expect(stats.ppm).toBeCloseTo(4)
  })

  it("counts a run of DoT ticks as one landing", () => {
    const stats = parseStats("x", "x", play().detail(1))
    // One Ykesha hit, one Ykesha resist, and one Venom Bolt that ticked three times.
    expect(stats.spellLands).toBe(2)
    expect(stats.spellResists).toBe(1)
    expect(stats.resistRate).toBeCloseTo(1 / 3)
  })

  it("counts a DoT that is cast again after it ran out", () => {
    const later = ["20:00:50", "20:00:56"].map((at) => `[Mon Dec 21 ${at} 2026] A scaled wolf has taken 30 damage from your Venom Bolt.`)
    const session = play([TEXT.split(/\r?\n/).slice(0, 12).join("\n"), ...later].join("\n"))
    expect(session.detail("session").abilities.find((row) => row.name === "Venom Bolt")?.lands).toBe(2)
  })

  it("leaves a resisted slow out of the resist rate, since a landed slow has no line", () => {
    const session = play(`${TEXT}\n[Mon Dec 21 21:10:12 2026] A sarnak berserker resisted your Shiftless Deeds!`)
    const stats = parseStats("x", "x", session.detail(4))
    expect(stats.spellResists).toBe(0)
    expect(stats.resistRate).toBeNull()
  })

  it("keeps the zone each fight was fought in", () => {
    const session = play()
    expect(session.fightSummaries().map((fight) => fight.zone)).toEqual(["The Field of Bone", "Lake of Ill Omen", "Lake of Ill Omen", "Lake of Ill Omen"])
    expect(session.detail(1).zone).toBe("The Field of Bone")
  })
})

describe("comparing", () => {
  it("shows B against A, with the change marked good or bad", () => {
    const session = play()
    const rows = compareRows(parseStats("a", "A", session.detail(1)), parseStats("b", "B", session.detail(2)))
    const row = (label: string) => rows.find((item) => item.label === label)
    expect(row("DPS")).toMatchObject({ a: "13.3", b: "15.0", delta: "+1.7 (+12%)", tone: "better" })
    expect(row("Melee DPS")).toMatchObject({ a: "7.8 (59%)", b: "6.0 (40%)", tone: "worse" })
    expect(row("Procs per minute")).toMatchObject({ a: "4.00", b: "6.00", tone: "better" })
    expect(row("Spells resisted")).toMatchObject({ a: "33.3%", b: "0.0%", delta: "-33.3%", tone: "better" })
    expect(row("Ykesha per minute")).toMatchObject({ b: "0.00", tone: "worse" })
    expect(row("Damage shield DPS")).toBeUndefined()
  })

  it("gives no change when a side has no number", () => {
    const session = play()
    const bare = parseStats("a", "A", session.detail(1))
    const rows = compareRows({ ...bare, ppm: null, resistRate: null, procs: [], coverage: { fights: 1, detailed: 0, duration: 0 } }, bare)
    expect(rows.find((row) => row.label === "Procs per minute")).toMatchObject({ a: "—", delta: "", tone: "same" })
    expect(rows.find((row) => row.label === "Melee DPS")?.a).toMatch(/^—/)
  })
})

describe("combining and deleting", () => {
  it("adds fights together over their combat time", () => {
    const session = play()
    const fights = session.fightSummaries()
    const edits = mergeFights(EMPTY, applyFightEdits(fights, EMPTY).slice(1, 3), fights)
    const rows = applyFightEdits(fights, edits)
    expect(rows).toHaveLength(3)
    expect(rows[1]).toMatchObject({ id: MERGED_ID + 1, damage: 420, duration: 30000, kills: 2, label: "a sarnak recruit + 1 more", parts: [2, 3] })
    const detail = session.detailOf(rows[1].parts, rows[1].label)
    expect(detail.damage).toBe(420)
    expect(detail.dps).toBeCloseTo(14)
    expect(detail.targets.map((row) => row.name).sort()).toEqual(["a sarnak courier", "a sarnak recruit"])
    expect(detail.abilities.find((row) => row.name === "Pierce")).toMatchObject({ hits: 4, damage: 240, min: 60, max: 60 })
    expect(detail.procs.find((row) => row.name === "Flame Lick")?.fires).toBe(2)
    // Joining must not change the fights it read.
    expect(session.detail(2).damage).toBe(300)
    expect(session.detailOf(rows[1].parts, "").damage).toBe(420)
  })

  it("splits, folds one combined fight into another, and restores", () => {
    const fights = play().fightSummaries()
    const all = applyFightEdits(fights, EMPTY)
    const first = mergeFights(EMPTY, all.slice(0, 2), fights)
    const second = mergeFights(first, applyFightEdits(fights, first).slice(0, 2), fights)
    expect(second.merged).toHaveLength(1)
    expect(second.merged[0].keys).toHaveLength(3)
    expect(applyFightEdits(fights, splitFight(second, MERGED_ID + second.merged[0].n))).toHaveLength(4)
    const gone = deleteFights(second, applyFightEdits(fights, second).slice(0, 1), fights)
    expect(applyFightEdits(fights, gone)).toHaveLength(1)
    expect(applyFightEdits(fights, restoreFights(gone))).toHaveLength(2)
    expect(mergeFights(EMPTY, all.slice(0, 1), fights)).toBe(EMPTY)
  })

  it("drops bad saved edits", () => {
    expect(readFightEdits(null)).toEqual(EMPTY)
    expect(readFightEdits({ hidden: ["1|a", 4, "zz", "1|a"], merged: [{ n: 1, keys: ["1|a"] }, { n: -1, keys: ["1|a", "2|b"] }, { n: 2, keys: ["1|a", "2|b"] }, { n: 3, keys: ["2|b", "3|c"] }, null] }))
      .toEqual({ hidden: ["1|a"], merged: [{ n: 2, keys: ["1|a", "2|b"] }] })
  })

  it("splits play sessions at a long gap", () => {
    const rows = applyFightEdits(play().fightSummaries(), EMPTY)
    expect(playSessions(rows, PLAY_GAP_MS).map((row) => row.rows.length)).toEqual([1, 3])
  })

  it("still finds and joins a fight after its lines were dropped", () => {
    const lines: string[] = []
    for (let i = 0; i < 60; i++) {
      const at = (s: number) => `[Mon Dec 21 ${String(12 + Math.floor((i * 60 + s) / 3600)).padStart(2, "0")}:${String(Math.floor(((i * 60 + s) % 3600) / 60)).padStart(2, "0")}:${String((i * 60 + s) % 60).padStart(2, "0")} 2026]`
      lines.push(`${at(0)} You slash a rat for 10 points of damage.`, `${at(5)} You slash a rat for 10 points of damage.`)
    }
    const session = play(lines.join("\n"))
    const rows = applyFightEdits(session.fightSummaries(), EMPTY).filter(listedFight)
    expect(new Set(rows.map((row) => row.id)).size).toBe(60)
    expect(new Set(rows.map((row) => row.key)).size).toBe(60)
    expect(session.detail(1)).toMatchObject({ scope: "fight", damage: 20 })
    const joined = session.detailOf([rows[0].id, rows[59].id], "both")
    expect(joined).toMatchObject({ damage: 40, duration: 10000, coverage: { fights: 2, detailed: 1, duration: 5000 } })
    expect(session.detail("session").coverage.duration).toBe(300000)
  })
})

describe("the host", () => {
  it("takes a deleted fight out of the totals, saves it, and brings it back", async () => {
    const { host, dir } = await open()
    const before = host.snapshot()
    expect(before.session).toMatchObject({ damage: 830, duration: 71000 })
    const bad = before.fights.find((fight) => fight.label === "a sarnak berserker")!
    const after = await host.command({ type: "delete-fights", ids: [bad.id] })
    expect(after).toMatchObject({ hiddenFights: 1, session: { damage: 820, duration: 60000 } })
    expect(after.fights.some((fight) => fight.id === bad.id)).toBe(false)
    const all = await host.command({ type: "select-fight", id: "session" })
    expect(all.meter.damage).toBe(820)
    expect(all.meter.actors.filter((actor) => actor.role !== "npc").reduce((sum, actor) => sum + actor.damage, 0)).toBe(820)
    expect(all.meter.lanes.melee).toBe(475)
    // The deleted fight can still grow, and it stays out of the totals while it does.
    appendFileSync(path.join(dir, "eqlog_Rahh_freeport.txt"), "[Mon Dec 21 21:10:12 2026] You slash a sarnak berserker for 50 points of damage.\n")
    await (host as unknown as { readFile(reset: boolean): Promise<void> }).readFile(false)
    expect(host.snapshot().meter.damage).toBe(820)
    host.flushSettings()
    host.close()
    const again = new Host({ userData: path.join(dir, "data"), dataDir: path.join(__dirname, "..", "data"), logPath: path.join(dir, "eqlog_Rahh_freeport.txt"), network: false })
    await again.start()
    await again.whenIdle()
    hosts.push({ host: again, dir })
    expect(again.snapshot().hiddenFights).toBe(1)
    expect((await again.command({ type: "restore-fights" })).session.damage).toBe(880)
  })

  it("selects a combined fight and compares it", async () => {
    const { host } = await open()
    const ids = host.snapshot().fights.filter((fight) => /recruit|courier/.test(fight.label)).map((fight) => fight.id)
    const merged = (await host.command({ type: "merge-fights", ids })).fights.find((fight) => fight.id > MERGED_ID)!
    const picked = await host.command({ type: "select-fight", id: merged.id })
    expect(picked).toMatchObject({ selected: merged.id, meter: { damage: 420, duration: 30000 } })
    expect(picked.meter.lines.length).toBeGreaterThan(5)
    const wolf = picked.fights.find((fight) => fight.label === "a scaled wolf")!
    const shown = (await host.command({ type: "set-compare", a: `fight:${wolf.key}`, b: `fight:${merged.key}` })).compare
    expect(shown.sideA?.damage).toBe(400)
    expect(shown.sideB?.damage).toBe(420)
    const plays = shown.options.filter((row) => row.group === "play")
    expect(plays).toHaveLength(2)
    expect((await host.command({ type: "set-compare", a: plays[1].id, b: "session" })).compare).toMatchObject({ sideA: { damage: 820 }, sideB: { damage: 830 } })
    expect((await host.command({ type: "set-compare", a: "fight:nope", b: null })).compare).toMatchObject({ a: null, sideA: null })
  })
})

describe("Discord text", () => {
  it("is one code block with your line, the player table, and the split", () => {
    const text = discordParse(play().detail(1), "Rahh", Date.UTC(2026, 0, 1))
    expect(text.startsWith("```\na scaled wolf | The Field of Bone\n")).toBe(true)
    expect(text.endsWith("\n```")).toBe(true)
    expect(text).toContain("Rahh: 13.3 DPS, 400 damage")
    expect(text).toContain("Melee 59% | Spell 23% | Proc 19%")
    expect(text).toContain("4.00 procs per minute")
  })

  it("lines up columns, cannot be broken out of, and fits one message", () => {
    expect(columns([["", "A"], ["DPS", "100"], ["Damage", "5"]])).toEqual(["          A", "DPS     100", "Damage    5"])
    expect(block(["a ``` b"]).match(/```/g)).toHaveLength(2)
    const long = block(Array.from({ length: 200 }, (_, i) => `row ${i} ${"x".repeat(40)}`))
    expect(long.length).toBeLessThanOrEqual(DISCORD_LIMIT)
    expect(long.endsWith("…\n```")).toBe(true)
  })

  it("uses your labels in a comparison", () => {
    const session = play()
    const text = discordCompare(parseStats("a", "wolf", session.detail(1)), parseStats("b", "sarnak", session.detail(2)), "Ykesha blade", "")
    expect(text).toContain("A: Ykesha blade\nB: sarnak")
    expect(text.length).toBeLessThanOrEqual(DISCORD_LIMIT)
  })
})
