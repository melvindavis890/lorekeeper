import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { Host } from "../src/main/host"

const ROOT = path.join(__dirname, "..")
const EOL = "\r\n"
/** The log is about 900 KB, so the newest third is the tail and the rest is older history. */
const TAIL = 300_000
const ROUNDS = 60
const BREAK_SEC = 9000

let dir = ""
let hosts: Host[] = []

beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "chron-session-break-"))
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

/** One XP gain, one skill-up, and one mote a minute. `breakAt` opens a long break before that round, `loginAt` a login line. */
function playLog(opts: { breakAt?: number; loginAt?: number } = {}): string {
  const lines = [at(0, "You have entered East Commonlands.")]
  for (let i = 0; i < ROUNDS; i++) {
    const t = 60 + i * 60 + (opts.breakAt != null && i >= opts.breakAt ? BREAK_SEC : 0)
    if (i === opts.loginAt) lines.push(at(t - 10, "Welcome to EverQuest Legends!"))
    lines.push(
      at(t, "You gain experience! (1.000%)"),
      at(t + 1, `You have become better at Baking! (${i + 1})`),
      at(t + 2, "--You have looted a Mote of Potential from a decaying skeleton's corpse.--"),
      ...Array<string>(100).fill(at(t + 5, `You say, '${"padding ".repeat(14)}'`))
    )
  }
  return lines.join(EOL) + EOL
}

async function progression(log: string, maxRead?: number) {
  const userData = path.join(dir, `user-${hosts.length}`)
  mkdirSync(userData)
  const host = new Host({ userData, dataDir: path.join(ROOT, "data"), logPath: log, network: false, maxRead })
  hosts.push(host)
  await host.start()
  expect(host.snapshot().historyLoading).toBe(maxRead != null)
  await vi.waitFor(() => {
    const snap = host.snapshot()
    expect(snap.reading || snap.historyLoading).toBe(false)
    expect(snap.progression.all.xpEvents).toBe(ROUNDS)
  }, { timeout: 8000, interval: 25 })
  // Counters that say how often the view was built, not what it holds.
  const { revision: _revision, stamp: _stamp, ...view } = host.snapshot().progression
  return view
}

/** The same log read in one pass, and as a tail with older history added after it. */
async function bothWays(body: string) {
  const log = path.join(dir, "eqlog_Rahh_freeport.txt")
  writeFileSync(log, body)
  return { whole: await progression(log), split: await progression(log, TAIL) }
}

describe("this session on a log over the tail limit", { timeout: 30000 }, () => {
  it("starts after a long break in the newest part of the log", async () => {
    const { whole, split } = await bothWays(playLog({ breakAt: 50 }))
    expect(whole.session.xpEvents).toBe(10)
    expect(split.session).toEqual(whole.session)
    expect(split).toEqual(whole)
  })

  it("starts at a login in the newest part of the log", async () => {
    const { whole, split } = await bothWays(playLog({ loginAt: 50 }))
    expect(whole.session.xpEvents).toBe(10)
    expect(split.session).toEqual(whole.session)
    expect(split).toEqual(whole)
  })

  it("still includes older history when the session runs across the cut", async () => {
    const { whole, split } = await bothWays(playLog({ breakAt: 10 }))
    expect(whole.session.xpEvents).toBe(50)
    expect(split).toEqual(whole)
  })
})
