import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { Host } from "../src/main/host"
import { mergeFights, readFightEdits, restoreFights } from "../src/shared/fightEdits"
import { Session } from "../src/shared/fold"
import { markOldEdits, moveOldEdits } from "../src/shared/oldFights"
import { parseLog } from "../src/shared/parse"
import { STAMP_CLOCK } from "../src/shared/stampClock"
import { parseTimestamp } from "../src/shared/text"

const line = (clock: string, body: string) => `[Sat Jan 02 ${clock} 2027] ${body}`
const at = (clock: string) => parseTimestamp(`Sat Jan 02 ${clock} 2027`)

// 1.1.11 drew two fights here: the hag's pet never died, so the bat and the wolf joined the hag, and
// `frenzies on` named its target "on a bear". Today this is four. Every line is invented.
const LOG = [
  line("12:00:00", "You slash a swamp hag for 60 points of damage."),
  line("12:00:03", "You slash a swamp hag for 40 points of damage."),
  line("12:00:03", "You slash a swamp hag pet for 5 points of damage."),
  line("12:00:04", "You have slain a swamp hag!"),
  line("12:00:07", "You slash a cave bat for 120 points of damage."),
  line("12:00:11", "You slash a cave bat for 80 points of damage."),
  line("12:00:12", "You have slain a cave bat!"),
  line("12:00:16", "You slash a gray wolf for 170 points of damage."),
  line("12:00:20", "You slash a gray wolf for 130 points of damage."),
  line("12:00:21", "You have slain a gray wolf!"),
  line("12:05:00", "Gabann told you, 'Attacking a bear Master.'"),
  line("12:05:01", "Gabann frenzies on a bear for 400 points of damage."),
  line("12:05:05", "Gabann frenzies on a bear for 400 points of damage."),
  line("12:05:06", "You have slain a bear!"),
  line("12:10:00", "You slash a rat for 25 points of damage."),
  line("12:10:04", "You slash a rat for 25 points of damage."),
  line("12:10:05", "You have slain a rat!")
]
const HAG = `${at("12:00:00")}|a swamp hag`
const BEAR = `${at("12:05:01")}|on a bear`
const RAT = `${at("12:10:00")}|a rat`

let dir = ""
beforeEach(() => { dir = mkdtempSync(path.join(tmpdir(), "lk-old-fights-")) })
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const settingsFile = () => path.join(dir, "user", "settings.json")
const savedEdits = () => (JSON.parse(readFileSync(settingsFile(), "utf8")) as { fightEdits: unknown }).fightEdits

async function open(lines: string[], opts: { eol?: string; maxRead?: number } = {}) {
  const log = path.join(dir, "eqlog_Tessa_testserver.txt")
  writeFileSync(log, lines.map((row) => row + (opts.eol ?? "\n")).join(""))
  const host = new Host({ userData: path.join(dir, "user"), dataDir: path.resolve("data"), network: false, logPath: log, maxRead: opts.maxRead })
  await host.start()
  await host.whenIdle()
  await host.whenHistoryIdle()
  return host
}
function saveOld(fightEdits: object) {
  mkdirSync(path.join(dir, "user"), { recursive: true })
  writeFileSync(settingsFile(), JSON.stringify({ stampClock: STAMP_CLOCK, fightEdits }))
}
const labels = (host: Host) => host.snapshot().fights.map((fight) => fight.label).reverse()

describe("fight edits saved by 1.1.11", () => {
  it("replays the fights that version drew", () => {
    const session = new Session("Tessa", [])
    session.traceOldFights()
    session.ingest(parseLog(LOG.join("\n")))
    expect(session.tracedFights().map((fight) => fight.key)).toEqual([HAG, BEAR, RAT])
    expect(session.fightSummaries().map((fight) => fight.label)).toEqual(["a swamp hag", "a cave bat", "a gray wolf", "a bear", "a rat"])
  })

  it.each(["\n", "\r\n"])("keeps every part of a deleted fight deleted, also after a restart (%j)", async (eol) => {
    saveOld({ hidden: [HAG, BEAR], merged: [] })
    const host = await open(LOG, { eol })
    expect(labels(host)).toEqual(["a rat"])
    host.flushSettings()
    host.close()
    const moved = [`${HAG}|1`, `${at("12:00:07")}|a cave bat|1`, `${at("12:00:16")}|a gray wolf|1`, `${at("12:05:01")}|a bear|1`]
    expect(savedEdits()).toEqual({ hidden: moved, merged: [] })
    const again = await open(LOG, { eol })
    expect(labels(again)).toEqual(["a rat"])
    again.close()
  })

  it("keeps every part of a combined fight combined", async () => {
    saveOld({ hidden: [], merged: [{ n: 3, keys: [HAG, RAT] }] })
    const host = await open(LOG)
    const rows = [...host.snapshot().fights].reverse()
    expect(rows.map((fight) => [fight.label, fight.damage])).toEqual([["a bear", 800], ["a gray wolf + 3 more", 655]])
    host.close()
  })

  it("moves edits that sit in older history on a long log", async () => {
    saveOld({ hidden: [HAG], merged: [] })
    const quiet = Array.from({ length: 400 }, (_, i) => line("12:20:00", `You say, 'padding ${i}'`))
    const host = await open([...LOG, ...quiet, line("12:30:00", "You slash a snake for 10 points of damage."), line("12:30:05", "You slash a snake for 10 points of damage.")], { maxRead: 2000 })
    expect(labels(host)).toEqual(["a bear", "a rat", "a snake"])
    host.close()
  })

  it("leaves edits made under today's rules alone", async () => {
    const host = await open(LOG)
    const hag = host.snapshot().fights.find((fight) => fight.label === "a swamp hag")!
    await host.command({ type: "delete-fights", ids: [hag.id] })
    host.flushSettings()
    host.close()
    const again = await open(LOG)
    expect(labels(again)).toEqual(["a cave bat", "a gray wolf", "a bear", "a rat"])
    again.close()
  })

  it("holds on to a key whose fight is not in the log", () => {
    const edits = readFightEdits({ hidden: [HAG, RAT], merged: [], old: [HAG, RAT, "9|not saved"] })
    expect(edits.old).toEqual([HAG, RAT])
    const fights = [{ key: RAT, start: at("12:10:00"), end: at("12:10:03") }] as unknown as Parameters<typeof moveOldEdits>[2]
    const moved = moveOldEdits(edits, [{ key: RAT, start: at("12:10:00"), end: at("12:10:03") }], fights)
    expect(moved).toEqual({ hidden: [HAG, RAT], merged: [], old: [HAG] })
    expect(mergeFights(moved, [], []).old).toEqual([HAG])
    expect(restoreFights(moved)).toEqual({ hidden: [], merged: [] })
  })

  it("marks each character's edits once", () => {
    const raw: Record<string, unknown> = { fightEdits: { hidden: [RAT], merged: [] }, characters: { a: { fightEdits: { hidden: [], merged: [{ n: 1, keys: [HAG, BEAR] }] } }, b: null } }
    markOldEdits(raw)
    const want = { fightRules: 2, fightEdits: { hidden: [RAT], merged: [], old: [RAT] }, characters: { a: { fightEdits: { hidden: [], merged: [{ n: 1, keys: [HAG, BEAR] }], old: [HAG, BEAR] } }, b: null } }
    expect(raw).toEqual(want)
    markOldEdits(raw)
    expect(raw).toEqual(want)
  })
})
