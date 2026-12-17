import { describe, expect, it } from "vitest"
import { decodeRules, decodeSetup, emptySetup, encodeRule, encodeRules, encodeSetup, packShare } from "../src/shared/alertShare"
import { createAlertFromLine, starterRules } from "../src/shared/alerts"
import { resolveVoice, sanitizeVoiceName } from "../src/shared/speech"

describe("voice fallback", () => {
  it("uses the system voice when the saved name is not installed", () => {
    expect(resolveVoice("Microsoft David", "", ["Microsoft Zira"]).missing).toBe(true)
    expect(resolveVoice("Microsoft David", "", ["Microsoft Zira"]).voice).toBeNull()
    expect(resolveVoice(null, "Microsoft Zira", ["Microsoft Zira"])).toEqual({ voice: "Microsoft Zira", missing: false })
    expect(resolveVoice(null, "", ["Microsoft Zira"])).toEqual({ voice: null, missing: false })
    expect(resolveVoice("Microsoft David", "", []).missing).toBe(false)
    expect(resolveVoice("Microsoft Zira Desktop", "", [], true)).toEqual({ voice: null, missing: true })
    expect(resolveVoice(null, "", [], true)).toEqual({ voice: null, missing: false })
  })

  it("drops a voice name that cannot be stored", () => {
    expect(sanitizeVoiceName("Microsoft David")).toBe("Microsoft David")
    expect(sanitizeVoiceName("bad\nname")).toBeNull()
    expect(sanitizeVoiceName("x".repeat(81))).toBeNull()
  })
})

describe("speech in share strings", () => {
  it("keeps voice and rate optional and still accepts a string without them", () => {
    const rules = starterRules()
    expect(decodeRules(encodeRules(rules))).toEqual({ ok: true, rules })
    const spoken = { ...rules[0], voice: "Microsoft Zira", rate: 1.4 }
    const back = decodeRules(encodeRule(spoken))
    expect(back.ok).toBe(true)
    if (!back.ok) return
    expect(back.rules[0].voice).toBe("Microsoft Zira")
    expect(back.rules[0].rate).toBe(1.4)
    const fromLine = createAlertFromLine("A goblin hits YOU for 12 points of damage.")
    expect(fromLine.voice).toBeNull()
    expect(fromLine.rate).toBeNull()
  })

  it("does not reject a share when the voice is missing or nonsense", () => {
    const base = {
      v: 1,
      k: "rule",
      r: {
        i: "guild-call",
        n: "Guild call",
        e: 1,
        t: { y: "tell" },
        a: "v",
        s: "chime",
        say: "Tell from {1}.",
        u: 80,
        c: 2,
        vc: "Microsoft David",
        rt: 1.2
      }
    }
    const kept = decodeRules(packShare(base))
    expect(kept.ok).toBe(true)
    if (!kept.ok) return
    expect(kept.rules[0].voice).toBe("Microsoft David")
    expect(kept.rules[0].rate).toBe(1.2)
    const broken = decodeRules(packShare({ ...base, r: { ...base.r, vc: "bad\nname", rt: "fast" } }))
    expect(broken.ok).toBe(true)
    if (!broken.ok) return
    expect(broken.rules[0].voice).toBeNull()
    expect(broken.rules[0].rate).toBeNull()
    expect(broken.rules[0].speech).toBe("Tell from {1}.")
  })

  it("round-trips speech preferences on a setup string and leaves them out when they are defaults", () => {
    const text = encodeSetup(emptySetup({
      theme: "light",
      speech: { voice: "Microsoft David", rate: 1.5, pitch: 0.8 }
    }))
    const decoded = decodeSetup(text)
    expect(decoded.ok).toBe(true)
    if (!decoded.ok) return
    expect(decoded.state.speech).toEqual({ voice: "Microsoft David", rate: 1.5, pitch: 0.8 })
    const plain = JSON.parse(JSON.stringify(emptySetup()))
    const raw = encodeSetup(plain)
    const again = decodeSetup(raw)
    expect(again.ok).toBe(true)
    if (!again.ok) return
    expect(again.state.speech).toBeNull()
  })
})
