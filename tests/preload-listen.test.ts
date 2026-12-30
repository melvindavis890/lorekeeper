import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

const preload = readFileSync(path.join(__dirname, "..", "src", "main", "preload.ts"), "utf8")

describe("preload IPC surface", () => {
  it("exposes only the narrow lorekeeper bridge", () => {
    expect(preload).toContain('exposeInMainWorld("lorekeeper"')
    expect(preload).not.toContain("exposeInMainWorld(\"electron\"")
    expect(preload).toContain("ipcRenderer.invoke(\"lorekeeper\"")
    expect(preload).toContain("ipcRenderer.invoke(\"lookup-item\"")
    expect(preload).toContain("ipcRenderer.send(\"main-drawing\"")
    expect(preload).toContain("ipcRenderer.send(\"detail-need\"")
    expect(preload).not.toContain("ipcRenderer.sendSync")
    expect(preload).not.toContain("nodeIntegration")
  })

  it("replaces a snapshot or alert listener instead of stacking another", () => {
    expect(preload).toContain("removeAllListeners(channel)")
    expect(preload).toContain('listen("snapshot", cb)')
    expect(preload).toContain('listen("alerts", cb)')
    expect(preload).toContain("removeListener(channel, listener)")
  })
})
