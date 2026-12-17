import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { Host } from "../src/main/host"
import { emitAlertFromLine, onAlertFromLine } from "../src/shared/alertLine"

describe("alert from a log line", () => {
  it("fans the line out and lets a subscriber leave", () => {
    const seen: string[] = []
    const stop = onAlertFromLine((alert) => seen.push(alert.line))
    emitAlertFromLine("You slash a rat for 1 point of damage.", 5)
    stop()
    emitAlertFromLine("ignored")
    expect(seen).toEqual(["You slash a rat for 1 point of damage."])
  })

  it("emits from the create-alert command", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lk-alert-"))
    const seen: string[] = []
    const stop = onAlertFromLine((alert) => seen.push(alert.line))
    const host = new Host({
      userData: path.join(dir, "user"),
      dataDir: path.resolve("data"),
      network: false
    })
    await host.command({ type: "create-alert-from-line", line: "You slash a rat for 1 point of damage." })
    stop()
    host.close()
    rmSync(dir, { recursive: true, force: true })
    expect(seen).toEqual(["You slash a rat for 1 point of damage."])
  })
})
