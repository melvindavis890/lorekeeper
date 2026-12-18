import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"
import { compileAlertPattern } from "../src/shared/alerts"
import { AlertRing, pendingAlertPlays } from "../src/shared/alertQueue"
import { debounce } from "../src/shared/debounce"
import { epicBundleRevision, guidesPreferRefresh, type EpicGuide } from "../src/shared/epics"
import { ReadGeneration } from "../src/shared/readGen"
import { createReportGuard } from "../src/shared/reportGuard"
import { speechPlan } from "../src/shared/speech"
import { formatTimelineClock } from "../src/shared/timeline"
import { arrowMovesSection } from "../src/renderer/sections"
import { caretWithin, focusBlocksSnapshot, foldIsOpen, ITEM_HOVER_MS, nextVlogScroll } from "../src/renderer/renderHold"
import { refreshWikiCache, wikiRefreshDue } from "../src/main/dataRefresh"
import { Host } from "../src/main/host"
import { ItemClient } from "../src/main/itemClient"
import { invalidateLogList, listLogFiles } from "../src/main/logList"
import { snapshotDelivery } from "../src/main/overlaySnapshot"
import { PatchBook } from "../src/main/patches"
import { publishDelay } from "../src/main/publishPace"
import { CRASH_LOG_MAX, crashLogPath, trimCrashLog, writeCrash } from "../src/main/crashLog"
import { writeTextAtomic } from "../src/main/settingsFile"
import { allowAppNavigation, blockNewWindow, planMainClose } from "../src/main/windowLife"
import { DATA_SCHEMA } from "../src/shared/version"

describe("snapshot section cache", () => {
  it("reuses unchanged sections and the log list across snapshots", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-cache-"))
    const log = path.join(dir, "eqlog_Rahh_freeport.txt")
    writeFileSync(log, "[Mon Dec 14 12:00:00 2026] You say, 'ready'\n")
    const host = new Host({ userData: path.join(dir, "user"), dataDir: path.resolve("data"), logPath: log, network: false })
    await host.start()
    await host.whenIdle()
    const first = host.snapshot()
    const second = host.snapshot()
    expect(second.exaltations).toBe(first.exaltations)
    expect(second.leveling).toBe(first.leveling)
    expect(second.quests).toBe(first.quests)
    expect(second.epics).toBe(first.epics)
    expect(second.kunarkKeys).toBe(first.kunarkKeys)
    expect(second.zoneDetail).toBe(first.zoneDetail)
    expect(second.logs).toBe(first.logs)
    const changed = await host.command({ type: "set-level", level: 12 })
    expect(changed.leveling).not.toBe(first.leveling)
    expect(changed.levelUsed).toBe(12)
    expect(host.snapshot().leveling).toBe(changed.leveling)
    host.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it("rescans the log folder when the cache is invalidated", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-logs-"))
    writeFileSync(path.join(dir, "eqlog_Rahh_freeport.txt"), "hi\n")
    const now = 1_000_000
    const first = listLogFiles(dir, { now })
    writeFileSync(path.join(dir, "eqlog_Mira_freeport.txt"), "hi\n")
    expect(listLogFiles(dir, { now: now + 10 }).map((row) => row.character).sort()).toEqual(["Rahh"])
    invalidateLogList()
    expect(listLogFiles(dir, { now: now + 10 }).map((row) => row.character).sort()).toEqual(["Mira", "Rahh"])
    rmSync(dir, { recursive: true, force: true })
  })
})

describe("read generation", () => {
  it("stops an in-flight read when the log switches", () => {
    const reads = new ReadGeneration()
    const token = reads.current
    const kept: string[] = []
    for (const line of ["old-a", "old-b", "old-c"]) {
      if (!reads.isCurrent(token)) break
      if (line === "old-b") reads.bump()
      if (!reads.isCurrent(token)) break
      kept.push(line)
    }
    expect(kept).toEqual(["old-a"])
    expect(reads.isCurrent(token)).toBe(false)
    expect(reads.isCurrent(reads.current)).toBe(true)
  })
})

describe("alert ring and regex cache", () => {
  it("keeps earlier batches when a later one arrives before the snapshot", () => {
    const ring = new AlertRing<string>(3)
    ring.push(["one"])
    ring.push(["two"])
    ring.push(["three"])
    ring.push(["four"])
    expect(ring.latest?.plays).toEqual(["four"])
    expect(ring.all().map((batch) => batch.plays[0])).toEqual(["two", "three", "four"])
    expect(pendingAlertPlays(ring.all()[0].id - 1, ring.all()).plays).toEqual(["two", "three", "four"])
    expect(pendingAlertPlays(ring.headId, ring.all()).plays).toEqual([])
  })

  it("compiles a pattern once", () => {
    const first = compileAlertPattern("QA-(\\d+)")
    const second = compileAlertPattern("QA-(\\d+)")
    expect(first).toBe(second)
    expect(first?.test("qa-4")).toBe(true)
    expect(compileAlertPattern("(")).toBeNull()
  })
})

describe("settings flush", () => {
  it("writes atomically and skips a clean file", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-atomic-"))
    const file = path.join(dir, "settings.json")
    writeTextAtomic(file, "{\"theme\":\"dark\"}\n")
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ theme: "dark" })
    expect(statSync(file).isFile()).toBe(true)
    const host = new Host({ userData: dir, dataDir: path.resolve("data"), network: false })
    host.flushSettings()
    const before = statSync(path.join(dir, "settings.json")).mtimeMs
    host.flushSettings()
    expect(statSync(path.join(dir, "settings.json")).mtimeMs).toBe(before)
    await host.command({ type: "theme", theme: "light" })
    host.flushSettings()
    const saved = JSON.parse(readFileSync(path.join(dir, "settings.json"), "utf8")) as { theme: string }
    expect(saved.theme).toBe("light")
    const written = statSync(path.join(dir, "settings.json")).mtimeMs
    host.flushSettings()
    expect(statSync(path.join(dir, "settings.json")).mtimeMs).toBe(written)
    host.close()
    rmSync(dir, { recursive: true, force: true })
  })
})

describe("item worker exit", () => {
  it("rejects the lookup instead of hanging when the worker exits", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-worker-"))
    const script = path.join(dir, "exit.cjs")
    writeFileSync(script, "const { parentPort } = require('worker_threads')\nparentPort.postMessage({ type: 'ready' })\nparentPort.on('message', () => process.exit(1))\n")
    const client = new ItemClient(path.resolve("data/item_uses.json"), script)
    const note = await Promise.race([
      client.lookup("A Giant Blood Sac"),
      new Promise<never>((_resolve, reject) => setTimeout(() => reject(new Error("hung")), 4000))
    ])
    expect(note.name).toBe("A Giant Blood Sac")
    client.close()
    rmSync(dir, { recursive: true, force: true })
  })
})

describe("timeline clock and redraw hold", () => {
  it("formats ticks with local hours", () => {
    const real = Date.prototype.getUTCHours
    Date.prototype.getUTCHours = () => {
      throw new Error("utc")
    }
    try {
      const t = Date.UTC(2026, 5, 15, 18, 7, 9)
      const d = new Date(t)
      expect(formatTimelineClock(t)).toBe(
        `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}:${String(d.getSeconds()).padStart(2, "0")}`
      )
      expect(formatTimelineClock(Number.NaN)).toBe("")
    } finally {
      Date.prototype.getUTCHours = real
    }
  })

  it("holds a snapshot while a field is active and restores caret, folds, and scroll", () => {
    expect(focusBlocksSnapshot("typing")).toBe(true)
    expect(focusBlocksSnapshot("editable")).toBe(true)
    expect(focusBlocksSnapshot("page")).toBe(false)
    expect(caretWithin({ start: 2, end: 5 }, 4)).toEqual({ start: 2, end: 4 })
    expect(caretWithin(null, 4)).toBeNull()
    expect(foldIsOpen("level-upgrades", ["level-upgrades", "proc:Snare"])).toBe(true)
    expect(foldIsOpen("level-unknown", ["level-upgrades"])).toBe(false)
    expect(nextVlogScroll(400, 120)).toBe(120)
    expect(nextVlogScroll(-1, 120)).toBe(0)
    expect(ITEM_HOVER_MS).toBe(80)
  })
})

describe("speech, arrows, and publish pace", () => {
  it("waits for the voice catalog before calling the first alert silent", () => {
    expect(speechPlan(true, 0, false)).toBe("wait")
    expect(speechPlan(true, 0, true)).toBe("unavailable")
    expect(speechPlan(true, 2, false)).toBe("speak")
    expect(speechPlan(false, 2, true)).toBe("unavailable")
  })

  it("moves sections only from the page", () => {
    expect(arrowMovesSection("ArrowDown", "page")).toBe(true)
    expect(arrowMovesSection("ArrowUp", "page")).toBe(true)
    expect(arrowMovesSection("ArrowDown", "typing")).toBe(false)
    expect(arrowMovesSection("ArrowDown", "button")).toBe(false)
    expect(arrowMovesSection("ArrowUp", "scrollable")).toBe(false)
    expect(arrowMovesSection("Enter", "page")).toBe(false)
  })

  it("slows snapshots while a log is loading", () => {
    expect(publishDelay(false)).toBe(200)
    expect(publishDelay(true)).toBe(1000)
  })

  it("debounces quest search to the last keystroke", () => {
    vi.useFakeTimers()
    const seen: string[] = []
    const push = debounce((value: string) => seen.push(value), 200)
    push("a")
    push("ab")
    vi.advanceTimersByTime(199)
    expect(seen).toEqual([])
    vi.advanceTimersByTime(1)
    expect(seen).toEqual(["ab"])
    vi.useRealTimers()
  })
})

describe("windows, crash log, wiki cache, and patches", () => {
  it("does not hide to the tray when the icon never loaded", () => {
    expect(planMainClose({ minimizeToTray: true, quitting: false, trayReady: false })).toEqual({ hide: false, closeOverlays: true })
    expect(planMainClose({ minimizeToTray: true, quitting: false, trayReady: true })).toEqual({ hide: true, closeOverlays: false })
    expect(allowAppNavigation("file:///tmp/other.txt", "file:///tmp/app.html")).toBe(false)
    expect(allowAppNavigation("file:///tmp/app.html", "file:///tmp/app.html")).toBe(true)
    expect(allowAppNavigation("https://example.com", "file:///tmp/app.html")).toBe(false)
    expect(blockNewWindow()).toEqual({ action: "deny" })
    expect(snapshotDelivery(false, 0)).toEqual({ build: false, main: false, overlays: false })
    expect(snapshotDelivery(false, 1)).toEqual({ build: true, main: false, overlays: true })
    expect(snapshotDelivery(true, 0)).toEqual({ build: true, main: true, overlays: false })
  })

  it("caps the crash log", () => {
    expect(trimCrashLog("abcdef", 4)).toBe("ef")
    const dir = mkdtempSync(path.join(tmpdir(), "lk-crash-cap-"))
    writeCrash(dir, "test", "x".repeat(8000))
    expect(readFileSync(crashLogPath(dir), "utf8")).toContain("xxxx")
    for (let i = 0; i < 40; i++) writeCrash(dir, "test", "y".repeat(8000))
    expect(statSync(crashLogPath(dir)).size).toBeLessThanOrEqual(CRASH_LOG_MAX)
    expect(statSync(`${crashLogPath(dir)}.1`).size).toBeGreaterThan(CRASH_LOG_MAX)
    rmSync(dir, { recursive: true, force: true })
  })

  it("stops a renderer error from reporting itself", () => {
    let n = 0
    const guard = createReportGuard((message) => {
      n += 1
      if (message === "first") guard("nested")
    }, 2)
    expect(guard("first")).toBe(true)
    expect(n).toBe(1)
    expect(guard("second")).toBe(true)
    expect(guard("third")).toBe(false)
    expect(n).toBe(2)
  })

  it("prefers a saved epic refresh over a wiki cache copy", () => {
    const bundled = [{ class: "Warrior", epic_name: "Bundled", steps: [] }] as unknown as EpicGuide[]
    const cached = [{ class: "Warrior", epic_name: "Cached", steps: [] }] as unknown as EpicGuide[]
    const saved = [{ class: "Warrior", epic_name: "Refresh", steps: [] }] as unknown as EpicGuide[]
    const refresh = guidesPreferRefresh({ bundledRevision: epicBundleRevision(bundled), guides: saved }, bundled, cached)
    expect(refresh[0].epic_name).toBe("Refresh")
    expect(guidesPreferRefresh({ bundledRevision: "nope", guides: saved }, bundled, cached)[0].epic_name).toBe("Cached")
  })

  it("skips a fresh wiki cache and keeps it when every file is unchanged", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-wiki-"))
    const files: Record<string, unknown> = {
      "schema.json": { schema: DATA_SCHEMA },
      "spells.json": { classes: {} },
      "ranks.json": {},
      "procs.json": {},
      "epics.json": [{ class: "Shaman" }],
      "stacking.json": {}
    }
    for (const [name, value] of Object.entries(files)) writeFileSync(path.join(dir, name), JSON.stringify(value))
    const now = 5_000_000
    writeFileSync(path.join(dir, "refresh-meta.json"), JSON.stringify({ checkedAt: now, etags: { "schema.json": "\"s\"" } }))
    expect(wikiRefreshDue(now, now + 1000)).toBe(false)
    let calls = 0
    const skipped = await refreshWikiCache(dir, async () => {
      calls += 1
      return { status: 200, body: "" }
    }, { now: now + 1000 })
    expect(skipped).toBeNull()
    expect(calls).toBe(0)
    const conditional = await refreshWikiCache(dir, async (url, headers) => {
      calls += 1
      if (url.endsWith("/schema.json")) expect(headers?.["If-None-Match"]).toBe("\"s\"")
      return { status: 304, body: "", etag: "\"s\"" }
    }, { now: now + 20 * 60 * 60 * 1000, ttlMs: 1000 })
    expect(conditional).toBeNull()
    expect(calls).toBeGreaterThan(0)
    expect(JSON.parse(readFileSync(path.join(dir, "epics.json"), "utf8"))[0].class).toBe("Shaman")
    rmSync(dir, { recursive: true, force: true })
  })

  it("joins duplicate patch refreshes and retries a partial card", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-patch-"))
    const book = new PatchBook(path.join(dir, "patches.json"))
    let listHits = 0
    const html = `window.EQL.News.articles = ${JSON.stringify([{ pageName: "note-a", title: "Hotfix January 2, 2026", start_date_epoch: 100 }])}`
    const fetchText = async (url: string) => {
      if (url.endsWith("/patch-notes")) {
        listHits += 1
        return html
      }
      if (listHits === 1) throw new Error("socket hang up")
      return "<section class=\"news-article-body\"><p>A short official note for the test.</p></section>"
    }
    const first = book.refresh(false, () => undefined, fetchText)
    const second = book.refresh(false, () => undefined, fetchText)
    expect(second).toBe(first)
    await first
    expect(book.cards.some((card) => card.pageName === "note-a" && card.partial)).toBe(true)
    await book.refresh(false, () => undefined, fetchText)
    expect(book.cards.some((card) => card.pageName === "note-a" && card.partial)).toBe(false)
    expect(book.cards.some((card) => card.source === "wiki")).toBe(false)
    rmSync(dir, { recursive: true, force: true })
  })
})

afterEach(() => {
  vi.useRealTimers()
})
