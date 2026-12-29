import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { performance } from "node:perf_hooks"
import { describe, expect, it } from "vitest"
import { charmBreakListenerCount } from "../src/shared/charm"
import { Session } from "../src/shared/fold"
import { scanLogPrefix } from "../src/shared/history"
import { MAX_LOG_LINE, takeCompleteLines } from "../src/shared/logRead"
import { parseLine } from "../src/shared/parse"
import { interpretRelease, outcomeFromFailure, sha256Of } from "../src/shared/update"
import { writeCrash, crashLogPath } from "../src/main/crashLog"
import { Host, parseLogName } from "../src/main/host"
import { DEFAULT_LOG_DIR } from "../src/shared/view"
import { ItemClient } from "../src/main/itemClient"
import { acceptDownload, abortPartial, rollbackSwap } from "../src/main/updater"

const dataDir = path.resolve("data")

function stamp(body: string): string {
  return `[Wed Dec 16 12:00:01 2026] ${body}\n`
}

const HIT = "You slash a moss snake for 25 points of damage."

function tempHost(log?: string) {
  const dir = mkdtempSync(path.join(tmpdir(), "lk-rel-"))
  const user = path.join(dir, "user")
  mkdirSync(user, { recursive: true })
  const host = new Host({
    userData: user,
    dataDir,
    logPath: log ?? null,
    network: false
  })
  return { dir, user, host }
}

async function until(check: () => boolean, ms = 4000) {
  const deadline = Date.now() + ms
  while (Date.now() < deadline) {
    if (check()) return true
    await new Promise((resolve) => setTimeout(resolve, 80))
  }
  return check()
}

describe("log bytes", () => {
  it("holds a partial line until the newline arrives", () => {
    const first = takeCompleteLines(Buffer.alloc(0), Buffer.from("You slash a rat for 2"), false)
    expect(first.lines).toEqual([])
    expect(first.pending.toString("utf8")).toContain("slash")
    const second = takeCompleteLines(first.pending, Buffer.from("0 points of damage.\nNext\n"), false)
    expect(second.lines[0]).toBe("You slash a rat for 20 points of damage.")
    expect(second.lines[1]).toBe("Next")
    expect(second.pending.length).toBe(0)
  })

  it("keeps CRLF, replacement characters, and drops a huge line", () => {
    const crlf = takeCompleteLines(Buffer.alloc(0), Buffer.from("alpha\r\nbeta\n"), false)
    expect(crlf.lines).toEqual(["alpha\r", "beta"])
    const binary = takeCompleteLines(Buffer.alloc(0), Buffer.concat([Buffer.from([0xff]), Buffer.from("\n")]), false)
    expect(binary.lines).toHaveLength(1)
    expect(binary.lines[0]).not.toContain("\n")
    const huge = Buffer.alloc(MAX_LOG_LINE + 50, 65)
    const split = takeCompleteLines(Buffer.alloc(0), Buffer.concat([huge, Buffer.from("\nok\n")]), false)
    expect(split.lines).toEqual(["ok"])
    expect(split.pending.length).toBeLessThan(MAX_LOG_LINE)
  })

  it("does not feed a huge history line into the parser", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-scan-"))
    const file = path.join(dir, "log.txt")
    const good = stamp(HIT)
    writeFileSync(file, Buffer.concat([
      Buffer.from(good),
      Buffer.alloc(MAX_LOG_LINE + 100, 66),
      Buffer.from("\n"),
      Buffer.from(good)
    ]))
    const seen: string[] = []
    await scanLogPrefix({ file, end: readFileSync(file).length, onLine: (line) => seen.push(line) })
    expect(seen.filter((line) => line.includes("moss snake"))).toHaveLength(2)
    expect(seen.some((line) => line.length > MAX_LOG_LINE)).toBe(false)
    rmSync(dir, { recursive: true, force: true })
  })
})

describe("the live log", () => {
  it("parses a partial line only after it is finished, including CRLF and odd bytes", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-partial-"))
    const log = path.join(dir, "eqlog_Rahh_freeport.txt")
    writeFileSync(log, "[Wed Dec 16 12:00:01 2026] You slash a moss snake for 25")
    const { host } = tempHost(log)
    await host.start()
    await host.whenIdle()
    expect(host.snapshot().meter.damage).toBe(0)
    appendFileSync(log, " points of damage.\r\n")
    appendFileSync(log, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("\n"), Buffer.from(stamp(HIT))]))
    const done = await until(() => host.snapshot().meter.damage >= 50)
    expect(done).toBe(true)
    expect(host.snapshot().meter.damage).toBe(50)
    host.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it("resets when the file is cleared or replaced, and skips junk and a huge line", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-rotate-"))
    const log = path.join(dir, "eqlog_Rahh_freeport.txt")
    writeFileSync(log, stamp(HIT) + "this is not a log line\n" + "\n" + "A".repeat(180_000) + "\n" + stamp(HIT))
    const { host } = tempHost(log)
    await host.start()
    await host.whenIdle()
    expect(host.snapshot().meter.damage).toBe(50)
    writeFileSync(log, stamp("You slash a moss snake for 10 points of damage."))
    const cleared = await until(() => host.snapshot().meter.damage === 10)
    expect(cleared).toBe(true)
    rmSync(log)
    writeFileSync(log, stamp("You slash a moss snake for 4 points of damage."))
    const replaced = await until(() => host.snapshot().meter.damage === 4)
    expect(replaced).toBe(true)
    host.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it("waits when the log is missing or not a file, then reads it", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-missing-"))
    const log = path.join(dir, "eqlog_Rahh_freeport.txt")
    const blocked = path.join(dir, "blocked")
    mkdirSync(blocked, { recursive: true })
    const asDir = path.join(blocked, "eqlog_Rahh_freeport.txt")
    mkdirSync(asDir)
    const { host: locked } = tempHost(asDir)
    await locked.start()
    await locked.whenIdle()
    expect(locked.snapshot().alerts.join(" ")).toMatch(/not a file/i)
    locked.close()

    const { host } = tempHost(log)
    await host.start()
    await host.whenIdle()
    expect(host.snapshot().logPath).toBeNull()
    writeFileSync(log, stamp(HIT))
    const back = await until(() => host.snapshot().meter.damage === 25, 5000)
    expect(back).toBe(true)
    host.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it("follows a new log folder and a character who logs on mid-tail", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-switch-"))
    const a = path.join(dir, "a")
    const b = path.join(dir, "b")
    mkdirSync(a, { recursive: true })
    mkdirSync(b, { recursive: true })
    writeFileSync(path.join(a, "eqlog_Rahh_freeport.txt"), stamp("You have entered West Karana."))
    writeFileSync(path.join(b, "eqlog_Mira_freeport.txt"), stamp("You have entered West Karana."))
    const user = path.join(dir, "user")
    mkdirSync(user, { recursive: true })
    writeFileSync(path.join(user, "settings.json"), JSON.stringify({ logDir: a, followNewest: true, theme: "dark" }))
    const host = new Host({ userData: user, dataDir, network: false })
    await host.start()
    await host.whenIdle()
    expect(host.snapshot().character).toBe("Rahh")
    const moved = await host.command({ type: "set-log-dir", dir: b })
    expect(moved.character).toBe("Mira")
    await host.command({ type: "set-log-dir", dir: a })
    writeFileSync(path.join(a, "eqlog_Mira_freeport.txt"), stamp("You have entered East Karana."))
    const switched = await until(() => host.snapshot().character === "Mira", 5000)
    expect(switched).toBe(true)
    host.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it("keeps the last good inventory when a write is torn", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-inv-"))
    const log = path.join(dir, "eqlog_Rahh_freeport.txt")
    writeFileSync(log, stamp("You have entered West Karana."))
    const inv = path.join(dir, "Rahh_freeport-Inventory.txt")
    writeFileSync(inv, "Chest\tA Giant Blood Sac\t1001\t1\n")
    const { host } = tempHost(log)
    await host.start()
    await host.whenIdle()
    expect(host.snapshot().inventoryCount).toBe(1)
    writeFileSync(inv, "Chest\tTorn")
    await new Promise((resolve) => setTimeout(resolve, 900))
    expect(host.snapshot().inventoryCount).toBe(1)
    writeFileSync(inv, "Chest\tA Giant Blood Sac\t1001\t1\nHead\tA Cap\t1002\t1\n")
    const updated = await until(() => host.snapshot().inventoryCount === 2, 4000)
    expect(updated).toBe(true)
    host.close()
    rmSync(dir, { recursive: true, force: true })
  })
})

describe("settings and updates", () => {
  it("backs up a corrupt settings file and migrates an older one", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-set-"))
    const user = path.join(dir, "user")
    mkdirSync(user, { recursive: true })
    const file = path.join(user, "settings.json")
    writeFileSync(file, "{ not json")
    const broken = new Host({ userData: user, dataDir, network: false })
    expect(broken.snapshot().theme).toBe("dark")
    expect(broken.snapshot().alertRules.length).toBeGreaterThan(0)
    expect(readFileSync(`${file}.broken`, "utf8")).toContain("not json")
    expect(readFileSync(file, "utf8")).toContain("\"theme\"")
    broken.close()

    writeFileSync(file, JSON.stringify({ theme: "light", buffWarnSec: 12 }))
    rmSync(`${file}.broken`, { force: true })
    const older = new Host({ userData: user, dataDir, network: false })
    const snap = older.snapshot()
    expect(snap.theme).toBe("light")
    expect(snap.buffWarnSec).toBe(12)
    expect(snap.alertRules.length).toBeGreaterThan(0)
    expect(snap.speech).toEqual({ voice: "", rate: 1, pitch: 1 })
    expect(existsSync(`${file}.broken`)).toBe(false)
    older.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it("treats offline, rate limits, a bad checksum, and a partial download as a kept install", () => {
    expect(interpretRelease(429, "").status).toBe("limited")
    expect(interpretRelease(503, "").status).toBe("offline")
    expect(outcomeFromFailure(new Error("connect ETIMEDOUT")).status).toBe("offline")
    const dir = mkdtempSync(path.join(tmpdir(), "lk-upd-"))
    const dest = path.join(dir, "Lorekeeper.exe")
    const bytes = Buffer.from("lorekeeper-build")
    const hash = sha256Of(bytes)
    writeFileSync(`${dest}.part`, "cut off")
    const bad = acceptDownload(Buffer.from("tampered"), hash, dest)
    expect(bad.ok).toBe(false)
    expect(existsSync(dest)).toBe(false)
    expect(existsSync(`${dest}.part`)).toBe(false)
    writeFileSync(`${dest}.part`, "cut off again")
    abortPartial(dest)
    expect(existsSync(`${dest}.part`)).toBe(false)
    expect(acceptDownload(bytes, `${hash}  Lorekeeper.exe`, dest).ok).toBe(true)
    expect(readFileSync(dest).equals(bytes)).toBe(true)
    writeFileSync(`${dest}.old`, bytes)
    writeFileSync(dest, Buffer.from("did not stay up"))
    expect(rollbackSwap(dest)).toBe("restored")
    expect(readFileSync(dest).equals(bytes)).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })

  it("writes a crash note locally and does not keep charm listeners after close", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-crash-"))
    writeCrash(dir, "test", new Error("boom"))
    const note = readFileSync(crashLogPath(dir), "utf8")
    expect(note).toContain("boom")
    expect(note).not.toMatch(/https?:/i)
    const before = charmBreakListenerCount()
    const hosts = []
    for (let i = 0; i < 2; i++) {
      const made = tempHost()
      hosts.push(made)
      await made.host.start()
      await made.host.whenIdle()
      made.host.close()
    }
    expect(charmBreakListenerCount()).toBe(before)
    for (const made of hosts) rmSync(made.dir, { recursive: true, force: true })
    rmSync(dir, { recursive: true, force: true })
  })
})

describe("bounds", () => {
  it("archives old fights instead of keeping every tally", () => {
    const session = new Session("Rahh", [])
    const events = []
    for (let i = 0; i < 70; i++) {
      const total = i * 20
      const min = String(Math.floor(total / 60)).padStart(2, "0")
      const sec = String(total % 60).padStart(2, "0")
      const ev = parseLine(`[Wed Dec 16 12:${min}:${sec} 2026] You slash a rat for 10 points of damage.`)
      if (ev) events.push(ev)
    }
    session.ingest(events)
    const summaries = session.fightSummaries()
    expect(summaries.filter((fight) => fight.id > 0).length).toBeLessThanOrEqual(49)
    expect(summaries.filter((fight) => fight.id < 0).length).toBeGreaterThan(10)
    const older = summaries.find((fight) => fight.id < 0)
    expect(older && session.detail(older.id).damage).toBeGreaterThan(0)
  })

  it("parses a burst of real lines quickly enough to stay off the UI", () => {
    const t0 = performance.now()
    let parsed = 0
    for (let i = 0; i < 20000; i++) {
      const ev = parseLine(`[Wed Dec 16 12:00:01 2026] You slash a rat for ${i % 40} points of damage.`)
      if (ev && ev.kind === "damage") parsed++
    }
    const seconds = (performance.now() - t0) / 1000
    expect(parsed).toBe(20000)
    expect(parsed / seconds).toBeGreaterThan(8000)
  })

  it("answers an item lookup while the main thread keeps ticking", async () => {
    const client = new ItemClient(path.join(dataDir, "item_uses.json"))
    let maxLag = 0
    let last = Date.now()
    const timer = setInterval(() => {
      const now = Date.now()
      maxLag = Math.max(maxLag, now - last - 20)
      last = now
    }, 20)
    const note = await client.lookup("A Giant Blood Sac")
    await new Promise((resolve) => setTimeout(resolve, 40))
    clearInterval(timer)
    client.close()
    expect(note.name).toBe("A Giant Blood Sac")
    expect(note.quests.length).toBeGreaterThan(0)
    expect(maxLag).toBeLessThan(200)
  })

  it("reads a log name when the server contains underscores", () => {
    expect(parseLogName("eqlog_Rahh_freeport.txt")).toEqual({ character: "Rahh", server: "freeport" })
    expect(parseLogName("eqlog_Rahh_freeport_last20MB.txt")).toEqual({ character: "Rahh", server: "freeport_last20MB" })
    expect(parseLogName("eqlog__freeport.txt")).toBeNull()
  })

  it("fires an alert when a truncate or a replace arrives with new lines", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-rot-"))
    const log = path.join(dir, "eqlog_Rahh_freeport.txt")
    writeFileSync(log, stamp("You say, 'hello there friend this is a long opening line'"))
    const { host } = tempHost(log)
    await host.start()
    await host.whenIdle()
    await host.command({
      type: "save-alert",
      rule: {
        id: "qa-rotate",
        name: "Rotate",
        enabled: true,
        trigger: { type: "regex", pattern: "QA-ROTATE-(\\d+)" },
        action: "sound",
        sound: "chime",
        speech: "rotated {1}",
        volume: 80,
        cooldownSec: 0,
        voice: null,
        rate: null
      }
    })
    writeFileSync(log, stamp("QA-ROTATE-77"))
    await until(() => host.snapshot().alertTick.plays.some((play) => play.speech === "rotated 77"), 5000)
    const replaced = path.join(dir, "next.txt")
    writeFileSync(replaced, stamp("QA-ROTATE-88"))
    renameSync(replaced, log)
    await until(() => host.snapshot().alertTick.plays.some((play) => play.speech === "rotated 88"), 5000)
    host.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it("coerces bad settings and shows a one-time notice when the file was unreadable", async () => {
    const { dir, user, host } = tempHost()
    host.close()
    writeFileSync(path.join(user, "settings.json"), JSON.stringify({
      buffWarnSec: "abc",
      logDir: 5,
      theme: "purple",
      alertVolume: "nope",
      alertRules: [{ id: "bad" }]
    }))
    const coerced = new Host({ userData: user, dataDir, network: false })
    const snap = coerced.snapshot()
    expect(snap.buffWarnSec).toBe(20)
    expect(snap.logDir).toBe(DEFAULT_LOG_DIR)
    expect(snap.theme).toBe("dark")
    expect(snap.alertVolume).toBe(80)
    expect(snap.alertRules.some((rule) => rule.id === "starter-charm-break")).toBe(true)
    expect(snap.settingsNotice).toBeNull()
    coerced.close()
    writeFileSync(path.join(user, "settings.json"), "{not json")
    const reset = new Host({ userData: user, dataDir, network: false })
    expect(reset.snapshot().settingsNotice).toMatch(/settings\.json\.broken/)
    expect(existsSync(path.join(user, "settings.json.broken"))).toBe(true)
    await reset.command({ type: "dismiss-settings-notice" })
    expect(reset.snapshot().settingsNotice).toBeNull()
    reset.close()
    const again = new Host({ userData: user, dataDir, network: false })
    expect(again.snapshot().settingsNotice).toBeNull()
    again.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it("explains an offline update check", async () => {
    const { dir, host } = tempHost()
    await host.command({ type: "check-update" })
    expect(host.snapshot().updateStatus).toBe("offline")
    expect(host.snapshot().updateDetail).toMatch(/offline/)
    host.close()
    rmSync(dir, { recursive: true, force: true })
  })
})
