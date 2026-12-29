import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

/** Steps to run as one file is opened, by open number, before that open reads anything. */
const during = vi.hoisted(() => ({ file: "", opens: 0, steps: {} as Record<number, () => Promise<void> | void>, late: 0, next: () => {} }))
/** Set `during.late` to an open number to make the disk answer that open only after the one that follows it. */
/** The first open finds the line at the cut. The second reads the tail, and the third scans the older history. */
const TAIL_OPEN = 2
const HISTORY_OPEN = 3

vi.mock("node:fs/promises", async (load) => {
  const real = await load<typeof import("node:fs/promises")>()
  const open = async (...args: Parameters<typeof real.open>) => {
    // Count the call, not its result. The history scan and a queued tail read open the file back to back,
    // and the disk may answer them in either order.
    const nth = String(args[0]) === during.file ? ++during.opens : 0
    const following = nth && nth === during.late ? new Promise<void>((resolve) => { during.next = resolve }) : null
    const fh = await real.open(...args)
    if (nth && nth === during.late + 1) during.next()
    await following
    if (nth) await during.steps[nth]?.()
    return fh
  }
  return { ...real, open, default: { ...real, open } }
})

import { Host } from "../src/main/host"

const ROOT = path.join(__dirname, "..")
const EOL = "\r\n"
const TAIL = 300_000
const ROUNDS = 60

let dir = ""
let hosts: Host[] = []

beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "chron-history-grow-"))
})

afterEach(() => {
  during.file = ""
  during.opens = 0
  during.steps = {}
  during.late = 0
  for (const host of hosts) host.close()
  hosts = []
  rmSync(dir, { recursive: true, force: true })
})

const at = (sec: number, body: string) => {
  const two = (n: number) => String(n).padStart(2, "0")
  return `[Wed Dec 16 ${two(8 + Math.floor(sec / 3600))}:${two(Math.floor(sec / 60) % 60)}:${two(sec % 60)} 2026] ${body}`
}

/** About 900 KB. The only zone line is at the top, so the tail depends on the older history for its zone. */
function playLog(): string {
  const lines = [at(0, "You have entered East Commonlands.")]
  for (let i = 0; i < ROUNDS; i++) {
    const t = 60 + i * 60
    lines.push(
      at(t, `Mira tells you, 'old ${i}'`),
      at(t + 1, "You slash a decaying skeleton for 100 points of damage."),
      at(t + 2, "You have slain a decaying skeleton!"),
      at(t + 2, "You gain experience! (1.000%)"),
      at(t + 3, "--You have looted a Bone Chips from a decaying skeleton's corpse.--"),
      at(t + 4, "You receive 1 platinum, 2 gold from the corpse."),
      ...Array<string>(100).fill(at(t + 5, `You say, '${"padding ".repeat(14)}'`))
    )
  }
  return lines.join(EOL) + EOL
}

const LIVE = [
  at(3670, "Joan tells you, 'live'"),
  at(3671, "You slash a decaying skeleton for 100 points of damage."),
  at(3672, "You have slain a decaying skeleton!"),
  at(3672, "You gain experience! (1.000%)")
].join(EOL) + EOL

function writeLog(name: string, body: string): string {
  const log = path.join(dir, name)
  writeFileSync(log, body)
  return log
}

function makeHost(log: string): Host {
  const userData = path.join(dir, `user-${hosts.length}`)
  mkdirSync(userData)
  const host = new Host({ userData, dataDir: path.join(ROOT, "data"), logPath: log, network: false, maxRead: TAIL })
  hosts.push(host)
  return host
}

type Inner = { readFile: (reset: boolean) => Promise<void>; readQueued: string | null }
const inner = (host: Host) => host as unknown as Inner
const tells = (host: Host) => host.snapshot().tells.messages.map((row) => row.message)

/** Totals built from log lines. One line missed or read twice shows here. */
function totals(host: Host) {
  const snap = host.snapshot()
  return {
    tells: tells(host),
    damage: snap.session.damage,
    kills: snap.session.kills,
    xp: snap.session.xpPct,
    coin: snap.coin,
    loot: snap.loot.map((row) => [row.t, row.item, row.count, row.zone]),
    progression: snap.progression
  }
}

async function settled(host: Host) {
  await vi.waitFor(() => {
    const snap = host.snapshot()
    expect(snap.reading || snap.historyLoading).toBe(false)
    expect(tells(host).at(-1)).toBe("live")
  }, { timeout: 8000, interval: 25 })
  await host.whenIdle()
}

/** The same lines when the log only grows after everything has loaded. */
async function quietTotals() {
  const log = writeLog("eqlog_Rahh_bertox.txt", playLog())
  const host = makeHost(log)
  await host.start()
  await vi.waitFor(() => {
    expect(host.snapshot().historyLoading).toBe(false)
    expect(tells(host)).toHaveLength(ROUNDS)
  }, { timeout: 8000, interval: 25 })
  appendFileSync(log, LIVE)
  await settled(host)
  return totals(host)
}

describe("older history while the log grows", { timeout: 30000 }, () => {
  it("loads once when lines arrive during the first read", async () => {
    const quiet = await quietTotals()
    expect(quiet.tells).toHaveLength(ROUNDS + 1)
    expect(quiet.damage).toBe((ROUNDS + 1) * 100)
    const log = writeLog("eqlog_Rahh_freeport.txt", playLog())
    const host = makeHost(log)
    during.file = log
    during.steps[TAIL_OPEN] = () => {
      appendFileSync(log, LIVE)
      void inner(host).readFile(false)
      expect(inner(host).readQueued).toBe("tail")
    }
    await host.start()
    await settled(host)
    expect(totals(host)).toEqual(quiet)
    // A second pass would start on the next poll.
    await new Promise((resolve) => setTimeout(resolve, 1300))
    expect(host.snapshot().historyLoading).toBe(false)
    expect(totals(host)).toEqual(quiet)
  })

  it("loads when the file watcher sees the growth", async () => {
    const log = writeLog("eqlog_Rahh_freeport.txt", playLog())
    const host = makeHost(log)
    during.file = log
    during.steps[TAIL_OPEN] = async () => {
      appendFileSync(log, LIVE)
      await vi.waitFor(() => expect(inner(host).readQueued).toBe("tail"), { timeout: 5000, interval: 10 })
    }
    await host.start()
    await settled(host)
    expect(tells(host)).toEqual([...Array.from({ length: ROUNDS }, (_, i) => `old ${i}`), "live"])
  })

  it.each([["first", 0], ["last", HISTORY_OPEN]])("shows the new lines before older history is in, and keeps its zone, when the history file opens %s", async (_order, late) => {
    const quiet = await quietTotals()
    const log = writeLog("eqlog_Rahh_freeport.txt", playLog())
    const host = makeHost(log)
    let held: string[] = []
    during.file = log
    during.late = late
    during.steps[TAIL_OPEN] = () => {
      appendFileSync(log, LIVE)
      void inner(host).readFile(false)
    }
    during.steps[HISTORY_OPEN] = async () => {
      // The queued tail read started right after this one, and reads the new lines before history goes on.
      await host.whenIdle()
      expect(tells(host).at(-1)).toBe("live")
      expect(host.snapshot().historyLoading).toBe(true)
      held = tells(host)
    }
    await host.start()
    await settled(host)
    expect(held.length).toBeGreaterThan(1)
    expect(held.length).toBeLessThan(ROUNDS)
    expect(totals(host)).toEqual(quiet)
  })
})
