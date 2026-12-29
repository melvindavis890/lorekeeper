import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

/** Planned failures for one file, used up in order. "open" fails the open, a number fails that read call. */
const fault = vi.hoisted(() => ({ file: "", plan: [] as ("ok" | "open" | number)[] }))

vi.mock("node:fs/promises", async (load) => {
  const real = await load<typeof import("node:fs/promises")>()
  const busy = () => Object.assign(new Error("EBUSY: resource busy or locked"), { code: "EBUSY" })
  const open = async (...args: Parameters<typeof real.open>) => {
    const step = String(args[0]) === fault.file ? fault.plan.shift() : undefined
    if (step === "open") throw busy()
    const fh = await real.open(...args)
    if (typeof step !== "number") return fh
    let calls = 0
    return {
      read: (buf: Buffer, offset: number, length: number, position: number) => {
        calls++
        return calls === step ? Promise.reject(busy()) : fh.read(buf, offset, length, position)
      },
      close: () => fh.close()
    }
  }
  return { ...real, open, default: { ...real, open } }
})

import { Host } from "../src/main/host"
import type { AlertRule } from "../src/shared/alerts"

const ROOT = path.join(__dirname, "..")
const MB = 1024 * 1024
const EOL = "\r\n"
const TELL_RULE: AlertRule = {
  id: "tell",
  name: "Tell",
  enabled: true,
  trigger: { type: "tell" },
  action: "both",
  sound: "chime",
  speech: "Tell from {from}. {message}",
  voice: "",
  rate: 1,
  volume: 80,
  cooldownSec: 0
}

let dir = ""
let hosts: Host[] = []

beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "chron-read-fail-"))
})

afterEach(() => {
  fault.file = ""
  fault.plan = []
  for (const host of hosts) host.close()
  hosts = []
  rmSync(dir, { recursive: true, force: true })
})

const at = (sec: number, body: string) => {
  const two = (n: number) => String(n).padStart(2, "0")
  return `[Wed Dec 16 ${two(8 + Math.floor(sec / 3600))}:${two(Math.floor(sec / 60) % 60)}:${two(sec % 60)} 2026] ${body}`
}

/** Tells, damage, kills, and loot spread over a file of about `bytes`. */
function playLog(bytes: number, rounds = 40): string {
  const filler = at(0, `You say, '${"padding ".repeat(20)}'`).length + EOL.length
  const each = Math.ceil(bytes / rounds / filler)
  const lines = [at(0, "You have entered East Commonlands.")]
  for (let i = 0; i < rounds; i++) {
    const t = 60 + i * 60
    lines.push(
      at(t, `Mira tells you, 'old ${i}'`),
      at(t + 1, "You slash a decaying skeleton for 100 points of damage."),
      at(t + 2, "You have slain a decaying skeleton!"),
      at(t + 3, "--You have looted a Bone Chips from a decaying skeleton's corpse.--"),
      at(t + 4, "You receive 1 platinum, 2 gold from the corpse."),
      ...Array<string>(each).fill(at(t + 5, `You say, '${"padding ".repeat(20)}'`))
    )
  }
  return lines.join(EOL) + EOL
}

function writeLog(name: string, body: string): string {
  const log = path.join(dir, name)
  writeFileSync(log, body)
  return log
}

function makeHost(log: string, maxRead?: number): Host {
  const userData = path.join(dir, `user-${hosts.length}`)
  mkdirSync(userData)
  writeFileSync(path.join(userData, "settings.json"), JSON.stringify({ alertRules: [TELL_RULE] }))
  const host = new Host({ userData, dataDir: path.join(ROOT, "data"), logPath: log, network: false, maxRead })
  hosts.push(host)
  return host
}

const tells = (host: Host) => host.snapshot().tells.messages.map((row) => row.message)
const readError = (host: Host) => (host as unknown as { readError: string | null }).readError
const alerts = (host: Host) => host.snapshot().alertTick.id

/** Every total here is built from log lines, so a line read twice shows in at least one of them. */
function totals(host: Host) {
  const snap = host.snapshot()
  return {
    tells: tells(host),
    damage: snap.session.damage,
    kills: snap.session.kills,
    coin: snap.coin,
    loot: snap.loot,
    farm: snap.farm.zones,
    fights: snap.fights.length,
    lines: snap.zoneDetail.lines.length
  }
}

async function settled(host: Host, done: () => boolean) {
  await vi.waitFor(() => {
    const snap = host.snapshot()
    expect(fault.plan).toEqual([])
    expect(snap.reading || snap.historyLoading).toBe(false)
    expect(done()).toBe(true)
  }, { timeout: 10000, interval: 25 })
  await host.whenIdle()
}

async function cleanTotals(log: string, count: number, maxRead?: number) {
  const host = makeHost(log, maxRead)
  await host.start()
  await settled(host, () => tells(host).length === count)
  const out = totals(host)
  host.close()
  return out
}

async function liveTell(host: Host, log: string, text: string) {
  appendFileSync(log, at(9000, `Joan tells you, '${text}'`) + EOL)
  await vi.waitFor(() => expect(tells(host).at(-1)).toBe(text), { timeout: 5000, interval: 25 })
}

describe("alerts after a failed log read", { timeout: 30000 }, () => {
  it("stays quiet for old tells when the first read fails, then alerts for a live one", async () => {
    const log = writeLog("eqlog_Rahh_freeport.txt", playLog(20000))
    fault.file = log
    fault.plan = ["open", "open"]
    const host = makeHost(log)
    await host.start()
    await settled(host, () => tells(host).length === 40)
    expect(alerts(host)).toBe(0)
    await liveTell(host, log, "rez please?")
    expect(alerts(host)).toBe(1)
    expect(host.snapshot().alertTick.plays[0]?.speech).toBe("Tell from Joan. rez please?")
  })

  it("stays quiet for old tells when a switched log fails its first read", async () => {
    const first = writeLog("eqlog_Rahh_freeport.txt", playLog(20000))
    const second = writeLog("eqlog_Zed_freeport.txt", playLog(20000, 30))
    const host = makeHost(first)
    await host.start()
    await settled(host, () => tells(host).length === 40)
    fault.file = second
    fault.plan = ["open"]
    await host.command({ type: "select-log", path: second })
    await settled(host, () => tells(host).length === 30)
    expect(alerts(host)).toBe(0)
    await liveTell(host, second, "new log")
    expect(alerts(host)).toBe(1)
  })

  it("alerts for the first live tell in an empty log", async () => {
    const log = writeLog("eqlog_Rahh_freeport.txt", "")
    const host = makeHost(log)
    await host.start()
    await host.whenIdle()
    await liveTell(host, log, "first")
    expect(alerts(host)).toBe(1)
  })

  it("arms on a log that is empty by the time the retry reads it", async () => {
    const log = writeLog("eqlog_Rahh_freeport.txt", playLog(20000))
    fault.file = log
    fault.plan = ["open"]
    const host = makeHost(log)
    await host.start()
    await host.whenIdle()
    expect(readError(host)).toBeTruthy()
    writeFileSync(log, "")
    await vi.waitFor(() => expect(readError(host)).toBeNull(), { timeout: 5000, interval: 25 })
    await liveTell(host, log, "first")
    expect(alerts(host)).toBe(1)
  })

  it("still alerts for a truncated log whose reread fails once", async () => {
    const log = writeLog("eqlog_Rahh_freeport.txt", playLog(20000))
    const host = makeHost(log)
    await host.start()
    await settled(host, () => tells(host).length === 40)
    fault.file = log
    fault.plan = ["open"]
    writeFileSync(log, at(9000, "Joan tells you, 'after the wipe'") + EOL)
    await settled(host, () => tells(host).length === 1)
    expect(alerts(host)).toBe(1)
  })
})

describe("totals after a log read fails partway", { timeout: 30000 }, () => {
  it("counts each line once when the first read fails on a later block", async () => {
    const log = writeLog("eqlog_Rahh_freeport.txt", playLog(5 * MB))
    const clean = await cleanTotals(log, 40)
    expect(clean.damage).toBe(4000)
    expect(clean.loot.length).toBeGreaterThan(0)
    fault.file = log
    fault.plan = [2, 2]
    const host = makeHost(log)
    await host.start()
    await settled(host, () => tells(host).length >= 40)
    expect(totals(host)).toEqual(clean)
    expect(alerts(host)).toBe(0)
    await liveTell(host, log, "live")
    expect(alerts(host)).toBe(1)
  })

  it("counts each line once when a live catch-up read fails on a later block", async () => {
    const body = playLog(5 * MB)
    const cut = body.indexOf(EOL, 10000) + EOL.length
    const whole = writeLog("eqlog_Rahh_bertox.txt", body)
    const clean = await cleanTotals(whole, 40)
    const log = writeLog("eqlog_Rahh_freeport.txt", body.slice(0, cut))
    const host = makeHost(log)
    await host.start()
    await host.whenIdle()
    const before = tells(host).length
    fault.file = log
    fault.plan = [2]
    appendFileSync(log, body.slice(cut))
    await settled(host, () => tells(host).length >= 40)
    expect(totals(host)).toEqual(clean)
    expect(alerts(host)).toBe(40 - before)
  })

  // The first open finds the line at the cut. The second reads the tail.
  it.each([["the tail cannot be opened", "open"], ["the tail read fails partway", 2]] as const)("adds older history once when %s", async (_name, step) => {
    const log = writeLog("eqlog_Rahh_freeport.txt", playLog(6 * MB))
    const clean = await cleanTotals(log, 40, 3 * MB)
    fault.file = log
    fault.plan = ["ok", step]
    const host = makeHost(log, 3 * MB)
    await host.start()
    await settled(host, () => tells(host).length >= 40)
    // A second history pass would start right after the retry.
    await new Promise((resolve) => setTimeout(resolve, 1500))
    await settled(host, () => true)
    expect(totals(host)).toEqual(clean)
    expect(alerts(host)).toBe(0)
  })
})
