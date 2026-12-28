import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const scans = vi.hoisted(() => ({
  files: [] as string[],
  plan: [] as ("ok" | "open" | number)[],
  rest: "ok" as "ok" | "open"
}))

vi.mock("node:fs/promises", async (load) => {
  const real = await load<typeof import("node:fs/promises")>()
  const busy = () => Object.assign(new Error("EBUSY: resource busy or locked"), { code: "EBUSY" })
  const open = async (...args: Parameters<typeof real.open>) => {
    const file = String(args[0])
    if (!scans.files.includes(file) || !new Error().stack?.includes("scanLogPrefix")) return real.open(...args)
    const step = scans.plan.shift() ?? scans.rest
    if (step === "open") throw busy()
    const fh = await real.open(...args)
    let calls = 0
    return {
      read: async (buf: Buffer, offset: number, length: number, position: number) => {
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
const EOL = "\n"

let dir = ""
let hosts: Host[] = []

beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "chron-buff-durations-"))
})

afterEach(() => {
  Object.assign(scans, { files: [], plan: [], rest: "ok" })
  for (const host of hosts) host.close()
  hosts = []
  rmSync(dir, { recursive: true, force: true })
})

const at = (sec: number, body: string) => {
  const two = (n: number) => String(n).padStart(2, "0")
  return `[Wed Dec 16 ${two(8 + Math.floor(sec / 3600))}:${two(Math.floor(sec / 60) % 60)}:${two(sec % 60)} 2026] ${body}`
}

function wolfCasts(rows: { start: number; seconds: number }[]): string {
  const lines = [at(0, "You have entered East Commonlands.")]
  for (const row of rows) {
    lines.push(at(row.start, "You begin casting Spirit of Wolf."), at(row.start + row.seconds, "Your Spirit of Wolf spell has worn off."))
  }
  return lines.join(EOL) + EOL
}

function writeLog(name: string, body: string): string {
  const log = path.join(dir, name)
  writeFileSync(log, body)
  return log
}

function makeHost(log: string, userData: string, maxRead?: number): Host {
  mkdirSync(userData, { recursive: true })
  const host = new Host({
    userData,
    dataDir: path.join(ROOT, "data"),
    logPath: log,
    network: false,
    maxRead
  })
  hosts.push(host)
  return host
}

type Inner = { book: { all: () => { base: string; samples: number[]; ids?: (string | null)[] }[] } }
const samplesOf = (host: Host) => (host as unknown as Inner).book.all().flatMap((row) => row.samples)

async function ready(host: Host) {
  await host.start()
  await host.whenIdle()
  await host.whenHistoryIdle()
}

describe("buff duration samples", () => {
  it("records each fade once on the first launch", async () => {
    const log = writeLog("eqlog_Rahh_freeport.txt", wolfCasts([
      { start: 10, seconds: 60 },
      { start: 80, seconds: 61 },
      { start: 150, seconds: 60 }
    ]))
    const host = makeHost(log, path.join(dir, "user"))
    await ready(host)
    expect(samplesOf(host)).toEqual([60, 61, 60])
  })

  it("does not duplicate samples when the same log is launched again", async () => {
    const log = writeLog("eqlog_Rahh_freeport.txt", wolfCasts([
      { start: 10, seconds: 60 },
      { start: 80, seconds: 61 },
      { start: 150, seconds: 62 }
    ]))
    const userData = path.join(dir, "user")
    const first = makeHost(log, userData)
    await ready(first)
    expect(samplesOf(first)).toEqual([60, 61, 62])
    first.flushSettings()
    first.close()

    const second = makeHost(log, userData)
    await ready(second)
    expect(samplesOf(second)).toEqual([60, 61, 62])
  })

  it("does not duplicate samples when the bound log is reloaded", async () => {
    const log = writeLog("eqlog_Rahh_freeport.txt", wolfCasts([
      { start: 10, seconds: 60 },
      { start: 80, seconds: 61 }
    ]))
    const host = makeHost(log, path.join(dir, "user"))
    await ready(host)
    expect(samplesOf(host)).toEqual([60, 61])
    await host.command({ type: "select-log", path: log })
    await host.whenIdle()
    await host.whenHistoryIdle()
    expect(samplesOf(host)).toEqual([60, 61])
    await host.command({ type: "set-history", mode: "40mb" })
    await host.whenIdle()
    await host.whenHistoryIdle()
    expect(samplesOf(host)).toEqual([60, 61])
  })

  it("still records a new fade that arrives while the log is live", async () => {
    const log = writeLog("eqlog_Rahh_freeport.txt", wolfCasts([
      { start: 10, seconds: 60 },
      { start: 80, seconds: 61 }
    ]))
    const host = makeHost(log, path.join(dir, "user"))
    await ready(host)
    appendFileSync(log, wolfCasts([{ start: 150, seconds: 62 }]).split(EOL).slice(1).join(EOL))
    await vi.waitFor(() => expect(samplesOf(host)).toEqual([60, 61, 62]), { timeout: 5000, interval: 25 })
  })

  it("keeps older-history samples and tail samples without doubling either side", async () => {
    const older = wolfCasts([{ start: 10, seconds: 30 }]) + at(50, `You say, '${"padding ".repeat(40)}'`) + EOL
    const tail = [
      at(200, "You begin casting Spirit of Wolf."),
      at(261, "Your Spirit of Wolf spell has worn off."),
      at(270, "You begin casting Spirit of Wolf."),
      at(332, "Your Spirit of Wolf spell has worn off.")
    ].join(EOL) + EOL
    const log = writeLog("eqlog_Rahh_freeport.txt", older + tail)
    const maxRead = Buffer.byteLength(tail) + 20
    const userData = path.join(dir, "user")
    const first = makeHost(log, userData, maxRead)
    await ready(first)
    expect(samplesOf(first).slice().sort((a, b) => a - b)).toEqual([30, 61, 62])
    first.flushSettings()
    first.close()

    const second = makeHost(log, userData, maxRead)
    await ready(second)
    expect(samplesOf(second).slice().sort((a, b) => a - b)).toEqual([30, 61, 62])
    await second.command({ type: "select-log", path: log })
    await second.whenIdle()
    await second.whenHistoryIdle()
    expect(samplesOf(second).slice().sort((a, b) => a - b)).toEqual([30, 61, 62])
  })

  it("does not duplicate history samples when an older-history scan is retried", async () => {
    const older = wolfCasts([{ start: 10, seconds: 30 }]) + at(50, `You say, '${"padding ".repeat(40)}'`) + EOL
    const tail = [
      at(200, "You begin casting Spirit of Wolf."),
      at(261, "Your Spirit of Wolf spell has worn off.")
    ].join(EOL) + EOL
    const log = writeLog("eqlog_Rahh_freeport.txt", older + tail)
    const maxRead = Buffer.byteLength(tail) + 20
    scans.files = [log]
    scans.plan = ["open"]
    scans.rest = "ok"
    const host = makeHost(log, path.join(dir, "user"), maxRead)
    await host.start()
    await host.whenHistoryIdle()
    expect(host.snapshot().alerts.some((row) => row.startsWith("Older history could not be read."))).toBe(true)
    expect(samplesOf(host)).toEqual([61])
    await vi.waitFor(async () => {
      await host.whenHistoryIdle()
      expect(samplesOf(host).slice().sort((a, b) => a - b)).toEqual([30, 61])
    }, { timeout: 8000, interval: 50 })
    await new Promise((resolve) => setTimeout(resolve, 1300))
    expect(samplesOf(host).slice().sort((a, b) => a - b)).toEqual([30, 61])
  })

  it("claims samples saved before fade identities existed instead of copying them", async () => {
    const log = writeLog("eqlog_Rahh_freeport.txt", wolfCasts([
      { start: 10, seconds: 60 },
      { start: 80, seconds: 61 }
    ]))
    const userData = path.join(dir, "user")
    const first = makeHost(log, userData)
    await ready(first)
    first.flushSettings()
    first.close()

    const file = path.join(userData, "settings.json")
    const saved = JSON.parse(readFileSync(file, "utf8")) as {
      observed: { samples: number[]; ids?: unknown }[]
      characters: Record<string, { observed: { samples: number[]; ids?: unknown }[] }>
    }
    for (const row of saved.observed) delete row.ids
    for (const character of Object.values(saved.characters || {})) {
      for (const row of character.observed || []) delete row.ids
    }
    writeFileSync(file, JSON.stringify(saved, null, 2))

    const second = makeHost(log, userData)
    await ready(second)
    expect(samplesOf(second)).toEqual([60, 61])
  })
})
