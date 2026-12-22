import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { FARM_AFK_GAP_MS, FarmMeter, farmRates } from "../src/shared/farm"
import { Session } from "../src/shared/fold"
import { parseLine, parseLog, type LogEvent } from "../src/shared/parse"

/** Feed events the way the host does: the fold first, so pets are known, then the meter. */
function play(events: LogEvent[], meter = new FarmMeter()) {
  const session = new Session("Rahh", [])
  for (const ev of events) {
    session.apply(ev)
    meter.note(ev, { kill: ev.kind === "death" && session.creditsKill(ev.killer) })
  }
  return meter
}

const fixture = parseLog(readFileSync("fixtures/farm-session.log", "utf8"))
const stamp = (time: string, body: string) => parseLine(`[Mon Dec 21 ${time} 2026] ${body}`)!

describe("farm meter", () => {
  const sessionOne = fixture.filter((ev) => ev.t < Date.parse("2026-12-21T21:00:00"))
  const view = play(sessionOne).view()

  it("counts your kills and your pet's, not another player's", () => {
    expect(view.totals.kills).toBe(5)
  })

  it("adds XP, AA, and coin as platinum", () => {
    expect(view.totals.xpPct).toBeCloseTo(6.5)
    expect(view.totals.aa).toBe(1)
    expect(view.totals.copper).toBe(1550)
  })

  it("leaves a 10 minute AFK gap out of active time", () => {
    expect(FARM_AFK_GAP_MS).toBe(5 * 60 * 1000)
    expect(view.totals.activeMs).toBe(610_000)
    expect(view.afkMs).toBe(600_000)
    expect(view.rates.kills).toBeCloseTo(5 / (610 / 3600))
    expect(view.rates.platinum).toBeCloseTo(1.55 / (610 / 3600))
  })

  it("groups drops by item with count, drops, per hour, and per kill", () => {
    const bones = view.items.find((row) => row.name === "Bone Chips")
    expect(bones).toMatchObject({ kind: "item", count: 2, drops: 2 })
    expect(bones?.perKill).toBeCloseTo(2 / 5)
    expect(bones?.perHour).toBeCloseTo(2 / (610 / 3600))
    expect(view.items.map((row) => row.name)).toEqual(["Bone Chips", "Wolf Pelt"])
  })

  it("keeps motes and fragments apart from other drops", () => {
    expect(view.totals.motes).toBe(3)
    expect(view.totals.fragments).toBe(1)
    expect(view.currency.map((row) => `${row.name}:${row.count}:${row.drops}`)).toEqual(["Mote of Potential:3:2", "Fragment of Potential:1:1"])
    expect(view.rates.motes).toBeCloseTo(3 / (610 / 3600))
  })

  it("splits active time and totals by zone", () => {
    const field = view.zones.find((row) => row.zone === "The Field of Bone")
    const lake = view.zones.find((row) => row.zone === "Lake of Ill Omen")
    expect(field).toMatchObject({ activeMs: 465_000, kills: 4, motes: 3 })
    expect(lake).toMatchObject({ activeMs: 145_000, kills: 1, fragments: 1 })
    expect(view.zone).toBe("Lake of Ill Omen")
    // The login line before the first zone line leaves nothing in Unknown zone, so it is not listed.
    expect(view.zones.map((row) => row.zone)).toEqual(["The Field of Bone", "Lake of Ill Omen"])
  })

  it("starts over after a 30 minute gap", () => {
    const whole = play(fixture).view()
    expect(whole.startedAt).toBe(Date.parse("2026-12-21T21:00:10"))
    expect(whole.totals).toMatchObject({ kills: 1, xpPct: 1.25, activeMs: 50_000, motes: 0 })
    expect(whole.zone).toBe("The Field of Bone")
  })

  it("ignores events while paused and does not count the paused stretch", () => {
    const meter = play([stamp("20:00:00", "You have slain a scaled wolf!"), stamp("20:01:00", "You have slain a scaled wolf!")])
    meter.pause()
    expect(meter.view().state).toBe("paused")
    play([stamp("20:02:00", "You have slain a scaled wolf!")], meter)
    meter.resume()
    play([stamp("20:03:00", "You have slain a scaled wolf!"), stamp("20:04:00", "You have slain a scaled wolf!")], meter)
    const after = meter.view()
    expect(after.state).toBe("running")
    expect(after.totals.kills).toBe(4)
    expect(after.totals.activeMs).toBe(120_000)
    expect(after.afkMs).toBe(0)
  })

  it("takes the zone from your own /who when the log has no zone line yet", () => {
    const meter = new FarmMeter()
    const who = stamp("20:00:00", "[44 SHM/NEC] Rahh (Barbarian) ZONE: Lake of Ill Omen (lakeofillomen)")
    meter.note(who, { kill: false, self: true })
    meter.note(stamp("20:00:30", "[50 WAR] Bob (Human) ZONE: Freeport (freportw)"), { kill: false, self: false })
    meter.note(stamp("20:01:00", "You have slain a sarnak recruit!"), { kill: true })
    expect(meter.view().zones.map((row) => row.zone)).toEqual(["Lake of Ill Omen"])
  })

  it("resets to the newest log line", () => {
    const meter = play([stamp("20:00:00", "You have slain a scaled wolf!"), stamp("20:01:00", "You have slain a scaled wolf!")])
    meter.reset()
    expect(meter.view()).toMatchObject({ state: "running", startedAt: Date.parse("2026-12-21T20:01:00"), totals: { kills: 0, activeMs: 0 } })
    play([stamp("20:02:00", "You have slain a scaled wolf!")], meter)
    expect(meter.view().totals).toMatchObject({ kills: 1, activeMs: 60_000 })
  })

  it("waits for a minute of active time before showing rates", () => {
    expect(farmRates({ kills: 1, xpPct: 1, aa: 0, motes: 0, fragments: 0, copper: 0, drops: 0, activeMs: 59_000 }).kills).toBeNull()
    expect(new FarmMeter().view()).toMatchObject({ state: "waiting", totals: { kills: 0 } })
  })
})

describe("farm formatting", () => {
  it("shows active time, rates, per kill, and platinum", async () => {
    const { formatActive, formatPerKill, formatPlatinum, formatRate } = await import("../src/shared/farmFormat")
    expect(formatActive(45_000)).toBe("45s")
    expect(formatActive(610_000)).toBe("10m")
    expect(formatActive(3_900_000)).toBe("1h 05m")
    expect(formatRate(null)).toBe("—")
    expect(formatRate(29.508)).toBe("29.5")
    expect(formatRate(1234.4)).toBe("1,234")
    expect(formatPerKill(0.4)).toBe("0.40")
    expect(formatPerKill(null)).toBe("—")
    expect(formatPlatinum(1550)).toBe("1.55")
  })
})
