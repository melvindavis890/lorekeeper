import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { Host } from "../src/main/host"
import { applyFightEdits, deleteFights, migrateFightKeys, readFightEdits } from "../src/shared/fightEdits"
import { Session } from "../src/shared/fold"
import { parseLog } from "../src/shared/parse"
import { parseTimestamp } from "../src/shared/text"

const line = (clock: string, body: string) => `[Sat Jan 02 ${clock} 2027] ${body}`
const at = (clock: string) => parseTimestamp(`Sat Jan 02 ${clock} 2027`)

/** Two same-name pulls that open in the same second. Every line is invented. */
const SAME_SECOND = [
  line("12:00:00", "You slash a rat for 40 points of damage."),
  line("12:00:00", "You have slain a rat!"),
  line("12:00:00", "You slash a rat for 25 points of damage."),
  line("12:00:03", "You slash a rat for 25 points of damage."),
  line("12:00:04", "You have slain a rat!")
]

describe("same-second fight keys", () => {
  it("gives two same-name pulls in one second different keys", () => {
    const session = new Session("Tessa", [])
    session.ingest(parseLog(SAME_SECOND.join("\n")))
    const fights = session.fightSummaries()
    expect(fights).toHaveLength(2)
    expect(fights[0].key).toBe(`${at("12:00:00")}|a rat|1`)
    expect(fights[1].key).toBe(`${at("12:00:00")}|a rat|2`)
    expect(fights[0].key).not.toBe(fights[1].key)
  })

  it("keeps the second rat after the first is deleted", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-fight-keys-"))
    const log = path.join(dir, "eqlog_Tessa_testserver.txt")
    writeFileSync(log, SAME_SECOND.map((row) => `${row}\n`).join(""))
    const host = new Host({ userData: path.join(dir, "user"), dataDir: path.resolve("data"), network: false, logPath: log })
    try {
      await host.start()
      await host.whenIdle()
      expect(host.snapshot().fightCount).toBe(1)
      await host.command({ type: "delete-fights", ids: [1] })
      expect(host.snapshot().fights).toHaveLength(1)
      expect(host.snapshot().fights[0].damage).toBe(50)
    } finally {
      host.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("maps a saved start|opener key onto every fight that shared it", () => {
    const session = new Session("Tessa", [])
    session.ingest(parseLog(SAME_SECOND.join("\n")))
    const fights = session.fightSummaries()
    const old = `${at("12:00:00")}|a rat`
    const edits = migrateFightKeys(readFightEdits({ hidden: [old], merged: [] }), fights)
    expect(edits.hidden.sort()).toEqual(fights.map((fight) => fight.key).sort())
    expect(applyFightEdits(fights, readFightEdits({ hidden: [old], merged: [] }))).toEqual([])
    const rows = applyFightEdits(fights, { hidden: [], merged: [] })
    expect(deleteFights({ hidden: [], merged: [] }, [rows[0]], fights).hidden).toEqual([fights[0].key])
  })
})
