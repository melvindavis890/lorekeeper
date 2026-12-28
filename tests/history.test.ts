import { createWriteStream, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs"
import { once } from "node:events"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { Session } from "../src/shared/fold"
import { historyCutoff, scanLogPrefix, shouldReadOlder } from "../src/shared/history"
import { parseLine } from "../src/shared/parse"
import { Host } from "../src/main/host"

function stamp(body: string, when: string): string {
  return `[${when}] ${body}\n`
}

describe("older history", () => {
  it("knows when to keep reading and which days to keep", () => {
    const last = Date.parse("2026-12-14T12:00:00Z")
    expect(shouldReadOlder("all", 50 * 1024 * 1024, 40 * 1024 * 1024)).toBe(true)
    expect(shouldReadOlder("40mb", 500 * 1024 * 1024, 40 * 1024 * 1024)).toBe(false)
    expect(shouldReadOlder("all", 1024, 40 * 1024 * 1024)).toBe(false)
    const week = historyCutoff("7d", last)
    expect(week).toBe(last - 7 * 86400000)
    expect(historyCutoff("30d", last)).toBe(last - 30 * 86400000)
    expect(historyCutoff("all", last)).toBeNull()
    expect(historyCutoff("40mb", last)).toBeNull()
  })

  it("merges an older pass without replacing a newer /who", () => {
    const older = new Session("Rahh", [])
    older.useCompact()
    older.ingest([
      parseLine("[Mon Dec 14 10:00:00 2026] [40 SHM] Rahh (Barbarian) ZONE: Cabilis (cabeast)")!,
      parseLine("[Mon Dec 14 10:00:01 2026] You gain experience! (4%)")!,
      parseLine("[Mon Dec 14 10:00:02 2026] --You have looted a Bone Chips from a moss snake's corpse.--")!,
      parseLine("[Mon Dec 14 10:00:03 2026] You hit a moss snake for 12 points of fire damage by Puma Maw.")!,
      parseLine("[Mon Dec 14 10:00:04 2026] You crush a moss snake for 100 points of damage.")!
    ])
    const live = new Session("Rahh", [])
    live.ingest([
      parseLine("[Mon Dec 14 12:00:01 2026] [44 SHM/NEC/RNG] Rahh (Iksar) ZONE: Freeport (freportw)")!,
      parseLine("[Mon Dec 14 12:00:05 2026] You crush a moss snake for 50 points of damage.")!
    ])
    live.absorbHistory(older.exportHistory())
    const detail = live.detail("session")
    expect(detail.damage).toBe(162)
    expect(detail.xpPct).toBe(4)
    expect(live.loot.map((row) => row.item)).toContain("a Bone Chips")
    expect(live.whoClasses).toEqual(["SHM", "NEC", "RNG"])
    expect(live.level).toBe(44)
    expect(live.race).toBe("Iksar")
    expect(detail.procs.some((proc) => proc.name === "Puma Maw" && proc.count >= 1)).toBe(true)
    expect(live.fightSummaries().some((fight) => fight.id < 0 && fight.damage >= 100)).toBe(true)
  })

  it("carries older pet names across history merge so short pets stay out of later ownership checks", () => {
    const older = new Session("Rahh", [])
    older.useCompact()
    older.ingest([
      parseLine("[Mon Dec 14 10:00:00 2026] Labn says, 'My leader is Rahh.'")!,
      parseLine("[Mon Dec 14 10:00:01 2026] Labn told you, 'Attacking a moss snake Master.'")!,
      parseLine("[Mon Dec 14 10:00:02 2026] Labn crushes a moss snake for 22 points of damage.")!
    ])
    const live = new Session("Rahh", [])
    live.ingest([
      parseLine("[Mon Dec 14 12:00:01 2026] You crush a moss snake for 10 points of damage.")!
    ])
    expect(live.yourPetTellNames()).toEqual([])
    live.absorbHistory(older.exportHistory())
    expect(live.yourPetTellNames()).toEqual(["labn"])
    expect(live.petRevision).toBeGreaterThan(0)
  })

  it("lets newer pet ownership win when older history names the same pet", () => {
    const older = new Session("Rahh", [])
    older.useCompact()
    older.ingest([
      parseLine("[Mon Dec 14 10:00:00 2026] Labn says, 'My leader is Rahh.'")!,
      parseLine("[Mon Dec 14 10:00:01 2026] Labn told you, 'Attacking a moss snake Master.'")!,
      parseLine("[Mon Dec 14 10:00:02 2026] Labn crushes a moss snake for 22 points of damage.")!,
      parseLine("[Mon Dec 14 10:00:03 2026] Lobekn says, 'My leader is Rahh.'")!
    ])
    const live = new Session("Rahh", [])
    live.ingest([
      parseLine("[Mon Dec 14 12:00:00 2026] Labn says, 'My leader is Vectron.'")!,
      parseLine("[Mon Dec 14 12:00:01 2026] Labn crushes a moss snake for 18 points of damage.")!,
      parseLine("[Mon Dec 14 12:00:02 2026] You crush a moss snake for 10 points of damage.")!
    ])
    live.absorbHistory(older.exportHistory())
    expect(live.yourPetTellNames()).toEqual(["lobekn"])
    const detail = live.detail("session")
    const vectron = detail.actors.find((row) => row.name === "Vectron")
    expect(vectron?.pets.map((pet) => pet.name)).toEqual(["Labn"])
    expect(detail.actors.find((row) => row.you)?.pets.map((pet) => pet.name) || []).not.toContain("Labn")
  })

  it("drops events older than the selected window", () => {
    const session = new Session("Rahh", [])
    session.useCompact()
    const last = Date.parse("Mon Dec 14 2026 12:00:00")
    const cutoff = historyCutoff("7d", last)!
    const lines = [
      "[Tue Dec 01 10:00:00 2026] You gain experience! (9%)",
      "[Thu Dec 10 10:00:00 2026] You gain experience! (3%)",
      "[Thu Dec 10 10:00:02 2026] You crush a moss snake for 20 points of damage."
    ]
    for (const row of lines) {
      const ev = parseLine(row)
      if (!ev || ev.t < cutoff) continue
      session.apply(ev)
    }
    const slice = session.exportHistory()
    expect(slice.xpPct).toBe(3)
    expect(slice.damage).toBe(20)
  })

  it("opens the tail first, then fills older fights without blocking the read", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-host-"))
    const log = path.join(dir, "eqlog_Rahh_freeport.txt")
    const older = [
      stamp("[40 SHM] Rahh (Barbarian) ZONE: Cabilis (cabeast)", "Mon Dec 14 10:00:00 2026"),
      stamp("You gain experience! (4%)", "Mon Dec 14 10:00:01 2026"),
      stamp("--You have looted a Bone Chips from a moss snake's corpse.--", "Mon Dec 14 10:00:02 2026"),
      stamp("You crush a moss snake for 80 points of damage.", "Mon Dec 14 10:00:04 2026")
    ].join("")
    const tail = [
      stamp("You say, 'ready'", "Mon Dec 14 12:00:00 2026"),
      stamp("[44 SHM/NEC] Rahh (Iksar) ZONE: Freeport (freportw)", "Mon Dec 14 12:00:01 2026"),
      stamp("You crush a moss snake for 25 points of damage.", "Mon Dec 14 12:00:05 2026")
    ].join("")
    writeFileSync(log, older + tail)
    const host = new Host({
      userData: path.join(dir, "user"),
      dataDir: path.resolve("data"),
      logPath: log,
      maxRead: tail.length,
      network: false
    })
    await host.start()
    await host.whenIdle()
    const early = host.snapshot()
    expect(early.reading).toBe(false)
    expect(early.whoClasses).toEqual(["SHM", "NEC"])
    expect(early.session.damage).toBeGreaterThanOrEqual(25)
    await host.whenHistoryIdle()
    const done = host.snapshot()
    expect(done.historyLoading).toBe(false)
    expect(done.history).toBe("all")
    expect(done.session.damage).toBeGreaterThanOrEqual(105)
    expect(done.session.xpPct).toBe(4)
    expect(done.loot.some((row) => row.item === "a Bone Chips")).toBe(true)
    expect(done.whoClasses).toEqual(["SHM", "NEC"])
    expect(done.level).toBe(44)
    host.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it("hides short pet tells that only older history identified", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-history-pets-"))
    const log = path.join(dir, "eqlog_Rahh_freeport.txt")
    const older = [
      stamp("Labn says, 'My leader is Rahh.'", "Mon Dec 14 10:00:00 2026"),
      stamp("Labn told you, 'Attacking a moss snake Master.'", "Mon Dec 14 10:00:01 2026"),
      stamp("Labn tells you, 'hello'", "Mon Dec 14 10:00:02 2026")
    ].join("")
    const tail = [
      stamp("Joan tells you, 'rez please?'", "Mon Dec 14 12:00:00 2026"),
      stamp("You crush a moss snake for 25 points of damage.", "Mon Dec 14 12:00:05 2026")
    ].join("")
    writeFileSync(log, older + tail)
    const host = new Host({
      userData: path.join(dir, "user"),
      dataDir: path.resolve("data"),
      logPath: log,
      maxRead: tail.length,
      network: false
    })
    try {
      await host.start()
      await host.whenIdle()
      await host.whenHistoryIdle()
      expect(host.snapshot().tells.messages.map((row) => row.partner)).toEqual(["Joan"])
    } finally {
      host.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("streams a 500MB log without keeping the raw lines", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-big-"))
    const file = path.join(dir, "eqlog_Rahh_freeport.txt")
    const prefix = [
      stamp("[44 SHM/NEC/RNG] Rahh (Iksar) ZONE: Cabilis (cabeast)", "Mon Dec 14 10:00:00 2026"),
      stamp("You gain experience! (1.5%)", "Mon Dec 14 10:00:01 2026"),
      stamp("--You have looted a Bone Chips from a moss snake's corpse.--", "Mon Dec 14 10:00:02 2026"),
      stamp("You hit a moss snake for 9 points of fire damage by Puma Maw.", "Mon Dec 14 10:00:03 2026")
    ].join("")
    const damage = stamp("You crush a moss snake for 40 points of damage.", "Mon Dec 14 10:00:05 2026")
    const target = 500 * 1024 * 1024
    const ws = createWriteStream(file)
    ws.write(prefix)
    let size = Buffer.byteLength(prefix)
    const damageChunk = Buffer.from(damage.repeat(1000))
    for (let i = 0; i < 30; i++) {
      if (!ws.write(damageChunk)) await once(ws, "drain")
      size += damageChunk.length
    }
    // The rest of the file is long lines that are not log rows. The scan still
    // has to stream every byte, and parseLine rejects them on the first character.
    const pad = Buffer.alloc(1024 * 1024, 0x78)
    pad[pad.length - 1] = 0x0a
    while (size < target) {
      if (!ws.write(pad)) await once(ws, "drain")
      size += pad.length
    }
    ws.end()
    await once(ws, "finish")
    expect(statSync(file).size).toBeGreaterThanOrEqual(target)

    const session = new Session("Rahh", [])
    session.useCompact()
    let ticks = 0
    const timer = setInterval(() => {
      ticks++
    }, 30)
    const started = process.memoryUsage().heapUsed
    try {
      await scanLogPrefix({
        file,
        end: statSync(file).size,
        onLine: (row) => {
          const ev = parseLine(row)
          if (ev) session.apply(ev)
        }
      })
    } finally {
      clearInterval(timer)
    }
    const slice = session.exportHistory()
    if (typeof global.gc === "function") global.gc()
    const heap = process.memoryUsage().heapUsed
    expect(ticks).toBeGreaterThan(5)
    expect(slice.damage).toBeGreaterThan(1_000_000)
    expect(slice.xpPct).toBe(1.5)
    expect(slice.loot.some((row) => row.item === "a Bone Chips")).toBe(true)
    expect(slice.whoClasses).toEqual(["SHM", "NEC", "RNG"])
    expect(slice.procs.some((proc) => proc.name === "Puma Maw")).toBe(true)
    expect(heap - started).toBeLessThan(180 * 1024 * 1024)
    rmSync(dir, { recursive: true, force: true })
  }, 180000)
})
