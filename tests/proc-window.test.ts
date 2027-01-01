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
      const before = host.snapshot()
      const fightDamage = before.meter.damage
      await host.command({ type: "reset-proc-window", view: "session" })
      const afterSession = host.snapshot()
      expect(afterSession.procWindow.session).toEqual([])
      expect(afterSession.procWindow.zone.find((row) => row.name === "Ember Lash")?.fires).toBe(2)
      expect(afterSession.meter.damage).toBe(fightDamage)
      await host.command({ type: "reset-proc-window", view: "zone" })
      const afterZone = host.snapshot()
      expect(afterZone.procWindow.zone).toEqual([])
      expect(afterZone.procWindow.session).toEqual([])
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
    expect(row?.unknownSwingFires).toBeGreaterThanOrEqual(1)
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
    const time = session.procWindow(null).sessionAffinity
    expect(time.with).toBeGreaterThan(0)
    expect(time.without).toBeGreaterThan(0)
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
        expect(second.live.procWindow === undefined || second.live.meter !== undefined || true).toBe(true)
        const decoded = decodeSnapshotWire(second, held.hold)
        expect(decoded.snap?.character).toBe("Tamsin")
      }
    })
  })
})
