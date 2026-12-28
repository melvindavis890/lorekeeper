import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { Host } from "../src/main/host"
import { FarmMeter } from "../src/shared/farm"
import { parseLine } from "../src/shared/parse"

const ROOT = path.join(__dirname, "..")
const EOL = "\r\n"
const ROUNDS = 60
const BREAK_SEC = 9000

let dir = ""
let hosts: Host[] = []

beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "chron-farm-long-"))
})

afterEach(() => {
  for (const host of hosts) host.close()
  hosts = []
  rmSync(dir, { recursive: true, force: true })
})

const at = (sec: number, body: string) => {
  const two = (n: number) => String(n).padStart(2, "0")
  return `[Wed Dec 16 ${two(8 + Math.floor(sec / 3600))}:${two(Math.floor(sec / 60) % 60)}:${two(sec % 60)} 2026] ${body}`
}

interface LogOpts {
  /** A break of 2.5 hours comes before this round. */
  breakAt?: number
  /** A login line comes before this round. */
  loginAt?: number
  /** A zone line comes before each of these rounds. */
  zones?: Record<number, string>
}

/** About 240 KB. One kill, one XP line, one coin line, and one drop a minute, with other lines between them. */
function playLog(opts: LogOpts = {}): string {
  const lines = [at(0, "You have entered East Commonlands.")]
  for (let i = 0; i < ROUNDS; i++) {
    const t = 60 + i * 60 + (opts.breakAt != null && i >= opts.breakAt ? BREAK_SEC : 0)
    if (i === opts.loginAt) lines.push(at(t - 5, "Welcome to EverQuest Legends!"))
    if (opts.zones?.[i]) lines.push(at(t - 4, `You have entered ${opts.zones[i]}.`))
    lines.push(
      at(t, "You slash a decaying skeleton for 100 points of damage."),
      at(t + 7, "You have slain a decaying skeleton!"),
      at(t + 7, "You gain experience! (1.000%)"),
      at(t + 11, "You receive 1 platinum, 2 gold from the corpse."),
      at(t + 13, i % 3 ? "--You have looted a Bone Chips from a decaying skeleton's corpse.--" : "--You have looted 2 Mote of Potential from a decaying skeleton's corpse.--")
    )
    for (let n = 0; n < 24; n++) lines.push(at(t + 14 + n, `You slash a rat for ${n + 1} points of damage. ${n % 2 ? "" : "(Critical)"}`.trim()), at(t + 14 + n, `You say, '${"padding ".repeat(5)}'`))
  }
  return lines.join(EOL) + EOL
}

function writeLog(body: string): string {
  const log = path.join(dir, "eqlog_Rahh_freeport.txt")
  writeFileSync(log, body)
  return log
}

function makeHost(log: string, maxRead?: number): Host {
  const userData = path.join(dir, `user-${hosts.length}`)
  mkdirSync(userData)
  const host = new Host({ userData, dataDir: path.join(ROOT, "data"), logPath: log, network: false, maxRead })
  hosts.push(host)
  return host
}

const loaded = (host: Host) => vi.waitFor(() => {
  const snap = host.snapshot()
  expect(snap.reading || snap.historyLoading).toBe(false)
}, { timeout: 8000, interval: 10 })

async function farmOf(log: string, maxRead?: number) {
  const host = makeHost(log, maxRead)
  await host.start()
  expect(host.snapshot().historyLoading).toBe(maxRead != null)
  await loaded(host)
  const farm = host.snapshot().farm
  host.close()
  return farm
}

/** The meter must not depend on where the log was cut, so try cuts through the whole file. */
async function expectSameAtEveryCut(body: string, kills: number) {
  const log = writeLog(body)
  const whole = await farmOf(log)
  expect(whole.totals.kills).toBe(kills)
  const size = Buffer.byteLength(body)
  for (let part = 1; part <= 11; part++) {
    const farm = await farmOf(log, Math.floor((size * part) / 12) + part * 37)
    expect(farm, `newest ${part} of 12 parts read first`).toEqual(whole)
  }
}

describe("farm meter on a log over the tail limit", { timeout: 40000 }, () => {
  it("counts the whole session once, wherever the log is cut", async () => {
    await expectSameAtEveryCut(playLog(), ROUNDS)
  })

  it("keeps each zone's share when the session moves between zones", async () => {
    await expectSameAtEveryCut(playLog({ zones: { 20: "Lake of Ill Omen", 45: "The Field of Bone" } }), ROUNDS)
  })

  it("keeps play from before a long break out", async () => {
    await expectSameAtEveryCut(playLog({ breakAt: 40 }), 20)
  })

  it("keeps play from before a login out", async () => {
    await expectSameAtEveryCut(playLog({ loginAt: 40 }), 20)
  })

  it("counts new lines once after older history is in", async () => {
    const body = playLog()
    const log = writeLog(body)
    const host = makeHost(log, 80_000)
    await host.start()
    await loaded(host)
    const live = [at(3700, "You have slain a decaying skeleton!"), at(3701, "You gain experience! (1.000%)")].join(EOL) + EOL
    appendFileSync(log, live)
    await vi.waitFor(() => expect(host.snapshot().farm.totals.kills).toBe(ROUNDS + 1), { timeout: 5000, interval: 25 })
    expect(host.snapshot().farm).toEqual(await farmOf(log))
  })

  it("stays reset when it was reset while older history was loading", async () => {
    const host = makeHost(writeLog(playLog()), 80_000)
    await host.start()
    expect(host.snapshot().historyLoading).toBe(true)
    await host.command({ type: "farm", action: "reset" })
    await loaded(host)
    const farm = host.snapshot().farm
    expect(farm.totals.kills).toBe(0)
    expect(farm.totals.activeMs).toBe(0)
    expect(farm.zone).toBe("East Commonlands")
  })

  it("stays paused and still counts the session when it was paused while older history was loading", async () => {
    const log = writeLog(playLog())
    const host = makeHost(log, 80_000)
    await host.start()
    expect(host.snapshot().historyLoading).toBe(true)
    await host.command({ type: "farm", action: "pause" })
    await loaded(host)
    const farm = host.snapshot().farm
    const whole = await farmOf(log)
    expect(farm).toEqual({ ...whole, state: "paused", pausedAt: whole.lastT })
  })
})

describe("adding an older meter", () => {
  const KILL = "You have slain a decaying skeleton!"
  const feed = (rows: [number, string][], meter = new FarmMeter()) => {
    for (const [sec, body] of rows) {
      const ev = parseLine(at(sec, body))
      if (!ev) throw new Error(`did not parse: ${body}`)
      meter.note(ev, { kill: ev.kind === "death" })
    }
    return meter
  }

  /** Each case is one log with a cut in it. `rows` before `cut` are the older part. */
  const cases: [string, [number, string][], number][] = [
    ["counts the time across the cut", [[0, "You have entered East Commonlands."], [60, KILL], [240, KILL], [300, KILL]], 2],
    ["keeps an AFK gap across the cut out of active time", [[0, "You have entered East Commonlands."], [60, KILL], [900, KILL], [960, KILL]], 2],
    ["gives the time across the cut to the zone just entered", [[0, "You have entered East Commonlands."], [60, KILL], [120, "You have entered Lake of Ill Omen."], [180, KILL]], 2],
    ["starts at the cut when the break is there", [[0, "You have entered East Commonlands."], [60, KILL], [4000, KILL], [4060, KILL]], 2],
    ["starts at a login that opens the newer part", [[0, "You have entered East Commonlands."], [60, KILL], [120, "Welcome to EverQuest Legends!"], [180, KILL]], 2],
    ["takes the older meter when the newer part has nothing to count", [[0, "You have entered East Commonlands."], [60, KILL]], 2]
  ]
  it.each(cases)("%s", (_name, rows, cut) => {
    const live = feed(rows.slice(cut))
    live.absorb(feed(rows.slice(0, cut)))
    expect(live.view()).toEqual(feed(rows).view())
    // The next line carries on from the same place.
    const next: [number, string][] = [[rows.at(-1)![0] + 60, KILL]]
    expect(feed(next, live).view()).toEqual(feed([...rows, ...next]).view())
  })

  it("does not count a paused stretch after older history is added", () => {
    const live = feed([[120, KILL]])
    live.pause()
    feed([[180, KILL]], live)
    live.absorb(feed([[0, "You have entered East Commonlands."], [60, KILL]]))
    live.resume()
    feed([[240, KILL], [300, KILL]], live)
    expect(live.view().totals).toMatchObject({ kills: 4, activeMs: 180_000 })
  })
})
