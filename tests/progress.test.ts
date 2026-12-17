import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { Host } from "../src/main/host"

function stamp(body: string, when: string): string {
  return `[${when}] ${body}\n`
}

describe("history progress", () => {
  it("picks up raid kills, levels, and AA from the older prefix", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-progress-"))
    const log = path.join(dir, "eqlog_Rahh_freeport.txt")
    const older = [
      stamp("[20 SHM] Rahh (Barbarian) ZONE: Cabilis (cabeast)", "Mon Dec 01 10:00:00 2026"),
      stamp("You have gained a level! Welcome to level 21!", "Mon Dec 01 10:05:00 2026"),
      stamp("You have entered The Ruins of Sebilis 4 (Refined).", "Mon Dec 01 11:00:00 2026"),
      stamp("Trakanon has been slain by Vaser!", "Mon Dec 01 11:05:00 2026"),
      stamp("You have gained an ability point!  You now have 4 ability points.", "Mon Dec 01 11:06:00 2026")
    ].join("")
    const tail = [
      stamp("You say, 'ready'", "Mon Dec 14 12:00:00 2026"),
      stamp("[44 WAR/MNK/ROG] Rahh (Barbarian) ZONE: East Commonlands (ecommons)", "Mon Dec 14 12:00:01 2026"),
      stamp("You crush a moss snake for 25 points of damage.", "Mon Dec 14 12:00:05 2026")
    ].join("")
    writeFileSync(log, older + tail)
    const host = new Host({
      userData: path.join(dir, "user"),
      dataDir: path.resolve("data"),
      logPath: log,
      maxRead: Buffer.byteLength(tail),
      network: false
    })
    await host.start()
    await host.whenIdle()
    const early = host.snapshot()
    expect(early.raids.defeated).toBe(0)
    expect(early.charts.earned).toBe(0)
    expect(early.level).toBe(44)
    await host.whenHistoryIdle()
    const done = host.snapshot()
    expect(done.raids.defeated).toBe(1)
    expect(done.raids.total).toBe(45)
    expect(done.raids.miniTotal).toBe(13)
    const trakanon = done.raids.groups.flatMap((group) => group.zones.flatMap((zone) => zone.targets)).filter((row) => row.name === "Trakanon")
    expect(trakanon.every((row) => row.kills === 1 && row.tierBadge === "D4 Refined" && row.first === "2026-12-01")).toBe(true)
    expect(done.charts.earned).toBe(1)
    expect(done.charts.unspent).toBe(4)
    expect(done.charts.levels.some((point) => point.dashed && point.level === 44)).toBe(true)
    expect(done.level).toBe(44)
    expect(done.session.damage).toBeGreaterThanOrEqual(25)
    host.close()
    rmSync(dir, { recursive: true, force: true })
  })
})