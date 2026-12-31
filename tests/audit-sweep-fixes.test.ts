import { EventEmitter } from "node:events"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import https from "node:https"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"
import { Host } from "../src/main/host"
import { BUFFER_LIMIT, getBuffer, setDownloadLimitForTest } from "../src/main/net"
import { noteTellLog, rememberTellRowHeight, resetTellUi, tellRowHeightCacheSize } from "../src/renderer/tellsView"
import { migrateFightPick } from "../src/shared/fightEdits"
import { Session } from "../src/shared/fold"
import { takeCompleteLines } from "../src/shared/logRead"
import { isChatBody, parseLog } from "../src/shared/parse"
import { parseTimestamp } from "../src/shared/text"

const ROOT = path.join(__dirname, "..")
const DATA = path.join(ROOT, "data")
const UPDATE_URL = "https://github.com/melvindavis890/lorekeeper/releases/download/v1.2.0/Lorekeeper.exe"

const hosts: { host: Host; dir: string }[] = []

afterEach(() => {
  setDownloadLimitForTest(null)
  vi.restoreAllMocks()
  resetTellUi()
  for (const { host, dir } of hosts.splice(0)) {
    host.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

async function open(text: string, name = "eqlog_Tessa_testserver.txt") {
  const dir = mkdtempSync(path.join(tmpdir(), "lk-audit-"))
  const user = path.join(dir, "user")
  mkdirSync(user)
  const log = path.join(dir, name)
  writeFileSync(log, text)
  const host = new Host({ userData: user, dataDir: DATA, network: false, logPath: log })
  await host.start()
  await host.whenIdle()
  hosts.push({ host, dir })
  return { host, dir, log }
}

function mockDownload(chunks: Buffer[]) {
  vi.spyOn(https, "get").mockImplementation(((_url: unknown, _opts: unknown, cb?: (res: EventEmitter) => void) => {
    const res = new EventEmitter() as EventEmitter & { statusCode: number; headers: Record<string, string>; resume: () => void }
    res.statusCode = 200
    res.headers = {}
    res.resume = () => {}
    const req = new EventEmitter() as EventEmitter & { setTimeout: () => typeof req; destroy: (err?: Error) => typeof req }
    req.setTimeout = () => req
    req.destroy = (err?: Error) => {
      if (err) req.emit("error", err)
      return req
    }
    queueMicrotask(() => {
      cb?.(res)
      for (const chunk of chunks) res.emit("data", chunk)
      res.emit("end")
    })
    return req
  }) as unknown as typeof https.get)
}

describe("audit sweep fixes", () => {
  it("caps an updater download before the body can grow without bound", async () => {
    expect(BUFFER_LIMIT).toBe(256 * 1024 * 1024)
    setDownloadLimitForTest(16)
    mockDownload([Buffer.alloc(10), Buffer.alloc(10)])
    await expect(getBuffer(UPDATE_URL)).rejects.toThrow(/too large/)
  })

  it("lets chat sit without refreshing the play-session clock", async () => {
    const { host } = await open([
      "[Sat Jan 02 12:00:00 2027] You slash a rat for 40 points of damage.",
      "[Sat Jan 02 12:00:04 2027] You slash a rat for 40 points of damage.",
      "[Sat Jan 02 12:00:05 2027] You have slain a rat!",
      "[Sat Jan 02 12:40:00 2027] You say, 'still here'",
      "[Sat Jan 02 12:40:05 2027] You slash a rat for 40 points of damage.",
      "[Sat Jan 02 12:40:09 2027] You slash a rat for 40 points of damage.",
      "[Sat Jan 02 12:40:10 2027] You have slain a rat!",
      ""
    ].join("\n"))
    expect(isChatBody("You say, 'still here'")).toBe(true)
    expect(host.snapshot().playSession.id).toBe(2)
  })

  it("keeps chat that mentions loot out of epic log hits", async () => {
    const chat = await open([
      "[Sat Jan 02 12:00:00 2027] You slash a rat for 40 points of damage.",
      "[Sat Jan 02 12:00:04 2027] Mira tells you, 'You have looted a Medallion of the Kunzar'",
      ""
    ].join("\n"))
    const chatHits = chat.host.snapshot().kunarkKeys.flatMap((guide) => guide.steps.flatMap((step) => step.logHits))
    expect(chatHits).toEqual([])

    const loot = await open([
      "[Sat Jan 02 12:00:00 2027] You slash a rat for 40 points of damage.",
      "[Sat Jan 02 12:00:04 2027] --You have looted a Medallion of the Kunzar from a froglok forager's corpse.--",
      ""
    ].join("\n"))
    const lootHits = loot.host.snapshot().kunarkKeys.flatMap((guide) => guide.steps.flatMap((step) => step.logHits))
    expect(lootHits).toContain("You have looted a Medallion of the Kunzar")
  })

  it("caps detailCache while the session revision stays put", async () => {
    const lines: string[] = []
    for (let i = 0; i < 20; i++) {
      const mm = String(Math.floor(i / 2)).padStart(2, "0")
      const ss = i % 2 === 0 ? "00" : "10"
      const end = i % 2 === 0 ? "04" : "14"
      lines.push(`[Sat Jan 02 12:${mm}:${ss} 2027] You slash a rat for 10 points of damage.`)
      lines.push(`[Sat Jan 02 12:${mm}:${end} 2027] You slash a rat for 10 points of damage.`)
      lines.push(`[Sat Jan 02 12:${mm}:${end} 2027] You have slain a rat!`)
    }
    const { host } = await open(`${lines.join("\n")}\n`)
    const ids = host.snapshot().fights.map((fight) => fight.id)
    expect(ids.length).toBeGreaterThan(16)
    for (const id of ids) {
      await host.command({ type: "select-fight", id })
      host.snapshot()
    }
    const cache = (host as unknown as { detailCache: Map<string, unknown> }).detailCache
    expect(cache.size).toBeLessThanOrEqual(16)
  })

  it("keeps live buff remaining times still when the wall clock jumps", async () => {
    const { host } = await open([
      "[Sat Jan 02 12:00:00 2027] You begin casting Spirit of Wolf.",
      "[Sat Jan 02 12:00:03 2027] You slash a rat for 10 points of damage.",
      ""
    ].join("\n"))
    const before = host.snapshot().buffs.find((buff) => buff.name === "Spirit of Wolf")?.remaining
    expect(before).toBeGreaterThan(0)
    const wall = Date.now()
    vi.spyOn(Date, "now").mockReturnValue(wall + 3_600_000)
    const after = host.snapshot().buffs.find((buff) => buff.name === "Spirit of Wolf")?.remaining
    expect(after).toBeGreaterThan((before ?? 0) - 5)
  })

  it("labels the abilities column Damage / heal", () => {
    const src = readFileSync(path.join(ROOT, "src", "renderer", "app.ts"), "utf8")
    expect(src).toContain('["Damage / heal", true]')
  })

  it("clears tell row heights when the log changes", () => {
    resetTellUi()
    noteTellLog("eqlog_Tessa_one.txt")
    rememberTellRowHeight(1, 120)
    expect(tellRowHeightCacheSize()).toBe(1)
    noteTellLog("eqlog_Tessa_two.txt")
    expect(tellRowHeightCacheSize()).toBe(0)
  })

  it("strips a trailing carriage return from a complete line", () => {
    const split = takeCompleteLines(Buffer.alloc(0), Buffer.from("alpha\r\nbeta\r\n"), false)
    expect(split.lines).toEqual(["alpha", "beta"])
  })

  it("maps a saved Compare or Bows pick from start|opener onto the unique key", async () => {
    const text = [
      "[Sat Jan 02 12:00:00 2027] You shoot a rat for 40 points of damage.",
      "[Sat Jan 02 12:00:04 2027] You shoot a rat for 40 points of damage.",
      "[Sat Jan 02 12:00:05 2027] You have slain a rat!",
      ""
    ].join("\n")
    const session = new Session("Tessa", [])
    session.ingest(parseLog(text))
    const fight = session.fightSummaries()[0]
    const start = parseTimestamp("Sat Jan 02 12:00:00 2027")
    const legacy = `fight:${start}|a rat`
    expect(migrateFightPick(legacy, [fight])).toBe(`fight:${fight.key}`)

    const { host } = await open(text)
    await host.command({ type: "set-compare", a: legacy, b: "session" })
    expect(host.snapshot().compare.a).toBe(`fight:${fight.key}`)
    expect(host.snapshot().compare.sideA?.damage).toBe(80)

    await host.command({ type: "set-bows", a: legacy, b: "session" })
    expect(host.snapshot().bows.a).toBe(`fight:${fight.key}`)
  })
})
