import { describe, expect, it } from "vitest"
import { editorScrollTop } from "../src/renderer/alertsView"
import {
  applyRuleImport,
  createAlertFromLine,
  evaluateAlerts,
  fillTemplate,
  previewRuleImport,
  sanitizeRules,
  starterRules,
  type AlertContext,
  type AlertRule
} from "../src/shared/alerts"
import {
  applySetup,
  decodeRules,
  decodeSetup,
  encodeRule,
  encodeRules,
  encodeSetup,
  emptySetup,
  packShare,
  peekShare,
  previewRules,
  previewSetup
} from "../src/shared/alertShare"
import { parseLine } from "../src/shared/parse"
import { spellKey } from "../src/shared/text"

function stamp(body: string): string {
  return `[Mon Dec 14 10:00:00 2026] ${body}`
}

function ctx(partial: Partial<AlertContext> & Pick<AlertContext, "body">): AlertContext {
  return {
    event: null,
    fadedBuffs: [],
    knownBuffs: new Set<string>(),
    zoneKind: null,
    now: 1_700_000_000_000,
    lastFired: new Map(),
    masterVolume: 100,
    ...partial
  }
}

function custom(partial: Partial<AlertRule> & Pick<AlertRule, "id" | "trigger">): AlertRule {
  return {
    name: "Custom",
    enabled: true,
    action: "speech",
    sound: "chime",
    speech: "{0}",
    volume: 100,
    cooldownSec: 0,
    voice: null,
    rate: null,
    ...partial
  }
}

describe("starter rules", () => {
  it("leaves every rule off except charm break, death, mez, and respawns", () => {
    const on = starterRules().filter((rule) => rule.enabled).map((rule) => rule.id)
    expect(on).toEqual(["starter-charm-break", "starter-you-died", "starter-mez-break", "starter-mez-warn", "starter-spawn-soon"])
    expect(starterRules()).toHaveLength(13)
  })
})

describe("rule matching", () => {
  it("matches a charm break event and ignores the raw line alone", () => {
    const [charm] = starterRules()
    const silent = evaluateAlerts([charm], ctx({ body: "Your charm spell has worn off." }))
    expect(silent).toEqual([])
    const plays = evaluateAlerts(
      [charm],
      ctx({
        body: "Your charm spell has worn off.",
        event: { t: 1, stamp: "", raw: "Your charm spell has worn off.", kind: "charmBreak", name: null, pet: "a wolf", spell: "Charm" }
      })
    )
    expect(plays).toHaveLength(1)
    expect(plays[0].speech).toBe("Charm broke.")
    expect(plays[0].sound).toBe("alarm")
    expect(plays[0].action).toBe("both")
  })

  it("matches a known buff fade from a worn event or a fade line, and not a different spell", () => {
    const rule = custom({
      id: "buff",
      trigger: { type: "buffFaded", spell: "Spirit of the Wolf" },
      speech: "{spell} faded"
    })
    const any = custom({ id: "any", trigger: { type: "buffFaded", spell: "" }, speech: "{spell} faded" })
    const known = new Set([spellKey("Spirit of the Wolf")])
    const worn = {
      t: 1,
      stamp: "",
      raw: "Your Spirit of the Wolf spell has worn off.",
      kind: "worn" as const,
      spell: "Spirit of the Wolf",
      base: "Spirit of the Wolf",
      rank: null
    }
    expect(evaluateAlerts([rule], ctx({ body: worn.raw, event: worn, knownBuffs: known }))[0].speech).toBe("Spirit of the Wolf faded")
    expect(evaluateAlerts([rule], ctx({ body: worn.raw, event: { ...worn, spell: "Inner Fire", base: "Inner Fire" }, knownBuffs: known }))).toEqual([])
    expect(
      evaluateAlerts([any], ctx({ body: "The spirit of the wolf departs.", fadedBuffs: ["Spirit of the Wolf"], knownBuffs: known }))[0].speech
    ).toBe("Spirit of the Wolf faded")
    const lifetap = { ...worn, spell: "Lifetap", base: "Lifetap", raw: "Your Lifetap spell has worn off." }
    expect(evaluateAlerts([any], ctx({ body: lifetap.raw, event: lifetap, knownBuffs: known }))).toEqual([])
  })

  it("matches a named or raid kill and skips trash", () => {
    const rule = custom({ id: "named", trigger: { type: "namedSlain" }, speech: "{victim} is down" })
    const named = parseLine(stamp("You have slain Emperor Chottal!"))
    const trash = parseLine(stamp("You have slain a moss snake!"))
    expect(named?.kind).toBe("death")
    expect(evaluateAlerts([rule], ctx({ body: named!.raw, event: named }))[0].speech).toBe("Emperor Chottal is down")
    expect(evaluateAlerts([rule], ctx({ body: trash!.raw, event: trash }))).toEqual([])
    const boss = parseLine(stamp("Some Boss has been slain by You!"))
    expect(evaluateAlerts([rule], ctx({ body: boss!.raw, event: boss, zoneKind: "raid" }))[0].speech).toBe("Some Boss is down")
    const goblin = parseLine(stamp("a sarnak has been slain by You!"))
    expect(evaluateAlerts([rule], ctx({ body: goblin!.raw, event: goblin, zoneKind: "raid" }))).toEqual([])
  })

  it("matches a tell from the event or from the log line", () => {
    const rule = custom({ id: "tell", trigger: { type: "tell" }, speech: "Tell from {from}. {message}" })
    const event = parseLine(stamp("Rahh tells you, 'incoming'"))
    expect(event).toMatchObject({ kind: "tell", from: "Rahh", message: "incoming" })
    expect(evaluateAlerts([rule], ctx({ body: event!.raw, event }))[0].speech).toBe("Tell from Rahh. incoming")
    const raw = evaluateAlerts([rule], ctx({ body: "Soandso tells you, 'hello'" }))
    expect(raw[0].speech).toBe("Tell from Soandso. hello")
    const pet = parseLine(stamp("A wolf told you, 'Attacking a bear Master.'"))
    expect(pet?.kind).toBe("pet")
    expect(evaluateAlerts([rule], ctx({ body: pet!.raw, event: pet }))).toEqual([])
    const outgoing = parseLine(stamp("You told Rahh, 'incoming'"))
    expect(outgoing).toMatchObject({ kind: "tell", direction: "out", to: "Rahh" })
    expect(evaluateAlerts([rule], ctx({ body: outgoing!.raw, event: outgoing }))).toEqual([])
  })

  it("does not treat a quoted tell inside chat as a spoken tell alert", () => {
    const rule = custom({ id: "tell", trigger: { type: "tell" }, speech: "Tell from {from}. {message}" })
    const nested = [
      "Carol tells the guild, 'Bob tells you, 'hi''",
      "Carol tells the group, 'Bob tells you, 'hi''",
      "Carol says, 'Bob tells you, 'hi''",
      "You say, 'Bob tells you, 'hi''",
      "Carol shouts, 'Bob tells you, 'hi''",
      "You told Mira, 'Bob tells you, 'hi''"
    ]
    for (const body of nested) {
      const event = parseLine(stamp(body))
      expect(evaluateAlerts([rule], ctx({ body, event })), body).toEqual([])
      expect(evaluateAlerts([rule], ctx({ body })), body).toEqual([])
    }
    const incoming = evaluateAlerts([rule], ctx({ body: "Mira tells you, 'omw'" }))
    expect(incoming[0].speech).toBe("Tell from Mira. omw")
    const named = parseLine(stamp("a guard tells you, 'halt'"))
    expect(evaluateAlerts([rule], ctx({ body: named!.raw, event: named }))[0].speech).toBe("Tell from a guard. halt")
  })

  it("matches your death and not a kill you made", () => {
    const rule = starterRules().find((row) => row.id === "starter-you-died")!
    const died = evaluateAlerts([rule], ctx({ body: "You have been slain by a goblin!" }))
    expect(died[0].speech).toBe("You died. a goblin")
    const kill = parseLine(stamp("You have slain a goblin!"))
    expect(evaluateAlerts([rule], ctx({ body: kill!.raw, event: kill }))).toEqual([])
    const event = evaluateAlerts(
      [rule],
      ctx({
        body: "You have been slain by a goblin!",
        event: { t: 1, stamp: "", raw: "You have been slain by a goblin!", kind: "death", victim: "You", killer: "a goblin" }
      })
    )
    expect(event[0].speech).toBe("You died. a goblin")
  })

  it("matches low health and leaves other common lines to their own rules", () => {
    const low = custom({ id: "low", trigger: { type: "common", code: "lowHealth" }, speech: "Health is low" })
    const fizzle = custom({ id: "fiz", trigger: { type: "common", code: "fizzle" }, speech: "Fizzle" })
    expect(evaluateAlerts([low], ctx({ body: "You are low on health!" }))[0].speech).toBe("Health is low")
    expect(evaluateAlerts([fizzle], ctx({ body: "You are low on health!" }))).toEqual([])
    expect(evaluateAlerts([fizzle], ctx({ body: "Your spell fizzles!" }))[0].speech).toBe("Fizzle")
    expect(evaluateAlerts([low], ctx({ body: "Rahh tells you, 'you are low on health'" }))).toEqual([])
  })

  it("skips a rule that is turned off", () => {
    const rule = custom({ id: "off", enabled: false, trigger: { type: "youDied" } })
    expect(evaluateAlerts([rule], ctx({ body: "You have been slain by a goblin!" }))).toEqual([])
  })
})

describe("regex captures", () => {
  it("fills {1} and a named {spell} group", () => {
    expect(fillTemplate("Hit {1}", { "1": "99" })).toBe("Hit 99")
    const numbered = custom({
      id: "num",
      trigger: { type: "regex", pattern: "for (\\d+) points" },
      speech: "Hit {1}"
    })
    expect(evaluateAlerts([numbered], ctx({ body: "Goblin hits YOU for 99 points of damage." }))[0].speech).toBe("Hit 99")
    const named = custom({
      id: "spell",
      trigger: { type: "regex", pattern: "Your (?<spell>.+?) spell has worn off\\." },
      speech: "{spell} faded"
    })
    expect(evaluateAlerts([named], ctx({ body: "Your Spirit of Wolf spell has worn off." }))[0].speech).toBe("Spirit of Wolf faded")
  })

  it("builds a custom rule from a log line with the numbers generalized", () => {
    const rule = createAlertFromLine(stamp("Goblin hits YOU for 42 points of damage."))
    expect(rule.trigger).toEqual({ type: "regex", pattern: "^Goblin hits YOU for ([\\d,]+) points of damage\\.$" })
    expect(rule.speech).toBe("Log match. {1}")
    const plays = evaluateAlerts([rule], ctx({ body: "Goblin hits YOU for 1500 points of damage." }))
    expect(plays[0].speech).toBe("Log match. 1500")
    const both = createAlertFromLine("for 12 points (3).")
    expect(both.trigger).toEqual({ type: "regex", pattern: "^for ([\\d,]+) points \\(([\\d,]+)\\)\\.$" })
    const money = createAlertFromLine("You receive 1,234 platinum.")
    expect(money.trigger).toEqual({ type: "regex", pattern: "^You receive ([\\d,]+) platinum\\.$" })
    expect(evaluateAlerts([money], ctx({ body: "You receive 1,234 platinum." }))[0].speech).toBe("Log match. 1,234")
    const empty = createAlertFromLine("")
    expect(empty.trigger).toEqual({ type: "regex", pattern: "" })
    expect(evaluateAlerts([empty], ctx({ body: "anything at all" }))).toEqual([])
    expect(evaluateAlerts([createAlertFromLine("   ")], ctx({ body: "anything at all" }))).toEqual([])
    expect(sanitizeRules([{ id: "nope" }])).toBeNull()
    expect(sanitizeRules([])).toEqual([])
    expect(editorScrollTop(1388, -730)).toBe(646)
    expect(editorScrollTop(0, -20)).toBe(0)
  })

  it("ignores a broken pattern instead of throwing", () => {
    const rule = custom({ id: "bad", trigger: { type: "regex", pattern: "(" }, speech: "nope" })
    expect(evaluateAlerts([rule], ctx({ body: "anything" }))).toEqual([])
  })
})

describe("cooldowns and volume", () => {
  it("suppresses a repeat until the cooldown has passed", () => {
    const rule = custom({ id: "cd", trigger: { type: "youDied" }, cooldownSec: 10, speech: "Down" })
    const last = new Map<string, number>()
    const now = 5_000_000
    const first = evaluateAlerts([rule], ctx({ body: "You have been slain by a goblin!", now, lastFired: last }))
    expect(first).toHaveLength(1)
    last.set(first[0].ruleId, now)
    expect(evaluateAlerts([rule], ctx({ body: "You have been slain by a goblin!", now: now + 9_000, lastFired: last }))).toEqual([])
    expect(evaluateAlerts([rule], ctx({ body: "You have been slain by a goblin!", now: now + 10_000, lastFired: last }))).toHaveLength(1)
  })

  it("still fires a different rule during another rule's cooldown", () => {
    const died = custom({ id: "died", trigger: { type: "youDied" }, cooldownSec: 30 })
    const low = custom({ id: "low", trigger: { type: "common", code: "lowHealth" }, speech: "Low" })
    const last = new Map<string, number>([["died", 5_000]])
    const plays = evaluateAlerts([died, low], ctx({ body: "You are low on health!", now: 6_000, lastFired: last }))
    expect(plays.map((play) => play.ruleId)).toEqual(["low"])
  })

  it("scales the rule volume by the master volume", () => {
    const rule = custom({ id: "vol", trigger: { type: "youDied" }, volume: 50, action: "sound" })
    const plays = evaluateAlerts([rule], ctx({ body: "You have been slain by a goblin!", masterVolume: 40 }))
    expect(plays[0].volume).toBe(0.2)
  })
})

describe("share strings", () => {
  it("round-trips one rule and the whole set", () => {
    const rules = starterRules()
    const set = decodeRules(encodeRules(rules))
    expect(set).toEqual({ ok: true, rules })
    const one = decodeRules(encodeRule(rules[2]))
    expect(one).toEqual({ ok: true, rules: [rules[2]] })
    const fromLine = createAlertFromLine("A goblin hits YOU for 12 points of damage.")
    expect(decodeRules(encodeRule(fromLine))).toEqual({ ok: true, rules: [fromLine] })
    const text = encodeRules(rules)
    expect(text.startsWith("LK1.")).toBe(true)
    expect(text).toMatch(/^LK1\.[A-Za-z0-9_-]+$/)
    expect(text.length).toBeLessThan(900)
  })

  it("rejects malformed strings without throwing", () => {
    const samples = [
      "",
      "hello guild",
      "LK1.%%%%",
      "LK1.",
      packShare({ v: 2, k: "rules", r: [] }),
      packShare({ v: 1 }),
      packShare({ v: 1, k: "rules", r: [{ i: "nope" }] }),
      encodeSetup(emptySetup({ rules: starterRules(), theme: "light" }))
    ]
    for (const sample of samples) {
      let result: ReturnType<typeof decodeRules> | undefined
      expect(() => {
        result = decodeRules(sample)
      }).not.toThrow()
      expect(result?.ok).toBe(false)
      if (result && !result.ok) expect(result.error.length).toBeGreaterThan(0)
    }
  })

  it("previews an add and leaves existing rules unchanged", () => {
    const existing = starterRules()
    const incoming = [
      { ...existing[0], speech: "CHANGED" },
      custom({ id: "extra-rule", name: "Extra", trigger: { type: "tell" }, speech: "Tell" })
    ]
    const text = encodeRules(incoming)
    const preview = previewRules(existing, text)
    expect(preview.ok).toBe(true)
    if (!preview.ok) return
    expect(preview.add.map((rule) => rule.id)).toEqual(["extra-rule"])
    expect(preview.skip.map((rule) => rule.name)).toEqual(["Charm break"])
    const split = previewRuleImport(existing, incoming)
    expect(split.add.map((rule) => rule.id)).toEqual(["extra-rule"])
    const next = applyRuleImport(existing, incoming)
    expect(next.map((rule) => rule.id)).toEqual([...existing.map((rule) => rule.id), "extra-rule"])
    expect(next.find((rule) => rule.id === "starter-charm-break")?.speech).toBe(existing[0].speech)
    expect(existing.find((rule) => rule.id === "starter-charm-break")?.speech).not.toBe("CHANGED")
  })
})

describe("setup share", () => {
  it("leaves paths, window positions, and progress out of the string", () => {
    const secret = "C:\\Users\\Public\\Daybreak Game Company\\Installed Games\\EverQuest Legends\\Logs\\eqlog_SecretHero_vexthal.txt"
    const text = encodeSetup({
      ...emptySetup({
        rules: starterRules(),
        theme: "light",
        masterVolume: 40,
        overlayLook: { opacity: 0.8, compact: true },
        view: { buffWarnSec: 30, loadoutMode: "group", history: "7d" }
      }),
      logPath: secret,
      logDir: "C:\\Users\\Public\\Daybreak Game Company\\Installed Games\\EverQuest Legends\\Logs",
      window: { x: 12, y: 34, width: 800, height: 600 },
      progress: 55,
      historyProgress: 80,
      epicDone: { Shaman: { "1": true } },
      lastSeenPatchEpoch: 123
    })
    const raw = peekShare(text)
    expect(raw).toBeTruthy()
    expect(raw).not.toContain("SecretHero")
    expect(raw).not.toContain("eqlog_")
    expect(raw).not.toContain("Daybreak")
    expect(text).not.toContain("SecretHero")
    const parsed = JSON.parse(raw || "{}") as Record<string, unknown>
    expect(parsed.logPath).toBeUndefined()
    expect(parsed.window).toBeUndefined()
    expect(parsed.progress).toBeUndefined()
    expect(parsed.historyProgress).toBeUndefined()
    expect(parsed.epicDone).toBeUndefined()
    const decoded = decodeSetup(text)
    expect(decoded.ok).toBe(true)
    if (!decoded.ok) return
    expect(JSON.stringify(decoded.state)).not.toContain("SecretHero")
    expect(decoded.state.theme).toBe("light")
    expect(decoded.state.masterVolume).toBe(40)
    expect(decoded.state.overlayLook).toEqual({ opacity: 0.8, compact: true })
    expect(decoded.state.view).toMatchObject({ buffWarnSec: 30, loadoutMode: "group", history: "7d" })
  })

  it("previews a setup and only adds alerts", () => {
    const current = emptySetup({ rules: starterRules(), theme: "dark", masterVolume: 80 })
    const crafted = packShare({
      v: 1,
      k: "setup",
      theme: "light",
      vol: 25,
      logPath: "C:\\Secret\\eqlog_Hero.txt",
      window: { x: 3, y: 4 },
      progress: 9,
      r: [
        { i: "starter-charm-break", n: "Charm break", e: 0, t: { y: "charm" }, a: "v", s: "chime", say: "nope", u: 10, c: 1 },
        { i: "extra-setup", n: "Extra setup", e: 1, t: { y: "tell" }, a: "v", s: "chime", say: "Tell", u: 80, c: 2 }
      ]
    })
    const preview = previewSetup(current, crafted)
    expect(preview.ok).toBe(true)
    if (!preview.ok) return
    expect(preview.changes).toContain("Theme becomes light.")
    expect(preview.changes).toContain("Master volume becomes 25%.")
    expect(preview.add.map((rule) => rule.id)).toEqual(["extra-setup"])
    expect(preview.skip.map((rule) => rule.id)).toEqual(["starter-charm-break"])
    expect(preview.ignored).toEqual(expect.arrayContaining(["log path", "window position", "progress"]))
    expect(JSON.stringify(preview)).not.toContain("eqlog_Hero")
    const decoded = decodeSetup(crafted)
    expect(decoded.ok).toBe(true)
    if (!decoded.ok) return
    const next = applySetup(current, decoded.state)
    expect(next.theme).toBe("light")
    expect(next.masterVolume).toBe(25)
    expect(next.rules.map((rule) => rule.id)).toEqual([...current.rules.map((rule) => rule.id), "extra-setup"])
    expect(next.rules.find((rule) => rule.id === "starter-charm-break")?.speech).toBe("Charm broke.")
    expect(JSON.stringify(next)).not.toContain("Secret")
  })
})
