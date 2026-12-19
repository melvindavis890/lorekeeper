import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { Session, looksLikeReincarnation } from "../src/shared/fold"
import { parseLine } from "../src/shared/parse"
import { Host, LARGE_READ_BYTES, showsReadProgress } from "../src/main/host"
import { publishDelay } from "../src/main/publishPace"

function stamp(body: string, when = "Fri Dec 18 21:00:00 2026"): string {
  return `[${when}] ${body}\n`
}

function at(body: string, when = "Fri Dec 18 21:00:00 2026") {
  const ev = parseLine(`[${when}] ${body}`)
  if (!ev) throw new Error(`did not parse: ${body}`)
  return ev
}

async function until(check: () => boolean, ms = 4000) {
  const deadline = Date.now() + ms
  while (Date.now() < deadline) {
    if (check()) return true
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  return check()
}

describe("live log reads", () => {
  it("shows progress only for reset reads and large catch-up reads", () => {
    expect(showsReadProgress(true, 12)).toBe(true)
    expect(showsReadProgress(false, 12)).toBe(false)
    expect(showsReadProgress(false, LARGE_READ_BYTES)).toBe(false)
    expect(showsReadProgress(false, LARGE_READ_BYTES + 1)).toBe(true)
    expect(publishDelay(false)).toBe(200)
    expect(publishDelay(true)).toBe(1000)
  })

  it("does not set snap.reading on a small live-tail append", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-live-read-"))
    const log = path.join(dir, "eqlog_Rahh_freeport.txt")
    writeFileSync(log, stamp("You slash a moss snake for 25 points of damage.", "Fri Dec 18 21:00:01 2026"))
    const host = new Host({
      userData: path.join(dir, "user"),
      dataDir: path.resolve("data"),
      logPath: log,
      network: false
    })
    await host.start()
    await host.whenIdle()
    expect(host.snapshot().reading).toBe(false)
    const before = host.snapshot().session.damage

    const seen: boolean[] = []
    const poll = setInterval(() => seen.push(host.snapshot().reading), 0)
    const chunk = Array.from({ length: 800 }, (_, i) =>
      stamp(`You slash a moss snake for ${10 + (i % 7)} points of damage.`, "Fri Dec 18 21:00:02 2026")
    ).join("")
    expect(Buffer.byteLength(chunk)).toBeLessThan(LARGE_READ_BYTES)
    appendFileSync(log, chunk)

    const grew = await until(() => host.snapshot().session.damage > before)
    clearInterval(poll)
    seen.push(host.snapshot().reading)
    expect(grew).toBe(true)
    expect(seen.length).toBeGreaterThan(0)
    expect(seen.every((flag) => flag === false)).toBe(true)
    expect(host.snapshot().reading).toBe(false)
    host.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it("still reports progress on a large reset read", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-large-read-"))
    const log = path.join(dir, "eqlog_Rahh_freeport.txt")
    const lines = [stamp("[30 SHM] Rahh (Barbarian) ZONE: Cabilis (cabeast)", "Fri Dec 18 20:00:00 2026")]
    while (Buffer.byteLength(lines.join("")) <= LARGE_READ_BYTES + 256 * 1024) {
      lines.push(stamp("You slash a moss snake for 12 points of damage.", "Fri Dec 18 20:00:01 2026"))
    }
    writeFileSync(log, lines.join(""))
    const host = new Host({
      userData: path.join(dir, "user"),
      dataDir: path.resolve("data"),
      logPath: log,
      network: false
    })
    const seen: { reading: boolean; progress: number }[] = []
    const started = host.start()
    const sawReading = await until(() => {
      const snap = host.snapshot()
      seen.push({ reading: snap.reading, progress: snap.progress })
      return snap.reading
    })
    await started
    await host.whenIdle()
    const done = host.snapshot()
    expect(sawReading).toBe(true)
    expect(done.reading).toBe(false)
    expect(done.progress).toBe(100)
    expect(seen.some((row) => row.reading)).toBe(true)
    host.close()
    rmSync(dir, { recursive: true, force: true })
  })
})

describe("bare level loss and reincarnation", () => {
  it("parses a bare lost-a-level line without a target level", () => {
    expect(at("You have lost a level!")).toMatchObject({ kind: "level-down", level: null })
    expect(at("You have lost a level! You are now level 29!")).toMatchObject({ kind: "level-down", level: 29 })
  })

  it("decrements one level on a bare loss and does not reincarnate after re-dinging", () => {
    const session = new Session("Rahh", [])
    session.ingest([
      at("You have gained a level! Welcome to level 30!", "Fri Dec 18 10:00:00 2026"),
      at("You have lost a level!", "Fri Dec 18 10:05:00 2026"),
      at("You have gained a level! Welcome to level 29!", "Fri Dec 18 10:20:00 2026")
    ])
    expect(session.level).toBe(29)
    expect(session.reincarnated).toBe(false)
    expect(session.alerts.some((row) => /Reincarnation/i.test(row))).toBe(false)
  })

  it("does not treat a one-level ding drop as reincarnation even without a loss line", () => {
    const session = new Session("Rahh", [])
    session.ingest([
      at("You have gained a level! Welcome to level 30!", "Fri Dec 18 10:00:00 2026"),
      at("You have gained a level! Welcome to level 29!", "Fri Dec 18 10:20:00 2026")
    ])
    expect(session.level).toBe(29)
    expect(session.reincarnated).toBe(false)
    expect(session.alerts).toEqual([])
    expect(looksLikeReincarnation(30, 29)).toBe(false)
    expect(looksLikeReincarnation(30, 26)).toBe(false)
  })

  it("treats a real reincarnation reset as reincarnation without a permanent alert string", () => {
    const session = new Session("Rahh", [])
    session.ingest([
      at("You have gained a level! Welcome to level 30!", "Fri Dec 18 10:00:00 2026"),
      at("You have gained a level! Welcome to level 1!", "Fri Dec 18 11:00:00 2026")
    ])
    expect(session.level).toBe(1)
    expect(session.reincarnated).toBe(true)
    expect(session.alerts.some((row) => /Reincarnation/i.test(row))).toBe(false)
    expect(looksLikeReincarnation(30, 1)).toBe(true)
    expect(looksLikeReincarnation(20, 14)).toBe(true)
  })

  it("lets the host dismiss the reincarnation notice", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-reinc-"))
    const log = path.join(dir, "eqlog_Rahh_freeport.txt")
    writeFileSync(
      log,
      [
        stamp("You have gained a level! Welcome to level 30!", "Fri Dec 18 10:00:00 2026"),
        stamp("You have gained a level! Welcome to level 1!", "Fri Dec 18 11:00:00 2026")
      ].join("")
    )
    const host = new Host({
      userData: path.join(dir, "user"),
      dataDir: path.resolve("data"),
      logPath: log,
      network: false
    })
    await host.start()
    await host.whenIdle()
    const before = host.snapshot()
    expect(before.reincarnated).toBe(true)
    expect(before.reincarnationNotice).toBe(true)
    expect(before.alerts.some((row) => /Reincarnation/i.test(row))).toBe(false)
    const after = await host.command({ type: "dismiss-reincarnation-notice" })
    expect(after.reincarnated).toBe(true)
    expect(after.reincarnationNotice).toBe(false)
    host.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it("does not raise a reincarnation notice after a death de-level and re-ding", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-delevel-"))
    const log = path.join(dir, "eqlog_Rahh_freeport.txt")
    writeFileSync(
      log,
      [
        stamp("You have gained a level! Welcome to level 30!", "Fri Dec 18 10:00:00 2026"),
        stamp("You have lost a level!", "Fri Dec 18 10:05:00 2026"),
        stamp("You have gained a level! Welcome to level 29!", "Fri Dec 18 10:20:00 2026")
      ].join("")
    )
    const host = new Host({
      userData: path.join(dir, "user"),
      dataDir: path.resolve("data"),
      logPath: log,
      network: false
    })
    await host.start()
    await host.whenIdle()
    const snap = host.snapshot()
    expect(snap.level).toBe(29)
    expect(snap.reincarnated).toBe(false)
    expect(snap.reincarnationNotice).toBe(false)
    expect(snap.alerts.some((row) => /Reincarnation/i.test(row))).toBe(false)
    host.close()
    rmSync(dir, { recursive: true, force: true })
  })
})

describe("non-reflowing read banners", () => {
  it("keeps reading and history progress out of main flow and makes reincarnation dismissible", () => {
    const app = readFileSync("src/renderer/app.ts", "utf8")
    const css = readFileSync("src/renderer/styles.css", "utf8")
    const panel = app.slice(app.indexOf("function panel("), app.indexOf("function readProgressOverlay("))
    expect(panel).not.toContain("Reading the log")
    expect(panel).not.toContain("historyBar(")
    expect(panel).not.toContain("snap.reincarnated")
    expect(panel).toContain("sectionBody(snap)")
    expect(app).toContain('wrap.id = "read-progress"')
    expect(app).toContain("column.append(progress)")
    expect(app).toContain('banner.id = "reincarnation-notice"')
    expect(app).toContain('dismiss-reincarnation-notice')
    expect(css).toMatch(/\.read-progress\s*\{[^}]*position:\s*absolute/)
    expect(css).toMatch(/\.stage\s*\{[^}]*position:\s*relative/)
  })
})
