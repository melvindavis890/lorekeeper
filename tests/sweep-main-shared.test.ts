import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { Host } from "../src/main/host"
import { createAlertFromLine, evaluateAlerts, type AlertContext, type AlertRule } from "../src/shared/alerts"
import { epicBundleRevision, guidesPreferRefresh, type EpicGuide } from "../src/shared/epics"
import { Session } from "../src/shared/fold"
import { parseLine } from "../src/shared/parse"
import { applyFactionLines, parseFactionLine, racesFromJson } from "../src/shared/races"
import { formatKillDate } from "../src/shared/raids"
import { namedMatch } from "../src/shared/zones"

const races = racesFromJson(JSON.parse(readFileSync("data/races.json", "utf8"))).races
const DATA = path.resolve("data")

function stamp(body: string): string {
  return `[Mon Dec 14 22:00:00 2026] ${body}`
}

function ctx(body: string, event: ReturnType<typeof parseLine> = null): AlertContext {
  return {
    body,
    event,
    fadedBuffs: [],
    knownBuffs: new Set<string>(),
    zoneKind: null,
    now: 1_700_000_000_000,
    lastFired: new Map(),
    masterVolume: 100
  }
}

describe("named mob matching", () => {
  it("matches the named mob and ignores a minion whose name only contains it", () => {
    expect(namedMatch("Xalgoz")?.name).toBe("Xalgoz")
    expect(namedMatch("Emperor Chottal")?.name).toBe("Emperor Chottal")
    expect(namedMatch("Minions of Xalgoz")).toBeNull()
    expect(namedMatch("a minion of Xalgoz")).toBeNull()
  })

  it("does not treat a minion kill as a named slain alert", () => {
    const rule: AlertRule = {
      id: "named",
      name: "Named",
      enabled: true,
      trigger: { type: "namedSlain" },
      action: "speech",
      sound: "chime",
      speech: "{victim} is down",
      volume: 100,
      cooldownSec: 0,
      voice: null,
      rate: null
    }
    const minion = parseLine(stamp("You have slain Minions of Xalgoz!"))
    expect(minion?.kind).toBe("death")
    expect(evaluateAlerts([rule], ctx(minion!.raw, minion))).toEqual([])
    const named = parseLine(stamp("You have slain Xalgoz!"))
    expect(evaluateAlerts([rule], ctx(named!.raw, named))[0].speech).toBe("Xalgoz is down")
  })

  it("does not label a minion fight as the named mob", () => {
    const session = new Session("Mira", [])
    for (const body of ["You slash Minions of Xalgoz for 40 points of damage.", "You have slain Minions of Xalgoz!"]) {
      const ev = parseLine(stamp(body))
      if (ev) session.apply(ev)
    }
    expect(session.fightSummaries()[0]?.named).toBeNull()
  })
})

describe("raid kill dates", () => {
  const zone = process.env.TZ
  beforeAll(() => {
    process.env.TZ = "America/New_York"
  })
  afterAll(() => {
    if (zone === undefined) delete process.env.TZ
    else process.env.TZ = zone
  })

  it("formats a kill on the local calendar day", () => {
    const evening = new Date(2026, 11, 15, 22, 0, 0).getTime()
    expect(formatKillDate(evening)).toBe("2026-12-15")
    expect(formatKillDate(0)).toBe("")
  })
})

describe("alerts drafted from one line", () => {
  it("matches the whole log body and ignores the same words inside chat", () => {
    const rule = createAlertFromLine(stamp("A goblin hits YOU for 12 points of damage."))
    expect(rule.trigger).toEqual({ type: "regex", pattern: "^A goblin hits YOU for ([\\d,]+) points of damage\\.$" })
    expect(evaluateAlerts([rule], ctx("A goblin hits YOU for 40 points of damage."))[0].speech).toBe("Log match. 40")
    expect(evaluateAlerts([rule], ctx("Mira says, 'A goblin hits YOU for 40 points of damage.'"))).toEqual([])
  })
})

describe("race achievement lines", () => {
  it("unlocks from a system achievement line and ignores chat that quotes one", () => {
    expect(parseFactionLine("You have completed the achievement Unlock: Barbarian.", races)?.raceId).toBe("barbarian")
    expect(parseFactionLine("Mira says, 'Nice achievement unlocking Barbarian!'", races)).toBeNull()
    expect(parseFactionLine("You say, 'You have completed the achievement Unlock: Barbarian.'", races)).toBeNull()
    const book = applyFactionLines({}, races, ["Tolin auctions, 'WTS Barbarian achievement'"])
    expect(book.barbarian?.unlocked).toBeFalsy()
  })
})

describe("epic log hints", () => {
  it("falls back when a saved epic refresh is missing steps", () => {
    const bundled = [{ class: "Warrior", epic_name: "Bundled", steps: [] }] as unknown as EpicGuide[]
    const fallback = [{ class: "Warrior", epic_name: "Fallback", steps: [] }] as unknown as EpicGuide[]
    const broken = { bundledRevision: epicBundleRevision(bundled), guides: [{ class: "Warrior", epic_name: "Broken" }] }
    expect(guidesPreferRefresh(broken, bundled, fallback)[0].epic_name).toBe("Fallback")
  })
})

describe("host chat and overlay persistence", () => {
  it("does not unlock a race from a chat line", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-sweep-"))
    try {
      const log = path.join(dir, "eqlog_Mira_testserver.txt")
      writeFileSync(log, [
        stamp("Mira says, 'You have completed the achievement Unlock: Barbarian.'"),
        stamp("You have completed the achievement Unlock: Barbarian.")
      ].join("\r\n") + "\r\n")
      const host = new Host({ userData: dir, dataDir: DATA, network: false, logPath: log })
      await host.start()
      await host.whenIdle()
      await host.whenHistoryIdle()
      const barb = host.snapshot().races.rows.find((row) => row.id === "barbarian")
      expect(barb?.complete).toBe(true)
      host.close()

      writeFileSync(log, [
        stamp("Mira says, 'You have completed the achievement Unlock: Barbarian.'")
      ].join("\r\n") + "\r\n")
      const chatOnly = new Host({ userData: path.join(dir, "chat"), dataDir: DATA, network: false, logPath: log })
      await chatOnly.start()
      await chatOnly.whenIdle()
      await chatOnly.whenHistoryIdle()
      expect(chatOnly.snapshot().races.rows.find((row) => row.id === "barbarian")?.complete).toBeFalsy()
      chatOnly.close()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("saves overlays closed when the overlays command runs", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-overlay-"))
    try {
      const host = new Host({ userData: dir, dataDir: DATA, network: false })
      await host.start()
      expect(host.overlays).toBe(true)
      await host.run({ type: "overlays", open: false })
      host.flushSettings()
      host.close()
      const saved = JSON.parse(readFileSync(path.join(dir, "settings.json"), "utf8")) as { overlays?: boolean }
      expect(saved.overlays).toBe(false)
      const again = new Host({ userData: dir, dataDir: DATA, network: false })
      expect(again.overlays).toBe(false)
      again.close()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
