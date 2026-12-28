import { appendFileSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { Host } from "../src/main/host"
import { markTellsRead, resetTellUi, tellUnreadCount } from "../src/renderer/tellsView"
import type { Snapshot } from "../src/shared/view"

const ROOT = path.join(__dirname, "..")
const dirs: string[] = []

afterEach(() => {
  resetTellUi()
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true })
})

function stamp(i: number): string {
  const sec = String(i % 60).padStart(2, "0")
  const min = String(Math.floor(i / 60) % 60).padStart(2, "0")
  const hour = String(8 + Math.floor(i / 3600) % 10).padStart(2, "0")
  return `[Wed Dec 16 ${hour}:${min}:${sec} 2026]`
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function waitForHistoryStart(host: Host, timeoutMs = 20000) {
  const t0 = Date.now()
  while (Date.now() - t0 < timeoutMs) {
    const snap = host.snapshot()
    if (snap.historyLoading || snap.historyProgress === 100) return
    await sleep(20)
  }
}

async function waitHistory(host: Host, timeoutMs = 20000) {
  const t0 = Date.now()
  let sawLoading = false
  while (Date.now() - t0 < timeoutMs) {
    const snap = host.snapshot()
    if (snap.historyLoading) sawLoading = true
    // Progress reads 100 just before the older tells are added, so wait for loading to end too.
    if (!snap.historyLoading && (sawLoading || snap.historyProgress === 100)) return
    await sleep(20)
  }
}

function unreadOf(snap: Snapshot): number {
  return tellUnreadCount(snap.tells, false, snap.logPath)
}

function writeHistoryLog(dir: string, opts: { olderTells: number; tailTells: number; padTo: number }): string {
  const log = path.join(dir, "eqlog_Rahh_freeport.txt")
  const lines = ["[Wed Dec 16 07:00:00 2026] You have entered East Commonlands."]
  for (let i = 0; i < opts.olderTells; i++) lines.push(`${stamp(i)} Mira tells you, 'old ${i}'`)
  let body = `${lines.join("\n")}\n`
  const pad = "[Wed Dec 16 12:30:00 2026] You have entered East Commonlands.\n"
  const tailBudget = Math.max(64 * 1024, opts.tailTells * 80 + 256)
  body += pad.repeat(Math.ceil(Math.max(0, opts.padTo - tailBudget - Buffer.byteLength(body)) / Buffer.byteLength(pad)))
  const tail = ["[Wed Dec 16 12:00:00 2026] You have entered West Commonlands."]
  for (let i = 0; i < opts.tailTells; i++) tail.push(`${stamp(4000 + i)} Guard tells you, 'tail ${i}'`)
  body += `${tail.join("\n")}\n`
  if (Buffer.byteLength(body) < opts.padTo) {
    body += pad.repeat(Math.ceil((opts.padTo - Buffer.byteLength(body)) / Buffer.byteLength(pad)))
  }
  writeFileSync(log, body)
  return log
}

async function withHost(
  log: string,
  maxRead: number,
  run: (host: Host, logPath: string) => Promise<void>
) {
  const dir = path.dirname(log)
  const userData = path.join(dir, "user")
  mkdirSync(userData, { recursive: true })
  const host = new Host({ userData, dataDir: path.join(ROOT, "data"), logPath: log, network: false, maxRead })
  try {
    await run(host, log)
  } finally {
    host.close()
  }
}

/** Feed the renderer at most once per second, matching the main-window history throttle. */
async function watchThrottled(
  host: Host,
  opts: {
    firstDelayMs: number
    until: (snap: Snapshot) => boolean
    onTick?: (elapsed: number, host: Host) => void
    timeoutMs?: number
    reset?: boolean
  }
): Promise<{ snap: Snapshot; unread: number; samples: number[] }> {
  if (opts.reset !== false) resetTellUi()
  const t0 = Date.now()
  let lastFeed = 0
  let fed = false
  const samples: number[] = []
  const timeout = opts.timeoutMs ?? 20000
  while (Date.now() - t0 < timeout) {
    const elapsed = Date.now() - t0
    opts.onTick?.(elapsed, host)
    const snap = host.snapshot()
    if (elapsed >= opts.firstDelayMs && (!fed || elapsed - lastFeed >= 1000 || opts.until(snap))) {
      const unread = unreadOf(snap)
      samples.push(unread)
      lastFeed = elapsed
      fed = true
      if (opts.until(snap) && !snap.reading && !snap.historyLoading && snap.historyProgress === 100) return { snap, unread, samples }
    }
    await sleep(20)
  }
  const snap = host.snapshot()
  return { snap, unread: unreadOf(snap), samples }
}

describe("live tell unread during history load", { timeout: 30000 }, () => {
  it("keeps historical tells read at several launch timings", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "chron-tell-launch-"))
    dirs.push(dir)
    const log = writeHistoryLog(dir, { olderTells: 400, tailTells: 0, padTo: 3 * 1024 * 1024 })
    await withHost(log, 256 * 1024, async (host) => {
      const started = host.start()
      for (const delay of [0, 100, 250, 600]) {
        resetTellUi()
        await sleep(delay)
        const snap = host.snapshot()
        expect(unreadOf(snap), `unread at ${delay} ms`).toBe(0)
      }
      await started
      await host.whenIdle()
      await waitHistory(host)
      expect(unreadOf(host.snapshot())).toBe(0)
      expect(host.snapshot().tells.messages.length).toBeGreaterThan(300)
    })
  })

  it("counts a live tell that arrives before the first throttled snapshot", async () => {
    for (const tailTells of [0, 8]) {
      const dir = mkdtempSync(path.join(os.tmpdir(), "chron-tell-early-"))
      dirs.push(dir)
      const log = writeHistoryLog(dir, { olderTells: 800, tailTells, padTo: 6 * 1024 * 1024 })
      await withHost(log, 256 * 1024, async (host) => {
        const started = host.start()
        await waitForHistoryStart(host)
        await sleep(100)
        appendFileSync(log, "[Wed Dec 16 18:10:00 2026] Joan tells you, 'rez please?'\n")
        const result = await watchThrottled(host, {
          firstDelayMs: 1000,
          until: (snap) => snap.tells.messages.some((row) => row.partner === "Joan" && row.live)
        })
        await started
        await waitHistory(host)
        const done = host.snapshot()
        expect(done.tells.messages.some((row) => row.partner === "Joan" && row.live)).toBe(true)
        expect(unreadOf(done), `tailTells=${tailTells}`).toBe(1)
        expect(result.unread).toBe(1)
        appendFileSync(log, "[Wed Dec 16 18:10:01 2026] You have entered West Commonlands.\n")
        await sleep(200)
        expect(unreadOf(host.snapshot())).toBe(1)
        markTellsRead(done.tells, done.logPath)
        expect(unreadOf(host.snapshot())).toBe(0)
      })
    }
  })

  it("counts a live tell that lands with the finished older history", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "chron-tell-finish-"))
    dirs.push(dir)
    const log = writeHistoryLog(dir, { olderTells: 1200, tailTells: 0, padTo: 8 * 1024 * 1024 })
    await withHost(log, 256 * 1024, async (host) => {
      const started = host.start()
      await waitForHistoryStart(host)
      let sent = false
      const result = await watchThrottled(host, {
        firstDelayMs: 0,
        until: (snap) => snap.tells.messages.some((row) => row.partner === "Joan" && row.live),
        onTick: (_elapsed, current) => {
          const snap = current.snapshot()
          if (!sent && snap.historyLoading && snap.historyProgress >= 80) {
            appendFileSync(log, "[Wed Dec 16 18:11:00 2026] Joan tells you, 'late tell'\n")
            sent = true
          }
        }
      })
      await started
      await waitHistory(host)
      expect(sent).toBe(true)
      expect(host.snapshot().tells.messages.some((row) => row.partner === "Joan" && row.live)).toBe(true)
      expect(unreadOf(host.snapshot())).toBe(1)
      expect(result.unread).toBe(1)
    })
  })

  it("counts bursts of live tells across a throttled history load", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "chron-tell-burst-"))
    dirs.push(dir)
    const log = writeHistoryLog(dir, { olderTells: 1200, tailTells: 4, padTo: 8 * 1024 * 1024 })
    await withHost(log, 256 * 1024, async (host) => {
      const started = host.start()
      await waitForHistoryStart(host)
      let burst = 0
      let extra = 0
      const result = await watchThrottled(host, {
        firstDelayMs: 1000,
        until: (snap) => snap.tells.messages.filter((row) => row.live && row.direction === "in").length >= 12,
        onTick: (elapsed) => {
          if (burst < 3 && elapsed >= 100) {
            appendFileSync(log, `[Wed Dec 16 18:12:0${burst} 2026] Joan tells you, 'burst ${burst}'\n`)
            burst++
          } else if (burst >= 3 && extra < 9 && elapsed >= 400 + extra * 200) {
            appendFileSync(log, `[Wed Dec 16 18:13:${String(extra).padStart(2, "0")} 2026] Soandso tells you, 'more ${extra}'\n`)
            extra++
          }
        }
      })
      await started
      await waitHistory(host)
      expect(burst).toBe(3)
      expect(extra).toBe(9)
      expect(host.snapshot().tells.messages.filter((row) => row.live && row.direction === "in")).toHaveLength(12)
      expect(unreadOf(host.snapshot())).toBe(12)
      expect(result.unread).toBe(12)
    })
  })

  it("counts a live tell on a log larger than the default 40 MB cutoff", { timeout: 60000 }, async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "chron-tell-40mb-"))
    dirs.push(dir)
    const log = writeHistoryLog(dir, { olderTells: 200, tailTells: 0, padTo: 41 * 1024 * 1024 })
    expect(statSync(log).size).toBeGreaterThan(40 * 1024 * 1024)
    await withHost(log, 40 * 1024 * 1024, async (host) => {
      const started = host.start()
      await waitForHistoryStart(host)
      await sleep(100)
      appendFileSync(log, "[Wed Dec 16 18:14:00 2026] Joan tells you, 'over forty'\n")
      const result = await watchThrottled(host, {
        firstDelayMs: 1000,
        timeoutMs: 20000,
        until: (snap) => snap.tells.messages.some((row) => row.partner === "Joan" && row.live)
      })
      await started
      await waitHistory(host, 30000)
      expect(host.snapshot().tells.messages.some((row) => row.message === "old 0")).toBe(true)
      expect(unreadOf(host.snapshot())).toBe(1)
      expect(result.unread).toBe(1)
    })
  })

  it("keeps historical tells read after a failed first open and a later retry", { timeout: 15000 }, async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "chron-tell-busy-"))
    dirs.push(dir)
    const log = path.join(dir, "eqlog_Rahh_freeport.txt")
    const lines = ["[Wed Dec 16 12:00:00 2026] You have entered East Commonlands."]
    for (let i = 0; i < 12; i++) lines.push(`${stamp(i)} Mira tells you, 'old ${i}'`)
    mkdirSync(log)
    await withHost(log, 40 * 1024 * 1024, async (host) => {
      const started = host.start()
      await started
      await host.whenIdle()
      expect(host.snapshot().tells.messages).toHaveLength(0)
      rmSync(log, { recursive: true, force: true })
      writeFileSync(log, `${lines.join("\n")}\n`)
      const t0 = Date.now()
      while (host.snapshot().tells.messages.length < 12 && Date.now() - t0 < 5000) await sleep(50)
      const loaded = host.snapshot()
      expect(loaded.tells.messages).toHaveLength(12)
      expect(loaded.tells.messages.every((row) => !row.live)).toBe(true)
      expect(unreadOf(loaded)).toBe(0)
      appendFileSync(log, "[Wed Dec 16 18:20:00 2026] Joan tells you, 'rez please?'\n")
      const t1 = Date.now()
      while (!host.snapshot().tells.messages.some((row) => row.partner === "Joan") && Date.now() - t1 < 5000) await sleep(50)
      expect(host.snapshot().tells.messages.some((row) => row.partner === "Joan" && row.live)).toBe(true)
      expect(unreadOf(host.snapshot())).toBe(1)
    })
  })

  it("marks the first live tell in an initially empty log unread until Tells is opened", { timeout: 15000 }, async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "chron-tell-empty-"))
    dirs.push(dir)
    const log = path.join(dir, "eqlog_Rahh_freeport.txt")
    writeFileSync(log, "")
    await withHost(log, 40 * 1024 * 1024, async (host) => {
      await host.start()
      await host.whenIdle()
      expect(host.snapshot().tells.messages).toHaveLength(0)
      expect(unreadOf(host.snapshot())).toBe(0)
      appendFileSync(log, "[Wed Dec 16 18:21:00 2026] Joan tells you, 'first tell'\n")
      const t0 = Date.now()
      while (!host.snapshot().tells.messages.some((row) => row.partner === "Joan") && Date.now() - t0 < 5000) await sleep(50)
      const first = host.snapshot()
      expect(first.tells.messages.some((row) => row.partner === "Joan" && row.live)).toBe(true)
      expect(unreadOf(first)).toBe(1)
      appendFileSync(log, "[Wed Dec 16 18:21:01 2026] You have entered West Commonlands.\n")
      const t1 = Date.now()
      while (!/West Commonlands/.test(host.snapshot().zone || "") && Date.now() - t1 < 5000) await sleep(50)
      expect(unreadOf(host.snapshot())).toBe(1)
      markTellsRead(host.snapshot().tells, host.snapshot().logPath)
      expect(unreadOf(host.snapshot())).toBe(0)
    })
  })
})
