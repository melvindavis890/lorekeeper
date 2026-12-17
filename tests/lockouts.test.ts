import { describe, expect, it } from "vitest"
import { lastWeeklyReset, nextWeeklyReset, tierStatus, weeklyLockouts, type RaidMark } from "../src/shared/lockouts"
import type { RaidKillHit, RaidTarget } from "../src/shared/raids"

const reset = { day: 2, hour: 7, minute: 0 }

describe("weekly raid reset", () => {
  it("uses the latest Tuesday at 7:00 local time, including the exact minute", () => {
    const early = new Date(2026, 11, 15, 6, 59, 0)
    const onReset = new Date(2026, 11, 15, 7, 0, 0)
    const wednesday = new Date(2026, 11, 16, 15, 0, 0)
    expect(early.getDay()).toBe(2)
    const before = new Date(lastWeeklyReset(early.getTime(), reset))
    expect(before.getDay()).toBe(2)
    expect(before.getDate()).toBe(8)
    expect(before.getHours()).toBe(7)
    const exact = new Date(lastWeeklyReset(onReset.getTime(), reset))
    expect(exact.getDate()).toBe(15)
    expect(exact.getHours()).toBe(7)
    const midweek = new Date(lastWeeklyReset(wednesday.getTime(), reset))
    expect(midweek.getDate()).toBe(15)
    const following = new Date(nextWeeklyReset(wednesday.getTime(), reset))
    expect(following.getDay()).toBe(2)
    expect(following.getDate()).toBe(22)
    const sunday = lastWeeklyReset(new Date(2026, 11, 13, 1, 0, 0).getTime(), { day: 0, hour: 0, minute: 0 })
    expect(new Date(sunday).getDay()).toBe(0)
    expect(new Date(sunday).getHours()).toBe(0)
  })

  it("locks a tier killed since the reset and lets a manual clear or mark win", () => {
    const now = new Date(2026, 11, 16, 12, 0, 0).getTime()
    const resetAt = lastWeeklyReset(now, reset)
    const old = resetAt - 60_000
    const fresh = resetAt + 60_000
    expect(tierStatus([{ t: old }], [], 4, resetAt).status).toBe("open")
    expect(tierStatus([{ t: fresh }], [], 4, resetAt).status).toBe("locked")
    const cleared: RaidMark[] = [{ tier: 4, done: false, at: fresh + 1000 }]
    expect(tierStatus([{ t: fresh }], cleared, 4, resetAt).status).toBe("open")
    expect(tierStatus([{ t: fresh }], cleared, 4, resetAt).source).toBe("manual")
    const marked: RaidMark[] = [{ tier: 2, done: true, at: fresh }]
    expect(tierStatus([], marked, 2, resetAt).status).toBe("locked")
    expect(tierStatus([], [], 1, resetAt).status).toBe("open")
  })

  it("attaches open and locked tiers on the raid targets", () => {
    const targets: RaidTarget[] = [{
      id: "Trakanon",
      name: "Trakanon",
      zone: "Old Sebilis",
      era: "Rulers of Kunark",
      logName: "Trakanon",
      logVerified: true,
      triggered: false,
      wikiUrl: "https://eqlwiki.com/Trakanon",
      level: "55",
      zoneShortName: "sebilis",
      zoneWhoName: null,
      wikiDisplayName: null,
      logEvidence: null,
      role: "boss"
    }]
    const now = new Date(2026, 11, 16, 12, 0, 0).getTime()
    const resetAt = lastWeeklyReset(now, reset)
    const hits: RaidKillHit[] = [{
      victim: "Trakanon",
      zoneBase: "The Ruins of Sebilis",
      tier: 4,
      difficulty: "Refined",
      scope: null,
      count: 1,
      first: resetAt + 5000,
      last: resetAt + 5000
    }]
    const board = weeklyLockouts(targets, hits, {}, now, reset)
    expect(board.byId.Trakanon.tiers.find((tier) => tier.tier === 4)?.status).toBe("locked")
    expect(board.byId.Trakanon.tiers.find((tier) => tier.tier === 1)?.status).toBe("open")
    expect(board.byId.Trakanon.locked).toBe(true)
    const cleared = weeklyLockouts(targets, hits, { Trakanon: [{ tier: 4, done: false, at: resetAt + 9000 }] }, now, reset)
    expect(cleared.byId.Trakanon.tiers.find((tier) => tier.tier === 4)?.status).toBe("open")
    expect(cleared.byId.Trakanon.locked).toBe(false)
  })
})
