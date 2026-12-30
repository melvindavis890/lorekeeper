import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { Host } from "../src/main/host"
import { Session } from "../src/shared/fold"
import { parseLine } from "../src/shared/parse"

const olderLines = [
  "[Mon Dec 14 10:00:00 2026] You have entered The Greater Faydark.",
  "[Mon Dec 14 10:00:01 2026] You slash a moss snake for 40 points of damage.",
  "[Mon Dec 14 10:00:02 2026] You shoot a moss snake for 50 points of damage.",
  "[Mon Dec 14 10:00:03 2026] You shoot a moss snake for 50 points of damage.",
  "[Mon Dec 14 10:00:06 2026] You shoot a moss snake for 50 points of damage.",
  "[Mon Dec 14 10:00:08 2026] You have slain a moss snake!"
]
const tailLines = [
  "[Mon Dec 14 12:00:00 2026] You slash a moss snake for 20 points of damage.",
  "[Mon Dec 14 12:00:04 2026] You slash a moss snake for 10 points of damage.",
  "[Mon Dec 14 12:00:05 2026] You have slain a moss snake!"
]

function ingest(session: Session, lines: string[]) {
  for (const row of lines) {
    const ev = parseLine(row)
    if (ev) session.apply(ev)
  }
}

describe("older compact history", () => {
  it("keeps total damage, lanes, Your row, bow hits, and zone damage in agreement", () => {
    const older = new Session("Rahh", [])
    older.useCompact()
    ingest(older, olderLines)
    const live = new Session("Rahh", [])
    ingest(live, tailLines)
    live.absorbHistory(older.exportHistory())
    const session = live.detail("session")
    const zone = live.detail("zone")
    const you = session.actors.find((row) => row.you)
    const laneSum = session.lanes.melee + session.lanes.archery + session.lanes.spells + session.lanes.procs + session.lanes.shields + session.lanes.other
    expect(session.damage).toBe(220)
    expect(laneSum).toBe(220)
    expect(you?.damage).toBe(220)
    expect(session.bow?.hits).toBe(3)
    expect(zone.damage).toBe(220)
    expect(live.fightSummaries().some((fight) => fight.id < 0 && fight.arrows === 3)).toBe(true)
  })

  it("lists the older archery fight on Bows", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-history-bow-"))
    const log = path.join(dir, "eqlog_Rahh_freeport.txt")
    const older = olderLines.map((row) => `${row}\n`).join("")
    const tail = tailLines.map((row) => `${row}\n`).join("")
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
      const bows = host.snapshot().bows.options.filter((row) => row.group === "fight")
      expect(bows.some((row) => row.arrows === 3)).toBe(true)
      expect(host.snapshot().session.damage).toBe(220)
      expect(host.snapshot().bows.options.find((row) => row.id === "session")?.arrows).toBe(3)
    } finally {
      host.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
