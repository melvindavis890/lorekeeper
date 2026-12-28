import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

/**
 * Older-history scans of the files in `files`. `plan` is used up in order, then `rest` applies:
 * "open" fails the open, a number fails that read call, "ok" works.
 */
const scans = vi.hoisted(() => ({
  files: [] as string[],
  opens: [] as string[],
  plan: [] as ("ok" | "open" | number)[],
  rest: "ok" as "ok" | "open",
  gate: null as Promise<void> | null
}))

vi.mock("node:fs/promises", async (load) => {
  const real = await load<typeof import("node:fs/promises")>()
  const busy = () => Object.assign(new Error("EBUSY: resource busy or locked"), { code: "EBUSY" })
  const open = async (...args: Parameters<typeof real.open>) => {
    // The tail and the cut search open the same file, so the caller tells them apart.
    const file = String(args[0])
    if (!scans.files.includes(file) || !new Error().stack?.includes("scanLogPrefix")) return real.open(...args)
    scans.opens.push(file)
    const step = scans.plan.shift() ?? scans.rest
    if (step === "open") throw busy()
    const fh = await real.open(...args)
    let calls = 0
    return {
      read: async (buf: Buffer, offset: number, length: number, position: number) => {
        await scans.gate
        if (++calls === step) throw busy()
        return fh.read(buf, offset, length, position)
      },
      close: () => fh.close()
    }
  }
  return { ...real, open, default: { ...real, open } }
})

import { Host } from "../src/main/host"

const ROOT = path.join(__dirname, "..")
const MB = 1024 * 1024
const EOL = "\r\n"
/** The older part is a little under 3 MB, so its scan takes two reads of up to 2 MB. */
const SIZE = 4 * MB
const TAIL = 1.2 * MB
const ROUNDS = 60
const FAILED = "Older history could not be read."

let dir = ""
let hosts: Host[] = []

beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "chron-history-retry-"))
})

afterEach(() => {
  Object.assign(scans, { files: [], opens: [], plan: [], rest: "ok", gate: null })
  for (const host of hosts) host.close()
  hosts = []
  rmSync(dir, { recursive: true, force: true })
})

const at = (sec: number, body: string) => {
  const two = (n: number) => String(n).padStart(2, "0")
  return `[Wed Dec 16 ${two(8 + Math.floor(sec / 3600))}:${two(Math.floor(sec / 60) % 60)}:${two(sec % 60)} 2026] ${body}`
}

/** The only zone line is at the top, so the tail depends on older history for its zone. */
function playLog(rounds = ROUNDS, size = SIZE): string {
  const filler = `You say, '${"padding ".repeat(20)}'`
  const each = Math.ceil(size / rounds / (at(0, filler).length + EOL.length))
  const lines = [at(0, "You have entered East Commonlands.")]
  for (let i = 0; i < rounds; i++) {
    const t = 60 + i * 60
    lines.push(
      at(t, `Mira tells you, 'old ${i}'`),
      at(t + 1, "You slash a decaying skeleton for 100 points of damage."),
      at(t + 2, "You have slain a decaying skeleton!"),
      at(t + 2, "You gain experience! (1.000%)"),
      at(t + 3, "--You have looted a Bone Chips from a decaying skeleton's corpse.--"),
      at(t + 4, "You receive 1 platinum, 2 gold from the corpse.")
    )
    if (i % 5 === 0) lines.push(at(t + 5, "You begin casting Spirit of Wolf."), at(t + 20 + (i % 7), "Your Spirit of Wolf spell has worn off."))
    if (i % 20 === 10) lines.push(at(t + 30, "Trakanon hits YOU for 900 points of damage."), at(t + 30, "You have been slain by Trakanon!"))
    lines.push(...Array<string>(each).fill(at(t + 31, filler)))
  }
  return lines.join(EOL) + EOL
}

const LIVE = [
  at(3700, "Joan tells you, 'live'"),
  at(3701, "You slash a decaying skeleton for 100 points of damage."),
  at(3702, "You have slain a decaying skeleton!"),
  at(3702, "You gain experience! (1.000%)")
].join(EOL) + EOL

function writeLog(name: string, body: string): string {
  const log = path.join(dir, name)
  writeFileSync(log, body)
  return log
}

function makeHost(log: string, settings: Record<string, unknown> = {}): Host {
  const userData = path.join(dir, `user-${hosts.length}`)
  mkdirSync(userData)
  writeFileSync(path.join(userData, "settings.json"), JSON.stringify(settings))
  const host = new Host({ userData, dataDir: path.join(ROOT, "data"), logPath: log, network: false, maxRead: TAIL })
  hosts.push(host)
  return host
}

type Inner = {
  castCounts: Map<string, number>
  book: { all: () => { base: string; samples: number[] }[] }
  spawns: { saved: () => { timers: { id: string }[] } }
  settings: { spawnBook: { gaps: unknown } }
  tells: { absorb: (older: unknown) => void }
}
const inner = (host: Host) => host as unknown as Inner
const tells = (host: Host) => host.snapshot().tells.messages.map((row) => row.message)
const failed = (host: Host) => host.snapshot().alerts.filter((row) => row.startsWith(FAILED)).length

/** Every total older history adds to. One line missed or counted twice shows in here. */
function totals(host: Host) {
  const snap = host.snapshot()
  // Counters that say how often the view was built, not what it holds.
  const { revision: _revision, stamp: _stamp, ...progression } = snap.progression
  return {
    tells: tells(host),
    session: snap.session,
    zone: snap.zone,
    coin: snap.coin,
    loot: snap.loot.map((row) => [row.t, row.item, row.count, row.zone, row.sessionId]),
    farm: snap.farm,
    progression,
    fights: snap.fightCount,
    deaths: snap.deaths.list,
    spawns: inner(host).spawns.saved().timers,
    learned: inner(host).settings.spawnBook.gaps,
    casts: [...inner(host).castCounts].sort(),
    durations: inner(host).book.all()
  }
}

async function loaded(host: Host, count: number) {
  await vi.waitFor(() => {
    const snap = host.snapshot()
    expect(snap.reading || snap.historyLoading).toBe(false)
    expect(tells(host)).toHaveLength(count)
  }, { timeout: 15000, interval: 25 })
}

/** Start with a failing scan, and stop where it has given up and the retry has not begun. */
async function startFailed(log: string, step: "open" | number, settings: Record<string, unknown> = {}) {
  scans.files = [log]
  scans.plan = [step]
  scans.rest = "open"
  const host = makeHost(log, settings)
  await host.start()
  await host.whenHistoryIdle()
  expect(failed(host)).toBe(1)
  return host
}

async function cleanTotals(log: string, count: number, settings: Record<string, unknown> = {}) {
  const host = makeHost(log, settings)
  await host.start()
  await loaded(host, count)
  const out = totals(host)
  host.close()
  return out
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

describe("older history after a failed scan", { timeout: 40000 }, () => {
  it("covers every kind of total in the test log", async () => {
    const clean = await cleanTotals(writeLog("eqlog_Rahh_freeport.txt", playLog()), ROUNDS)
    expect(clean.session).toMatchObject({ damage: ROUNDS * 100, kills: ROUNDS, xpPct: ROUNDS })
    expect(clean.loot).toHaveLength(ROUNDS)
    expect(clean.farm.totals.kills).toBe(ROUNDS)
    expect(clean.progression.zones.map((row) => [row.label, row.xpEvents])).toEqual([["East Commonlands", ROUNDS]])
    expect(clean.deaths).toHaveLength(3)
    expect(clean.casts).toEqual([["spirit of wolf", 12]])
    expect(clean.durations.flatMap((row) => row.samples)).toHaveLength(12)
  })

  it.each([
    ["the log cannot be opened", ["open"]],
    ["the first block cannot be read", [1]],
    ["the scan fails partway", [2]],
    ["it fails several ways in a row", [2, "open"]]
  ] as [string, ("open" | number)[]][])("matches a clean load when %s", async (_name, plan) => {
    const log = writeLog("eqlog_Rahh_freeport.txt", playLog())
    const clean = await cleanTotals(log, ROUNDS)
    scans.files = [log]
    scans.plan = [...plan]
    const host = makeHost(log)
    await host.start()
    await host.whenHistoryIdle()
    expect(failed(host)).toBe(1)
    expect(host.snapshot()).toMatchObject({ historyLoading: false, historyProgress: 0 })
    expect(tells(host).length).toBeLessThan(ROUNDS)
    await loaded(host, ROUNDS)
    expect(totals(host)).toEqual(clean)
    expect(failed(host)).toBe(0)
    expect(host.snapshot().historyProgress).toBe(100)
    // Another pass would start on the next poll.
    await pause(1300)
    expect(scans.opens).toHaveLength(plan.length + 1)
    expect(totals(host)).toEqual(clean)
  })

  it("keeps the notice and the first lines' zone open while new lines arrive before the retry", async () => {
    const body = playLog()
    const grown = writeLog("eqlog_Rahh_bertox.txt", body)
    const quiet = makeHost(grown)
    await quiet.start()
    await loaded(quiet, ROUNDS)
    appendFileSync(grown, LIVE)
    await loaded(quiet, ROUNDS + 1)
    const clean = totals(quiet)
    quiet.close()

    const log = writeLog("eqlog_Rahh_freeport.txt", body)
    const host = await startFailed(log, 2)
    appendFileSync(log, LIVE)
    await vi.waitFor(() => expect(tells(host).at(-1)).toBe("live"), { timeout: 5000, interval: 10 })
    await host.whenIdle()
    expect(failed(host)).toBe(1)
    scans.rest = "ok"
    await loaded(host, ROUNDS + 1)
    expect(totals(host)).toEqual(clean)
    expect(failed(host)).toBe(0)
  })

  it("shows progress while the retry runs", async () => {
    const log = writeLog("eqlog_Rahh_freeport.txt", playLog())
    const host = await startFailed(log, "open")
    let open = () => {}
    scans.gate = new Promise((resolve) => { open = resolve })
    scans.rest = "ok"
    await vi.waitFor(() => expect(host.snapshot().historyLoading).toBe(true), { timeout: 5000, interval: 10 })
    expect(host.snapshot().historyProgress).toBe(0)
    // Not recovered yet.
    expect(failed(host)).toBe(1)
    open()
    await loaded(host, ROUNDS)
    expect(host.snapshot().historyProgress).toBe(100)
    expect(failed(host)).toBe(0)
  })

  it("waits longer between tries while the scan keeps failing", async () => {
    const log = writeLog("eqlog_Rahh_freeport.txt", playLog())
    await startFailed(log, "open")
    await pause(5500)
    // Polls 1 and 3 retry. The next one is poll 7.
    expect(scans.opens.length).toBeGreaterThan(1)
    expect(scans.opens.length).toBeLessThanOrEqual(3)
  })

  it("does not run again after a failure while its totals are being added", async () => {
    const log = writeLog("eqlog_Rahh_freeport.txt", playLog())
    scans.files = [log]
    const host = makeHost(log)
    await host.start()
    inner(host).tells.absorb = () => { throw new Error("bad merge") }
    await host.whenHistoryIdle()
    expect(failed(host)).toBe(1)
    await pause(1300)
    expect(scans.opens).toHaveLength(1)
    expect(host.snapshot().session.kills).toBe(ROUNDS)
  })
})

describe("a pending retry is dropped", { timeout: 40000 }, () => {
  it("when another log is picked", async () => {
    const first = writeLog("eqlog_Rahh_freeport.txt", playLog())
    const second = writeLog("eqlog_Zed_freeport.txt", playLog(40))
    const clean = await cleanTotals(second, 40)
    const host = await startFailed(first, 2)
    await host.command({ type: "select-log", path: second })
    expect(failed(host)).toBe(0)
    scans.opens = []
    scans.rest = "ok"
    await loaded(host, 40)
    await pause(1300)
    expect(scans.opens).toEqual([])
    expect(totals(host)).toEqual(clean)
  })

  it("when another log is picked while the retry is running", async () => {
    const first = writeLog("eqlog_Rahh_freeport.txt", playLog())
    const second = writeLog("eqlog_Zed_freeport.txt", playLog(40))
    const clean = await cleanTotals(second, 40)
    const host = await startFailed(first, 2)
    let open = () => {}
    scans.gate = new Promise((resolve) => { open = resolve })
    scans.plan = [2]
    await vi.waitFor(() => expect(host.snapshot().historyLoading).toBe(true), { timeout: 5000, interval: 10 })
    await host.command({ type: "select-log", path: second })
    open()
    scans.opens = []
    await loaded(host, 40)
    await pause(1300)
    expect(scans.opens).toEqual([])
    expect(failed(host)).toBe(0)
    expect(totals(host)).toEqual(clean)
  })

  it("when history is set to 40mb, which settles the first lines' zone", async () => {
    const log = writeLog("eqlog_Rahh_freeport.txt", playLog())
    const count = await (async () => {
      const host = makeHost(log, { history: "40mb" })
      await host.start()
      // A reload reads the saved timings and then the same lines again, so durations are not compared here.
      const out = { n: tells(host).length, clean: { ...totals(host), durations: [] } }
      host.close()
      return out
    })()
    const host = await startFailed(log, 2)
    await host.command({ type: "set-history", mode: "40mb" })
    scans.opens = []
    scans.rest = "ok"
    await pause(1300)
    expect(scans.opens).toEqual([])
    expect(tells(host)).toHaveLength(count.n)
    expect(failed(host)).toBe(0)
    expect(host.snapshot().historyLoading).toBe(false)
    expect({ ...totals(host), durations: [] }).toEqual(count.clean)
    // A zone line after that must not claim the lines before it.
    appendFileSync(log, [at(3700, "You have entered Lake of Ill Omen."), at(3701, "You gain experience! (1.000%)")].join(EOL) + EOL)
    await vi.waitFor(() => expect(host.snapshot().zone).toBe("Lake of Ill Omen"), { timeout: 5000, interval: 25 })
    const zones = Object.fromEntries(host.snapshot().progression.zones.map((row) => [row.label, row.xpEvents]))
    expect(zones).toEqual({ "Unknown zone": count.n, "Lake of Ill Omen": 1 })
  })

  it("when the log is replaced by a shorter one", async () => {
    const log = writeLog("eqlog_Rahh_freeport.txt", playLog())
    const host = await startFailed(log, 2)
    scans.opens = []
    scans.rest = "ok"
    writeFileSync(log, playLog(2, 5000))
    await loaded(host, 2)
    await pause(1300)
    expect(scans.opens).toEqual([])
    expect(failed(host)).toBe(0)
    expect(host.snapshot().session.kills).toBe(2)
  })

  it("when the app closes", async () => {
    const host = await startFailed(writeLog("eqlog_Rahh_freeport.txt", playLog()), 2)
    host.close()
    scans.opens = []
    await pause(1300)
    expect(scans.opens).toEqual([])
  })
})
