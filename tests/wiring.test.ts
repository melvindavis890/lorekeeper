import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { onAlertFromLine } from "../src/shared/alertLine"
import { stageLineAlert } from "../src/shared/alerts"
import { onCharmBreak } from "../src/shared/charm"
import { Host } from "../src/main/host"
import { noteAlertDraft } from "../src/renderer/alertsView"

function stamp(body: string): string {
  return `[Wed Dec 16 18:00:00 2026] ${body}\n`
}

describe("alert wiring", () => {
  it("turns an event-log line into a pre-filled custom rule", () => {
    const heard: string[] = []
    const stop = onAlertFromLine((alert) => heard.push(alert.line))
    const rule = stageLineAlert("[Wed Dec 16 18:00:00 2026] A goblin hits YOU for 42 points of damage.")
    stop()
    expect(heard[0]).toMatch(/goblin hits YOU for 42/)
    expect(rule.enabled).toBe(true)
    expect(rule.trigger).toMatchObject({ type: "regex" })
    if (rule.trigger.type === "regex") expect(rule.trigger.pattern).toContain("([\\d,]+)")
    expect(rule.speech).toBe("Log match. {1}")
  })

  it("stages that rule on the host so the Alerts tab can open it", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-wire-"))
    const log = path.join(dir, "eqlog_Rahh_freeport.txt")
    writeFileSync(log, stamp("You say, 'ready'"))
    const host = new Host({
      userData: path.join(dir, "user"),
      dataDir: path.resolve("data"),
      logPath: log,
      network: false
    })
    await host.start()
    await host.whenIdle()
    const line = "[Wed Dec 16 18:04:00 2026] A goblin hits YOU for 42 points of damage."
    const snap = await host.command({ type: "create-alert-from-line", line })
    expect(snap.alertDraft?.trigger).toMatchObject({ type: "regex" })
    expect(snap.alertDraft?.name).toMatch(/^Line:/)
    expect(noteAlertDraft(snap)).toBe(true)
    expect(snap.minimizeToTray).toBe(false)
    const hidden = await host.command({ type: "set-minimize-to-tray", on: true })
    expect(hidden.minimizeToTray).toBe(true)
    expect(host.minimizeToTray).toBe(true)
    host.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it("lets a charm break emitted from the live log reach the charm-break alert", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-charm-"))
    const log = path.join(dir, "eqlog_Rahh_freeport.txt")
    writeFileSync(log, stamp("You have entered Cabilis."))
    const host = new Host({
      userData: path.join(dir, "user"),
      dataDir: path.resolve("data"),
      logPath: log,
      network: false
    })
    const emitted: string[] = []
    const stop = onCharmBreak((ev) => emitted.push(ev.name || ""))
    await host.start()
    await host.whenIdle()
    appendFileSync(log, stamp("a wolf is no longer charmed."))
    const deadline = Date.now() + 4000
    let speech = ""
    while (Date.now() < deadline) {
      speech = host.snapshot().alertTick.plays.map((play) => play.speech).join(" ")
      if (speech.includes("Charm broke")) break
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    stop()
    expect(emitted).toContain("a wolf")
    expect(speech).toContain("Charm broke")
    host.close()
    rmSync(dir, { recursive: true, force: true })
  })
})
