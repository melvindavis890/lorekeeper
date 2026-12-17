import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { performance } from "node:perf_hooks"
import { describe, expect, it } from "vitest"
import { charmBreakListenerCount } from "../src/shared/charm"
import { Host } from "../src/main/host"

const FULL = process.env.SOAK === "1"
const minutes = FULL ? 30 : 0.2

describe("simulated play", () => {
  it(
    FULL ? "runs for 30 minutes without leaking listeners or heap" : "runs a short simulated fight without leaking listeners",
    async () => {
      const dir = mkdtempSync(path.join(tmpdir(), "lk-soak-"))
      const user = path.join(dir, "user")
      mkdirSync(user, { recursive: true })
      const log = path.join(dir, "eqlog_Rahh_freeport.txt")
      writeFileSync(log, "[Wed Dec 16 12:00:00 2026] You have entered West Karana.\n")
      const beforeListeners = charmBreakListenerCount()
      const host = new Host({
        userData: user,
        dataDir: path.resolve("data"),
        logPath: log,
        network: false,
        maxRead: 8 * 1024 * 1024
      })
      await host.start()
      await host.whenIdle()
      const heap: number[] = []
      // Monotonic clock. A wall-clock step must not cut the soak short.
      const started = performance.now()
      const duration = minutes * 60 * 1000
      let i = 0
      let lastHeap = process.memoryUsage().heapUsed
      while (performance.now() - started < duration) {
        let block = ""
        for (let n = 0; n < 40; n++) {
          i++
          // Six hits, one second apart, then a gap so the fight closes and lasts long enough to list.
          const fight = Math.floor((i - 1) / 6)
          const step = (i - 1) % 6
          const total = fight * 30 + step
          const min = String(Math.floor(total / 60) % 60).padStart(2, "0")
          const sec = String(total % 60).padStart(2, "0")
          const hour = String(12 + Math.floor(total / 3600) % 6).padStart(2, "0")
          block += `[Wed Dec 16 ${hour}:${min}:${sec} 2026] You slash a moss snake for ${10 + (i % 20)} points of damage.\n`
        }
        appendFileSync(log, block)
        await new Promise((resolve) => setTimeout(resolve, FULL ? 200 : 50))
        if (global.gc) global.gc()
        const heapUsed = process.memoryUsage().heapUsed
        heap.push(heapUsed)
        lastHeap = heapUsed
      }
      await new Promise((resolve) => setTimeout(resolve, 300))
      const snap = host.snapshot()
      expect(snap.meter.damage).toBeGreaterThan(0)
      expect(snap.fightCount).toBeGreaterThan(1)
      host.close()
      await new Promise((resolve) => setTimeout(resolve, 200))
      expect(charmBreakListenerCount()).toBe(beforeListeners)
      if (heap.length > 4) {
        const warm = heap[Math.min(2, heap.length - 1)]
        expect(lastHeap).toBeLessThan(warm + 80 * 1024 * 1024)
      }
      rmSync(dir, { recursive: true, force: true })
    },
    (FULL ? 40 : 2) * 60 * 1000
  )
})
