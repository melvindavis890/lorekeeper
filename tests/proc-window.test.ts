import { mkdtempSync, rmSync, writeFileSync, appendFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { Host } from "../src/main/host"
import { Session } from "../src/shared/fold"
import { parseLog } from "../src/shared/parse"
import { applyCatalogLinks, applyRankData, buildBuffProcIndex, MANUAL_BUFF_PROCS } from "../src/shared/buffprocs"
import { procCatalogFromJson } from "../src/shared/procdata"
import { rankIndexFromJson } from "../src/shared/ranks"
import { decodeSnapshotWire, isSnapshotWire, SnapshotFeed } from "../src/shared/snapshotWire"
import { procClassLabel } from "../src/shared/procClass"
import { readFileSync } from "node:fs"

const DATA = path.resolve("data")
const catalog = procCatalogFromJson(JSON.parse(readFileSync(path.join(DATA, "procs.json"), "utf8")))
const ranks = rankIndexFromJson(JSON.parse(readFileSync(path.join(DATA, "ranks.json"), "utf8")))
const spells = JSON.parse(readFileSync(path.join(DATA, "spells.json"), "utf8")) as { classes: Record<string, { spells: { name: string; is_buff?: boolean; effects?: string; buff?: { effect_summary?: string; log_messages?: { wears_off?: string } } }[] }> }

function linkedSession(character = "Tamsin"): Session {
  const spellLikes = Object.values(spells.classes).flatMap((row) => row.spells)
  const links = buildBuffProcIndex(spellLikes, MANUAL_BUFF_PROCS)
  applyRankData(links, ranks)
  applyCatalogLinks(links, catalog.links)
  const session = new Session(character, catalog.rules, links, catalog.notProcs)
  const blade = catalog.rules.find((rule) => /spellblade/i.test(rule.name))
  void blade
  const names = ((JSON.parse(readFileSync(path.join(DATA, "procs.json"), "utf8")) as { invocations?: { invocation?: string; compatible_spells?: { spell?: string }[] }[] }).invocations ?? [])
    .filter((row) => /spellblade/i.test(row.invocation || ""))
    .flatMap((row) => (row.compatible_spells ?? []).map((spell) => spell.spell || "").filter(Boolean))
  session.setSpellbladeSpells(names)
  return session
}

const at = (sec: number, body: string) => `[Fri Jan 01 10:00:${String(sec).padStart(2, "0")} 2027] ${body}`
const atMin = (min: number, sec: number, body: string) => `[Fri Jan 01 10:${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")} 2027] ${body}`

function play(lines: string[]): Session {
  const session = linkedSession()
  session.ingest(parseLog(lines.join("\n") + "\n"))
  return session
}

async function withHost(text: string, use: (host: Host, log: string) => Promise<void>) {
  const dir = mkdtempSync(path.join(tmpdir(), "lk-proc-win-"))
  const log = path.join(dir, "eqlog_Tamsin_preview.txt")
  writeFileSync(log, text)
  const host = new Host({ userData: path.join(dir, "user"), dataDir: DATA, logPath: log, network: false })
  try {
    await host.start()
    await host.whenIdle()
    await host.whenHistoryIdle()
    await use(host, log)
  } finally {
    host.close()
    rmSync(dir, { recursive: true, force: true })
  }
}

describe("proc window accumulation", () => {
  it("adds session totals across fights and rates them over in-combat time", () => {
    const session = play([
      at(0, "You have entered East Commonlands."),
      at(1, "You slash a clay guardian for 20 points of damage."),
      at(2, "You hit a clay guardian for 40 points of magic damage by Ember Lash."),
      at(11, "You have slain a clay guardian!"),
      at(40, "You slash a dune stalker for 20 points of damage."),
      at(41, "You hit a dune stalker for 50 points of magic damage by Ember Lash."),
      at(50, "You have slain a dune stalker!")
    ])
    const window = session.procWindow(null)
    const row = window.session.find((proc) => proc.name === "Ember Lash")
    expect(row?.fires).toBe(2)
    expect(window.sessionCombatMs).toBeGreaterThan(0)
    expect(window.sessionCombatMs).toBeLessThan(20000)
    expect(row?.ppm).toBeCloseTo(2 / (window.sessionCombatMs / 60000), 5)
    expect(window.sessionAffinity.with + window.sessionAffinity.without).toBe(window.sessionCombatMs)
    expect(window.zoneAffinity.with + window.zoneAffinity.without).toBe(window.zoneCombatMs)
  })

  it("resets zone totals on a normal zone-in and on an instance zone-in", () => {
    const session = play([
      at(0, "You have entered East Commonlands."),
      at(1, "You slash a clay guardian for 20 points of damage."),
      at(2, "You hit a clay guardian for 40 points of magic damage by Ember Lash."),
      at(8, "You have slain a clay guardian!"),
      at(10, "You have entered West Freeport."),
      at(11, "You slash a rat for 10 points of damage."),
      at(12, "You hit a rat for 15 points of magic damage by Glass Needle."),
      at(16, "You have slain a rat!"),
      at(18, "You have entered Karnor's Castle - Solo 4 (Refined)."),
      at(19, "You slash a sentry for 10 points of damage."),
      at(20, "You hit a sentry for 22 points of magic damage by Cinder Kiss.")
    ])
    const zone = session.procWindow(null).zone
    expect(zone.map((row) => row.name)).toEqual(["Cinder Kiss"])
    expect(session.procWindow(null).session.map((row) => row.name).sort()).toEqual(["Cinder Kiss", "Ember Lash", "Glass Needle"])
  })

  it("starts zone totals fresh when a zone-in arrives mid-fight", () => {
    const session = play([
      at(0, "You have entered East Commonlands."),
      at(1, "You slash a clay guardian for 20 points of damage."),
      at(2, "You hit a clay guardian for 40 points of magic damage by Ember Lash."),
      at(3, "You have entered West Freeport."),
      at(4, "You slash a rat for 10 points of damage."),
      at(5, "You hit a rat for 15 points of magic damage by Glass Needle.")
    ])
    expect(session.procWindow(null).zone.map((row) => row.name)).toEqual(["Glass Needle"])
    expect(session.procWindow(null).session.map((row) => row.name).sort()).toEqual(["Ember Lash", "Glass Needle"])
  })

  it("does not double count when a fight ends and the same proc fires next", () => {
    const session = play([
      at(0, "You have entered East Commonlands."),
      at(1, "You slash a clay guardian for 20 points of damage."),
      at(2, "You hit a clay guardian for 40 points of magic damage by Ember Lash."),
      at(3, "You have slain a clay guardian!"),
      at(20, "You slash a dune stalker for 20 points of damage."),
      at(21, "You hit a dune stalker for 40 points of magic damage by Ember Lash.")
    ])
    expect(session.procWindow(null).session.find((row) => row.name === "Ember Lash")?.fires).toBe(2)
  })
})

describe("proc window reset isolation", () => {
  it("clears only the selected view, including a mid-fight session reset", async () => {
    const text = [
      at(0, "You have entered East Commonlands."),
      at(1, "You slash a clay guardian for 20 points of damage."),
      at(2, "You hit a clay guardian for 40 points of magic damage by Ember Lash."),
      at(8, "You have slain a clay guardian!"),
      at(20, "You slash a dune stalker for 20 points of damage."),
      at(21, "You hit a dune stalker for 30 points of magic damage by Ember Lash.")
    ].join("\n") + "\n"
    await withHost(text, async (host) => {
      expect(host.snapshot().procWindow.session).toEqual([])
      expect(host.snapshot().procWindow.zone.find((row) => row.name === "Ember Lash")?.fires).toBe(2)
      const ingest = host as unknown as { ingestLine: (line: string, alert: boolean) => void }
      ingest.ingestLine(at(22, "You slash a dune stalker for 20 points of damage."), true)
      ingest.ingestLine(at(23, "You hit a dune stalker for 30 points of magic damage by Ember Lash."), true)
      const before = host.snapshot()
      const fightDamage = before.meter.damage
      expect(before.procWindow.session.find((row) => row.name === "Ember Lash")?.fires).toBe(1)
      await host.command({ type: "reset-proc-window", view: "session" })
      const afterSession = host.snapshot()
      expect(afterSession.procWindow.session).toEqual([])
      expect(afterSession.procWindow.zone.find((row) => row.name === "Ember Lash")?.fires).toBe(3)
      expect(afterSession.meter.damage).toBe(fightDamage)
      expect(afterSession.procWindow.zoneAffinity.with + afterSession.procWindow.zoneAffinity.without).toBe(afterSession.procWindow.zoneCombatMs)
      await host.command({ type: "reset-proc-window", view: "zone" })
      const afterZone = host.snapshot()
      expect(afterZone.procWindow.zone).toEqual([])
      expect(afterZone.procWindow.session).toEqual([])
      expect(afterZone.procWindow.sessionAffinity).toEqual({ with: 0, without: 0 })
      await host.command({ type: "reset-proc-window", view: "fight" })
      const afterFight = host.snapshot()
      expect(afterFight.procWindow.fight ?? []).toEqual([])
      expect(afterFight.meter.procs.find((row) => row.name === "Ember Lash")?.fires).toBeGreaterThan(0)
      expect(afterFight.meter.damage).toBe(fightDamage)
    })
  })

  it("counts only procs after a mid-fight reset", () => {
    const session = play([
      at(0, "You have entered East Commonlands."),
      at(1, "You slash a clay guardian for 20 points of damage."),
      at(2, "You hit a clay guardian for 40 points of magic damage by Ember Lash.")
    ])
    session.resetProcWindow("session", 1)
    session.ingest(parseLog(at(3, "You hit a clay guardian for 25 points of magic damage by Ember Lash.") + "\n"))
    const row = session.procWindow(1).session.find((proc) => proc.name === "Ember Lash")
    expect(row?.fires).toBe(1)
    expect(row?.damage).toBe(25)
    expect(session.detail(1).procs.find((proc) => proc.name === "Ember Lash")?.fires).toBe(2)
  })
})

describe("proc classification and Weapon Affinity", () => {
  it("classifies weapon, buff, item, and leaves unknown names unclassified", () => {
    const session = play([
      at(0, "You have entered East Commonlands."),
      at(1, "You slash a clay guardian for 20 points of damage."),
      at(2, "You hit a clay guardian for 40 points of magic damage by Earthquake."),
      at(3, "You begin casting Vampiric Embrace VIII."),
      at(4, "You hit a clay guardian for 18 points of magic damage by Vampiric Embrace IV."),
      at(5, "Your Bone Wand (Exaltation) feels alive with power."),
      at(6, "You hit a clay guardian for 12 points of magic damage by Made Up Spark.")
    ])
    const rows = session.detail("session").procs
    expect(rows.find((row) => row.name === "Earthquake")?.sourceType).toBe("weapon")
    expect(rows.find((row) => row.name === "Vampiric Embrace")).toMatchObject({ sourceType: "buff", inferred: true, damage: 18 })
    expect(rows.find((row) => row.name === "Bone Wand")?.sourceType).toBe("item")
    expect(rows.find((row) => row.name === "Made Up Spark")?.sourceType).toBe("unclassified")
  })

  it("counts Vampiric Embrace melee, ranged, critical, and unknown triggers", () => {
    const session = play([
      at(0, "You have entered East Commonlands."),
      at(1, "You begin casting Vampiric Embrace VIII."),
      at(2, "You slash a clay guardian for 20 points of damage."),
      at(2, "You hit a clay guardian for 18 points of magic damage by Vampiric Embrace IV."),
      at(4, "You shoot a clay guardian for 30 points of damage."),
      at(4, "You hit a clay guardian for 22 points of magic damage by Vampiric Embrace V. (Critical)"),
      at(6, "You slash a clay guardian for 20 points of damage."),
      at(6, "You shoot a clay guardian for 30 points of damage."),
      at(6, "You hit a clay guardian for 16 points of magic damage by Vampiric Embrace IV."),
      at(8, "You healed Tamsin for 9 hit points by Vampiric Embrace IV.")
    ])
    const row = session.detail("session").procs.find((proc) => proc.name === "Vampiric Embrace")
    expect(row?.crits).toBe(1)
    expect(row?.healing).toBe(9)
    expect(row?.meleeFires).toBe(1)
    expect(row?.rangedFires).toBe(1)
    expect(row?.unknownSwingFires).toBe(2)
    expect((row?.meleeFires || 0) + (row?.rangedFires || 0) + (row?.unknownSwingFires || 0)).toBe(row?.fires)
  })

  it("splits Weapon Affinity time and counts a proc on the activate and fade boundary", () => {
    const session = play([
      at(0, "You have entered East Commonlands."),
      at(1, "You slash a clay guardian for 20 points of damage."),
      at(2, "You hit a clay guardian for 10 points of magic damage by Ember Lash."),
      at(3, "You assume a Weapon Affinity stance."),
      at(3, "You hit a clay guardian for 11 points of magic damage by Ember Lash."),
      at(6, "You assume a Balanced stance."),
      at(6, "You hit a clay guardian for 12 points of magic damage by Ember Lash."),
      at(10, "You have slain a clay guardian!")
    ])
    const row = session.procWindow(null).session.find((proc) => proc.name === "Ember Lash")
    expect(row?.affinityWithoutFires).toBe(2)
    expect(row?.affinityWithFires).toBe(1)
    const window = session.procWindow(null)
    expect(window.sessionCombatMs).toBe(5000)
    expect(window.sessionAffinity).toEqual({ with: 1000, without: 4000 })
    expect(window.sessionAffinity.with + window.sessionAffinity.without).toBe(window.sessionCombatMs)
    expect(window.fightAffinity.with + window.fightAffinity.without).toBe(window.fightCombatMs)
  })

  it("tracks Call of Sky Strike and stays quiet when those lines are absent", () => {
    const quiet = play([
      at(0, "You have entered East Commonlands."),
      at(1, "You slash a clay guardian for 20 points of damage.")
    ])
    expect(quiet.detail("session").procs.some((row) => /call of sky/i.test(row.name))).toBe(false)

    const session = play([
      at(0, "You have entered East Commonlands."),
      at(1, "You begin casting Call of Sky."),
      at(2, "You assume a Weapon Affinity stance."),
      at(3, "You shoot a clay guardian for 30 points of damage."),
      at(3, "You hit a clay guardian for 35 points of magic damage by Call of Sky Strike. (Critical)"),
      at(5, "You assume a Balanced stance."),
      at(6, "You slash a clay guardian for 20 points of damage."),
      at(6, "You hit a clay guardian for 35 points of magic damage by Call of Sky Strike."),
      at(8, "The Call of Sky leaves.")
    ])
    const row = session.procWindow(null).session.find((proc) => proc.name === "Call of Sky Strike")
    expect(row).toMatchObject({ sourceType: "buff", fires: 2, crits: 1 })
    expect(row?.rangedFires).toBe(1)
    expect(row?.meleeFires).toBe(1)
    expect(row?.affinityWithFires).toBe(1)
    expect(row?.affinityWithoutFires).toBe(1)
  })

  it("keeps the fight view on the selected fight", () => {
    const session = play([
      at(0, "You have entered East Commonlands."),
      at(1, "You slash a clay guardian for 20 points of damage."),
      at(2, "You hit a clay guardian for 40 points of magic damage by Ember Lash."),
      at(8, "You have slain a clay guardian!"),
      atMin(1, 0, "You slash a dune stalker for 20 points of damage."),
      atMin(1, 1, "You hit a dune stalker for 15 points of magic damage by Glass Needle.")
    ])
    expect(session.detail(1).procs.map((row) => row.name)).toEqual(["Ember Lash"])
    expect(session.detail(2).procs.map((row) => row.name)).toEqual(["Glass Needle"])
  })
})

describe("proc window live wire", () => {
  it("sends only changed live sections on a later tick", async () => {
    const text = [
      at(0, "You have entered East Commonlands."),
      at(1, "You slash a clay guardian for 20 points of damage."),
      at(2, "You hit a clay guardian for 40 points of magic damage by Ember Lash.")
    ].join("\n") + "\n"
    await withHost(text, async (host, log) => {
      const feed = new SnapshotFeed()
      const first = feed.next(host.snapshot(), host, null, true)
      const held = decodeSnapshotWire(first, {})
      appendFileSync(log, at(3, "You say, 'still here'") + "\n")
      await new Promise((resolve) => setTimeout(resolve, 50))
      const secondSnap = host.snapshot()
      const second = feed.next(secondSnap, host, null, false)
      expect(isSnapshotWire(second)).toBe(true)
      if (isSnapshotWire(second)) {
        expect(second.live.procWindow).toBeUndefined()
        expect(second.live.meter).toBeUndefined()
        const decoded = decodeSnapshotWire(second, held.hold)
        expect(decoded.snap?.character).toBe("Tamsin")
      }
    })
  })

  it("opens Breakdown with fight lines after a lean first snapshot and no new log line", async () => {
    const text = [
      at(0, "You have entered East Commonlands."),
      at(1, "You slash a clay guardian for 20 points of damage."),
      at(2, "You slash a clay guardian for 21 points of damage.")
    ].join("\n") + "\n"
    await withHost(text, async (host) => {
      const feed = new SnapshotFeed()
      const first = feed.next(host.snapshot(), host, null, true, null)
      const held = decodeSnapshotWire(first, {})
      expect(held.snap?.meter.lines.length).toBe(0)
      const opened = feed.next(host.snapshot(), host, "fight", false, null)
      const decoded = decodeSnapshotWire(opened, held.hold)
      expect(decoded.lost).toBeUndefined()
      expect(decoded.snap?.meter.lines.length).toBeGreaterThan(0)
    })
  })

  it("sends only the open proc scope", async () => {
    const text = [
      at(0, "You have entered East Commonlands."),
      at(1, "You slash a clay guardian for 20 points of damage."),
      at(2, "You hit a clay guardian for 40 points of magic damage by Ember Lash.")
    ].join("\n") + "\n"
    await withHost(text, async (host) => {
      const feed = new SnapshotFeed()
      const first = feed.next(host.snapshot(), host, null, true, "zone")
      const held = decodeSnapshotWire(first, {})
      expect(held.snap?.procWindow.zone.length).toBeGreaterThan(0)
      expect(held.snap?.procWindow.session).toEqual([])
      const tick = feed.next(host.snapshot(), host, null, false, "zone")
      const decoded = decodeSnapshotWire(tick, held.hold)
      expect(decoded.snap?.procWindow.session).toEqual([])
    })
  })
})

describe("proc window review fixes", () => {
  it("keeps pending swing entries to the current second", () => {
    const lines = [at(0, "You have entered East Commonlands.")]
    for (let i = 1; i <= 40; i++) {
      lines.push(at(i, "You slash a clay guardian for 20 points of damage."))
      lines.push(at(i, "You healed Tamsin for 9 hit points by Vampiric Embrace IV."))
    }
    const session = play(lines)
    expect(session.pendingSwingCount()).toBeLessThanOrEqual(8)
    const row = session.procWindow(null).session.find((proc) => proc.name === "Vampiric Embrace")
    expect((row?.meleeFires || 0) + (row?.rangedFires || 0) + (row?.unknownSwingFires || 0)).toBe(row?.fires)
  })

  it("does not count idle stance time as Weapon Affinity combat time", () => {
    const session = play([
      at(0, "You have entered East Commonlands."),
      at(1, "You slash a clay guardian for 20 points of damage."),
      at(6, "You slash a clay guardian for 20 points of damage."),
      atMin(5, 6, "You assume a Weapon Affinity stance."),
      atMin(5, 7, "You slash a dune stalker for 20 points of damage."),
      atMin(5, 12, "You slash a dune stalker for 20 points of damage.")
    ])
    const window = session.procWindow(null)
    expect(window.sessionAffinity.with + window.sessionAffinity.without).toBe(window.sessionCombatMs)
    expect(window.sessionAffinity.with).toBe(5000)
    expect(window.sessionCombatMs).toBeLessThan(20000)
  })

  it("keeps the other view's Weapon Affinity time after a reset", () => {
    const session = play([
      at(0, "You have entered East Commonlands."),
      at(1, "You assume a Weapon Affinity stance."),
      at(2, "You slash a clay guardian for 20 points of damage."),
      at(12, "You slash a clay guardian for 20 points of damage.")
    ])
    const before = session.procWindow(1)
    session.resetProcWindow("zone", 1)
    const after = session.procWindow(1)
    expect(after.sessionCombatMs).toBe(before.sessionCombatMs)
    expect(after.sessionAffinity).toEqual(before.sessionAffinity)
    expect(after.fightAffinity).toEqual(before.fightAffinity)
    expect(after.zoneAffinity).toEqual({ with: 0, without: 0 })
  })

  it("tags melee and ranged from the whole second, whatever the line order", () => {
    const orders = [
      ["You hit a clay guardian for 18 points of magic damage by Vampiric Embrace IV.", "You slash a clay guardian for 20 points of damage."],
      ["You slash a clay guardian for 20 points of damage.", "You hit a clay guardian for 18 points of magic damage by Vampiric Embrace IV.", "You shoot a clay guardian for 30 points of damage."],
      ["You shoot a clay guardian for 30 points of damage.", "You hit a clay guardian for 18 points of magic damage by Vampiric Embrace IV.", "You slash a clay guardian for 20 points of damage."]
    ]
    const expectSwing = [
      { melee: 1, ranged: 0, unknown: 0 },
      { melee: 0, ranged: 0, unknown: 1 },
      { melee: 0, ranged: 0, unknown: 1 }
    ]
    orders.forEach((bodies, index) => {
      const session = play([
        at(0, "You have entered East Commonlands."),
        at(1, "You begin casting Vampiric Embrace VIII."),
        ...bodies.map((body) => at(2, body)),
        at(3, "You say, 'done'")
      ])
      const row = session.detail("session").procs.find((proc) => proc.name === "Vampiric Embrace")
      expect(row?.meleeFires).toBe(expectSwing[index].melee)
      expect(row?.rangedFires).toBe(expectSwing[index].ranged)
      expect(row?.unknownSwingFires).toBe(expectSwing[index].unknown)
    })
  })

  it("keeps Reset fight after the fight closes", () => {
    const session = play([
      at(0, "You have entered East Commonlands."),
      at(1, "You slash a clay guardian for 20 points of damage."),
      at(2, "You hit a clay guardian for 40 points of magic damage by Ember Lash."),
      at(3, "You hit a clay guardian for 10 points of magic damage by Ember Lash.")
    ])
    session.resetProcWindow("fight", 1)
    session.ingest(parseLog(at(4, "You hit a clay guardian for 11 points of magic damage by Ember Lash.") + "\n"))
    expect(session.procWindow(1).fight?.find((row) => row.name === "Ember Lash")?.fires).toBe(1)
    session.ingest(parseLog(atMin(1, 0, "You slash a dune stalker for 20 points of damage.") + "\n"))
    expect(session.procWindow(1).fight?.find((row) => row.name === "Ember Lash")?.fires).toBe(1)
  })

  it("reads Weapon Affinity time from a closed fight", () => {
    const session = play([
      at(0, "You have entered East Commonlands."),
      at(1, "You assume a Weapon Affinity stance."),
      at(2, "You slash a clay guardian for 20 points of damage."),
      at(6, "You slash a clay guardian for 20 points of damage."),
      atMin(1, 0, "You slash a dune stalker for 20 points of damage."),
      atMin(1, 4, "You slash a dune stalker for 20 points of damage.")
    ])
    const closed = session.procWindow(1)
    expect(closed.fightAffinity.with).toBe(4000)
    expect(closed.fightAffinity.without).toBe(0)
    const live = session.procWindow(2)
    expect(live.fightAffinity.with).toBe(4000)
  })

  it("does not reset a fight when the whole log is selected", () => {
    const session = play([
      at(0, "You have entered East Commonlands."),
      at(1, "You slash a clay guardian for 20 points of damage."),
      at(2, "You hit a clay guardian for 40 points of magic damage by Ember Lash.")
    ])
    session.resetProcWindow("fight", null)
    expect(session.procWindow(1).fight).toBeNull()
    expect(session.detail(1).procs.find((row) => row.name === "Ember Lash")?.fires).toBe(1)
  })

  it("classifies a Spellblade spell from the stored trigger, not the current invocation", () => {
    const session = play([
      at(0, "You have entered East Commonlands."),
      at(1, "You begin reciting the spellblade invocation."),
      at(2, "You slash a clay guardian for 20 points of damage."),
      at(3, "You hit a clay guardian for 40 points of magic damage by Drifting Death."),
      at(4, "You begin reciting the divine invocation.")
    ])
    const row = session.detail("session").procs.find((proc) => proc.name === "Drifting Death")
    expect(row?.trigger).toBe("Spellblade")
    expect(row?.sourceType).toBe("invocation")
    expect(procClassLabel(row!.sourceType, row!.name, row!.trigger)).toBe("Spellblade proc")
  })

  it("names both candidates when a weapon proc is also Spellblade-compatible", () => {
    const session = play([
      at(0, "You have entered East Commonlands."),
      at(1, "You begin reciting the spellblade invocation."),
      at(2, "You slash a clay guardian for 20 points of damage."),
      at(3, "You hit a clay guardian for 40 points of magic damage by Firestrike.")
    ])
    const row = session.detail("session").procs.find((proc) => proc.name === "Firestrike")
    expect(row?.sourceType).toBe("weapon")
    expect(row?.note).toMatch(/Spellblade/)
    expect(row?.note).toMatch(/weapon proc/)
    expect(row?.inferred).toBe(true)
  })

  it("updates zone and session rows when a proc rule is mapped", () => {
    const session = play([
      at(0, "You have entered East Commonlands."),
      at(1, "You slash a clay guardian for 20 points of damage."),
      at(2, "You hit a clay guardian for 40 points of magic damage by Made Up Spark.")
    ])
    session.setProcRule({ name: "Made Up Spark", sourceType: "weapon", trigger: "Test blade", note: "Mapped for the test." })
    expect(session.procWindow(null).zone.find((row) => row.name === "Made Up Spark")?.sourceType).toBe("weapon")
    expect(session.procWindow(null).session.find((row) => row.name === "Made Up Spark")?.sourceType).toBe("weapon")
  })

  it("splits exaltation counts across Weapon Affinity", () => {
    const session = play([
      at(0, "You have entered East Commonlands."),
      at(1, "You slash a clay guardian for 20 points of damage."),
      at(2, "Your Bone Wand (Exaltation) feels alive with power."),
      at(3, "You assume a Weapon Affinity stance."),
      at(4, "Your Bone Wand (Exaltation) feels alive with power.")
    ])
    const row = session.procWindow(null).session.find((proc) => proc.name === "Bone Wand")
    expect(row?.affinityWithoutFires).toBe(1)
    expect(row?.affinityWithFires).toBe(1)
  })

  it("does not treat an area message as a zone-in", () => {
    const session = play([
      at(0, "You have entered East Commonlands."),
      at(1, "You slash a clay guardian for 20 points of damage."),
      at(2, "You hit a clay guardian for 40 points of magic damage by Ember Lash."),
      at(3, "You have entered an Arena (PvP) area."),
      at(4, "You slash a clay guardian for 20 points of damage."),
      at(5, "You hit a clay guardian for 10 points of magic damage by Ember Lash.")
    ])
    expect(session.procWindow(null).zone.find((row) => row.name === "Ember Lash")?.fires).toBe(2)
  })

  it("keeps Weapon Affinity across a zone-in and a death", () => {
    const session = play([
      at(0, "You have entered East Commonlands."),
      at(1, "You assume a Weapon Affinity stance."),
      at(2, "You slash a clay guardian for 20 points of damage."),
      at(4, "You have entered West Freeport."),
      at(5, "You slash a rat for 10 points of damage."),
      at(6, "You hit a rat for 12 points of magic damage by Ember Lash."),
      at(7, "You have been slain by a rat!"),
      at(8, "You slash a rat for 10 points of damage."),
      at(9, "You hit a rat for 12 points of magic damage by Ember Lash.")
    ])
    const row = session.procWindow(null).session.find((proc) => proc.name === "Ember Lash")
    expect(row?.affinityWithFires).toBe(2)
    expect(row?.affinityWithoutFires).toBe(0)
  })

  it("adds Session procs from real log appends after launch", async () => {
    const text = [
      at(0, "You have entered East Commonlands."),
      at(1, "You slash a clay guardian for 20 points of damage.")
    ].join("\n") + "\n"
    await withHost(text, async (host, log) => {
      expect(host.snapshot().procWindow.session).toEqual([])
      appendFileSync(log, at(2, "You hit a clay guardian for 40 points of magic damage by Ember Lash.") + "\n")
      await new Promise((resolve) => setTimeout(resolve, 250))
      await host.whenIdle()
      expect(host.snapshot().procWindow.session.find((row) => row.name === "Ember Lash")?.fires).toBe(1)
      appendFileSync(log, at(3, "You hit a clay guardian for 15 points of magic damage by Ember Lash.") + "\n")
      await new Promise((resolve) => setTimeout(resolve, 250))
      await host.whenIdle()
      const session = host.snapshot().procWindow
      expect(session.session.find((row) => row.name === "Ember Lash")?.fires).toBe(2)
      expect(session.sessionAffinity.with + session.sessionAffinity.without).toBe(session.sessionCombatMs)
    })
  })

  it("keeps Weapon Affinity timing after each reset and more combat", () => {
    const session = play([
      at(0, "You have entered East Commonlands."),
      at(1, "You slash a clay guardian for 20 points of damage."),
      at(10, "You slash a clay guardian for 20 points of damage.")
    ])
    for (const view of ["fight", "zone", "session"] as const) {
      session.resetProcWindow(view, 1)
      session.ingest(parseLog([
        at(11, "You slash a clay guardian for 20 points of damage."),
        at(20, "You slash a clay guardian for 20 points of damage.")
      ].join("\n") + "\n"))
      const window = session.procWindow(1)
      expect(window.zoneAffinity.with + window.zoneAffinity.without).toBe(window.zoneCombatMs)
      expect(window.sessionAffinity.with + window.sessionAffinity.without).toBe(window.sessionCombatMs)
      expect(window.fightAffinity.with + window.fightAffinity.without).toBe(window.fightCombatMs)
    }
  })

  it("keeps whole-log Weapon Affinity time after older fights are pruned", () => {
    const lines = [at(0, "You have entered East Commonlands.")]
    for (let fight = 0; fight < 60; fight++) {
      const min = fight
      lines.push(atMin(min, 1, "You slash a clay guardian for 20 points of damage."))
      lines.push(atMin(min, 2, "You hit a clay guardian for 10 points of magic damage by Ember Lash."))
      lines.push(atMin(min, 11, "You slash a clay guardian for 20 points of damage."))
    }
    const session = play(lines)
    const window = session.procWindow("session")
    expect(window.fightAffinity.with + window.fightAffinity.without).toBe(window.fightCombatMs)
    expect(window.fightCombatMs).toBeGreaterThan(500000)
    const summaries = session.fightSummaries()
    const kept = summaries.reduce((sum, fight) => sum + (fight.affinityWithMs || 0) + (fight.affinityWithoutMs || 0), 0)
    expect(kept).toBeGreaterThan(500000)
    expect(kept).toBeLessThanOrEqual(window.fightAffinity.with + window.fightAffinity.without)
    const compact = linkedSession()
    compact.useCompact()
    compact.ingest(parseLog(lines.join("\n") + "\n"))
    const exported = compact.exportHistory()
    expect(exported.fights.length).toBeGreaterThan(0)
    expect(exported.fights.reduce((sum, fight) => sum + (fight.affinityWithMs || 0) + (fight.affinityWithoutMs || 0), 0)).toBeGreaterThan(0)
  })

  it("sums Weapon Affinity time across joined fight parts", () => {
    const session = play([
      at(0, "You have entered East Commonlands."),
      at(1, "You assume a Weapon Affinity stance."),
      at(2, "You slash a clay guardian for 20 points of damage."),
      at(6, "You slash a clay guardian for 20 points of damage."),
      atMin(1, 0, "You slash a dune stalker for 20 points of damage."),
      atMin(1, 4, "You slash a dune stalker for 20 points of damage.")
    ])
    const joined = session.procWindow(2, [1, 2])
    const first = session.procWindow(1)
    const second = session.procWindow(2)
    expect(joined.fightAffinity.with).toBe(first.fightAffinity.with + second.fightAffinity.with)
    expect(joined.fightAffinity.without).toBe(first.fightAffinity.without + second.fightAffinity.without)
    expect(joined.fightCombatMs).toBe(first.fightCombatMs + second.fightCombatMs)
  })
})

describe("proc window combat time and joined fights", () => {
  const swing = (sec: number, mob = "a clay guardian") => at(sec, `You slash ${mob} for 20 points of damage.`)
  const lash = (sec: number, damage = 40, mob = "a clay guardian") => at(sec, `You hit ${mob} for ${damage} points of magic damage by Ember Lash.`)
  const more = (session: Session, lines: string[]) => session.ingest(parseLog(lines.join("\n") + "\n"))

  for (const view of ["fight", "zone", "session"] as const) {
    it(`times both stances after Reset ${view} when a line landed after the last swing`, () => {
      const session = play([at(0, "You have entered East Commonlands."), swing(1), swing(11), at(14, "You assume a Balanced stance.")])
      session.resetProcWindow(view, 1)
      more(session, [swing(16), at(18, "You assume a Weapon Affinity stance."), swing(20), swing(25)])
      const window = session.procWindow(1)
      expect(window.zoneAffinity.with + window.zoneAffinity.without).toBe(window.zoneCombatMs)
      expect(window.sessionAffinity.with + window.sessionAffinity.without).toBe(window.sessionCombatMs)
      expect(window.fightAffinity.with + window.fightAffinity.without).toBe(window.fightCombatMs)
      // The quiet gap before the swing at :20 belongs to the stance it began under or changed to, never to nobody.
      expect(window.zoneCombatMs).toBe(view === "zone" ? 11000 : 24000)
      expect(window.sessionCombatMs).toBe(view === "session" ? 11000 : 24000)
    })
  }

  it("resets every part of a joined fight", () => {
    const session = play([
      at(0, "You have entered East Commonlands."),
      swing(1), lash(2, 90), swing(6), at(7, "You have slain a clay guardian!"),
      swing(20, "a dune stalker"), lash(21, 30, "a dune stalker"), swing(25, "a dune stalker")
    ])
    for (const id of [1, 2]) {
      session.resetProcWindow("fight", id, [1, 2])
      const empty = session.procWindow(id, [1, 2])
      expect(empty.fight).toEqual([])
      expect([empty.fightCombatMs, empty.fightAffinity]).toEqual([0, { with: 0, without: 0 }])
    }
    more(session, [lash(27, 10, "a dune stalker"), swing(30, "a dune stalker")])
    const window = session.procWindow(2, [1, 2])
    expect(window.fight?.map((row) => [row.name, row.fires, row.damage, row.max])).toEqual([["Ember Lash", 1, 10, 10]])
    expect(window.fightCombatMs).toBe(5000)
    expect(window.fightAffinity).toEqual({ with: 0, without: 5000 })
  })

  it("leaves deleted fights out of whole-log Weapon Affinity time and counts", () => {
    const session = play([
      at(0, "You have entered East Commonlands."),
      swing(1), lash(2), swing(6), at(7, "You have slain a clay guardian!"),
      swing(20, "a dune stalker"), lash(21, 30, "a dune stalker"), swing(23, "a dune stalker")
    ])
    expect(session.procWindow("session", [], [1]).fightAffinity).toEqual({ with: 0, without: 3000 })
    const row = session.sessionWithout([1]).procs.find((proc) => proc.name === "Ember Lash")
    expect([row?.fires, row?.affinityWithoutFires, row?.meleeFires, row?.unknownSwingFires]).toEqual([1, 1, 0, 1])
  })

  it("does not clear Session when the launch read was followed by a live read", async () => {
    await withHost([at(0, "You have entered East Commonlands."), swing(1)].join("\n") + "\n", async (host) => {
      const inner = host as unknown as { ingestLine: (line: string, alert: boolean) => void; readFile: (reset: boolean) => Promise<void> }
      inner.ingestLine(lash(2), true)
      await inner.readFile(false)
      expect(host.snapshot().procWindow.session.find((row) => row.name === "Ember Lash")?.fires).toBe(1)
    })
  })

  it("rates a joined fight from the parts still in memory", async () => {
    const lines = [
      at(0, "You have entered East Commonlands."),
      swing(1), lash(2, 40), swing(11), at(12, "You have slain a clay guardian!"),
      atMin(1, 0, "You slash a dune stalker for 20 points of damage."),
      atMin(1, 1, "You hit a dune stalker for 30 points of magic damage by Ember Lash."),
      atMin(1, 10, "You slash a dune stalker for 20 points of damage."),
      atMin(1, 11, "You have slain a dune stalker!")
    ]
    await withHost(lines.join("\n") + "\n", async (host) => {
      await host.command({ type: "merge-fights", ids: [1, 2] })
      const joined = host.snapshot().fights.find((fight) => fight.parts.includes(1) && fight.parts.includes(2))
      expect(joined?.id).toBeTruthy()
      const inner = host as unknown as { ingestLine: (line: string, alert: boolean) => void }
      // The open fight can sit past the 48 kept in memory, so one more close is what drops fight 1.
      for (let fight = 2; fight <= 49; fight++) {
        inner.ingestLine(atMin(fight, 0, "You slash a clay guardian for 20 points of damage."), true)
        inner.ingestLine(atMin(fight, 5, "You slash a clay guardian for 20 points of damage."), true)
        inner.ingestLine(atMin(fight, 6, "You have slain a clay guardian!"), true)
      }
      await host.command({ type: "select-fight", id: joined!.id })
      const snap = host.snapshot()
      const session = (host as unknown as { session: Session }).session
      expect(session.fightSummaries()[0]?.id).toBeLessThan(0)
      const row = snap.meter.procs.find((proc) => proc.name === "Ember Lash")
      // Fight 1 is gone from memory. Only fight 2's 10 s and its one fire remain.
      expect(snap.procWindow.fightCombatMs).toBe(10000)
      expect(row?.fires).toBe(1)
      expect(row?.ppm).toBe(6)
    })
  })

  it("does not apply a joined fight reset to a later group that reused the id", async () => {
    const lines = [
      at(0, "You have entered East Commonlands."),
      swing(1), lash(2, 40), swing(6), at(7, "You have slain a clay guardian!"),
      at(20, "You slash a dune stalker for 20 points of damage."),
      at(21, "You hit a dune stalker for 30 points of magic damage by Ember Lash."),
      at(25, "You slash a dune stalker for 20 points of damage."),
      at(26, "You have slain a dune stalker!"),
      at(40, "You slash a fire beetle for 20 points of damage."),
      at(41, "You hit a fire beetle for 15 points of magic damage by Ember Lash."),
      at(45, "You slash a fire beetle for 20 points of damage."),
      at(46, "You have slain a fire beetle!")
    ]
    await withHost(lines.join("\n") + "\n", async (host) => {
      await host.command({ type: "merge-fights", ids: [1, 2] })
      const first = host.snapshot().fights.find((fight) => fight.parts.includes(1) && fight.parts.includes(2))
      expect(first?.id).toBeTruthy()
      await host.command({ type: "select-fight", id: first!.id })
      await host.command({ type: "reset-proc-window", view: "fight" })
      const inner = host as unknown as { ingestLine: (line: string, alert: boolean) => void }
      inner.ingestLine(atMin(1, 0, "You slash a sand giant for 20 points of damage."), true)
      inner.ingestLine(atMin(1, 1, "You hit a sand giant for 25 points of magic damage by Ember Lash."), true)
      inner.ingestLine(atMin(1, 5, "You slash a sand giant for 20 points of damage."), true)
      inner.ingestLine(atMin(1, 6, "You have slain a sand giant!"), true)
      await host.command({ type: "split-fight", id: first!.id })
      await host.command({ type: "merge-fights", ids: [3, 4] })
      const second = host.snapshot().fights.find((fight) => fight.parts.includes(3) && fight.parts.includes(4))
      expect(second?.id).toBe(first!.id)
      await host.command({ type: "select-fight", id: second!.id })
      const snap = host.snapshot()
      const row = snap.meter.procs.find((proc) => proc.name === "Ember Lash")
      expect(snap.procWindow.fight).toBeNull()
      expect(row?.fires).toBe(2)
      expect(snap.procWindow.fightCombatMs).toBe(snap.meter.duration)
    })
  })

  it("keeps a joined biggest hit unknown when one part cannot tell", () => {
    const session = play([
      at(0, "You have entered East Commonlands."),
      swing(1), lash(2, 90), swing(6)
    ])
    session.resetProcWindow("fight", 1, [1])
    const more = [at(7, "You slash a clay guardian for 20 points of damage.")]
    for (let sec = 8; sec <= 28; sec++) more.push(lash(sec, 10))
    more.push(
      at(41, "You slash a dune stalker for 20 points of damage."),
      at(42, "You hit a dune stalker for 10 points of magic damage by Ember Lash."),
      at(46, "You slash a dune stalker for 20 points of damage.")
    )
    session.ingest(parseLog(more.join("\n") + "\n"))
    const row = session.procWindow(1, [1, 2]).fight?.find((proc) => proc.name === "Ember Lash")
    expect(row?.hits).toBe(22)
    expect(row?.max).toBe(0)
  })

  it("reads CRLF appends into Session", async () => {
    await withHost([at(0, "You have entered East Commonlands."), swing(1)].join("\r\n") + "\r\n", async (host, log) => {
      for (const sec of [2, 3]) {
        appendFileSync(log, [at(sec, "You assume a Weapon Affinity stance."), lash(sec)].join("\r\n") + "\r\n")
        await expect.poll(() => host.snapshot().procWindow.session.find((row) => row.name === "Ember Lash")?.fires, { timeout: 8000 }).toBe(sec - 1)
      }
      expect(host.snapshot().procWindow.session.find((row) => row.name === "Ember Lash")?.affinityWithFires).toBe(2)
    })
  }, 20000)
})
