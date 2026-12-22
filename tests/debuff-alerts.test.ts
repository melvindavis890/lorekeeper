import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { Host } from "../src/main/host"
import { thinOverlaySnapshot } from "../src/main/overlaySnapshot"
import { coerceRule, evaluateAlerts, starterRules, type AlertContext, type AlertRule } from "../src/shared/alerts"
import { decodeRules, encodeRules } from "../src/shared/alertShare"
import type { DebuffNotice } from "../src/shared/debuffs"

const mezBreak: DebuffNotice = { phase: "break", kind: "mez", spell: "Dazzle IV", target: "a gnoll", seconds: 12 }
const ctx = (debuff: DebuffNotice | null, body = "x"): AlertContext => ({
  body, event: null, fadedBuffs: [], knownBuffs: new Set(), zoneKind: null, now: 1000, lastFired: new Map(), masterVolume: 100, debuff
})
const rule = (trigger: AlertRule["trigger"]): AlertRule => ({ ...starterRules()[0], id: "t", trigger, speech: "{kind} {spell} on {target} {seconds}" })

describe("debuff alert rules", () => {
  it("speaks the mob, spell, and time left", () => {
    expect(evaluateAlerts([rule({ type: "debuffBreak", scope: "cc" })], ctx(mezBreak))[0].speech).toBe("Mez Dazzle IV on a gnoll 12")
  })

  it("keeps breaks, warnings, and kinds apart", () => {
    const fires = (trigger: AlertRule["trigger"], n: DebuffNotice | null) => evaluateAlerts([rule(trigger)], ctx(n)).length
    expect(fires({ type: "debuffWarn", scope: "mez" }, mezBreak)).toBe(0)
    expect(fires({ type: "debuffBreak", scope: "slow" }, mezBreak)).toBe(0)
    expect(fires({ type: "debuffBreak", scope: "any" }, mezBreak)).toBe(1)
    expect(fires({ type: "debuffWarn", scope: "mez" }, { ...mezBreak, phase: "warn" })).toBe(1)
    expect(fires({ type: "debuffBreak", scope: "any" }, null)).toBe(0)
  })

  it("rejects a scope it does not know", () => {
    expect(coerceRule({ ...rule({ type: "debuffBreak", scope: "any" }), trigger: { type: "debuffBreak", scope: "stun" } })).toBeNull()
  })

  it("survives a share string", () => {
    const sent = starterRules()
    const got = decodeRules(encodeRules(sent))
    expect(got.ok && got.rules).toEqual(sent)
  })
})

describe("debuff timers in the app", () => {
  let host: Host | null = null
  let dir = ""
  afterEach(() => {
    host?.close()
    host = null
    rmSync(dir, { recursive: true, force: true })
  })
  const stamp = (d: Date) => {
    const [day, month, date] = d.toString().split(" ")
    return `[${day} ${month} ${date} ${d.toTimeString().slice(0, 8)} ${d.getFullYear()}]`
  }
  const line = (body: string, offsetSec = 0) => `${stamp(new Date(Date.now() + offsetSec * 1000))} ${body}\n`

  async function boot(first: string, settings?: unknown) {
    dir = mkdtempSync(path.join(tmpdir(), "lk-debuff-"))
    const log = path.join(dir, "eqlog_Rahh_freeport.txt")
    writeFileSync(log, first)
    if (settings) {
      mkdirSync(path.join(dir, "user"))
      writeFileSync(path.join(dir, "user", "settings.json"), JSON.stringify(settings))
    }
    host = new Host({ userData: path.join(dir, "user"), dataDir: path.resolve("data"), logPath: log, network: false })
    await host.start()
    await host.whenIdle()
    return { host, log }
  }
  async function spoken(wanted: RegExp, ms = 6000) {
    const end = Date.now() + ms
    let said = ""
    while (Date.now() < end) {
      said = host!.snapshot().alertQueue.flatMap((batch) => batch.plays.map((play) => play.speech)).join(" / ")
      if (wanted.test(said)) break
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    return said
  }

  it("shows timers in the overlay snapshot and speaks a mez break from the live log", async () => {
    const { host, log } = await boot(
      line("You have entered The Field of Bone.", -10) + line("You begin casting Mesmerize.", -5) + line("a gnoll has been mesmerized.", -2)
    )
    const mobs = thinOverlaySnapshot(host.snapshot()).debuffs
    expect(mobs).toHaveLength(1)
    expect(mobs[0]).toMatchObject({ target: "a gnoll", timers: [{ name: "Mesmerize", kind: "mez" }] })
    appendFileSync(log, line("Your Mesmerize spell has worn off of a gnoll."))
    expect(await spoken(/Mez broke/)).toContain("Mez broke on a gnoll.")
    expect(host.snapshot().debuffs).toEqual([])
  })

  it("uses the wiki length at rank 0, not one stray sample", async () => {
    const { host } = await boot(line("You begin casting Engulfing Darkness.", -2) + line("a gnoll is engulfed in darkness."))
    expect(host.snapshot().debuffs[0].timers[0]).toMatchObject({ remaining: 60, estimated: false })
  })

  it("warns before a mez runs out with no new log line, and only once", async () => {
    await boot(line("You begin casting Mesmerize.", -20) + line("a gnoll has been mesmerized.", -17) + line("You slash a goblin for 5 points of damage."))
    expect(await spoken(/ends in/, 5000)).toMatch(/^Mesmerize on a gnoll ends in \d seconds\.$/)
    await new Promise((resolve) => setTimeout(resolve, 1500))
    expect(await spoken(/never/, 50)).toMatch(/^Mesmerize on a gnoll ends in \d seconds\.$/)
  })

  it("stays silent about breaks that were already in the log at startup", async () => {
    await boot(
      line("You begin casting Mesmerize.", -9) + line("a gnoll has been mesmerized.", -6) + line("Your Mesmerize spell has worn off of a gnoll.", -3)
    )
    expect(await spoken(/./, 1300)).toBe("")
  })

  it("adds the new starter rules to saved rules once, and respects a later delete", async () => {
    const mine = { ...starterRules()[0], id: "mine", name: "Mine" }
    const { host } = await boot(line("You have entered The Field of Bone."), { alertRules: [mine] })
    const ids = () => host.snapshot().alertRules.map((row) => row.id)
    expect(ids()).toEqual(["mine", "starter-mez-break", "starter-mez-warn", "starter-root-break", "starter-slow-warn", "starter-spawn-soon"])
    await host.command({ type: "delete-alert", id: "starter-mez-break" })
    host.flushSettings()
    const saved = JSON.parse(readFileSync(path.join(dir, "user", "settings.json"), "utf8"))
    host.close()
    const again = new Host({ userData: path.join(dir, "user"), dataDir: path.resolve("data"), logPath: null as never, network: false })
    expect(saved.alertRules.map((row: AlertRule) => row.id)).not.toContain("starter-mez-break")
    expect(again.snapshot().alertRules.map((row) => row.id)).not.toContain("starter-mez-break")
    again.close()
  })
})
