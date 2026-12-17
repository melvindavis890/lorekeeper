import { app, BrowserWindow, dialog, ipcMain, shell } from "electron"
import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"
import { emitAlertFromLine } from "../shared/alertLine"
import { Host } from "./host"
import { delay } from "./net"
import type { Command } from "../shared/view"
import { ALERT_FROM_LINE_CHANNEL, createAlertFromLine, starterRules } from "../shared/alerts"
import { encodeRules } from "../shared/alertShare"

const shots = arg("--shots")
const laneShots = arg("--lane-shots")
const alertShots = arg("--alert-shots")
const preview = arg("--preview")
const userData = arg("--user-data")
if (userData) app.setPath("userData", userData)
else if (alertShots) app.setPath("userData", path.join(app.getPath("temp"), "lorekeeper-alert-shots"))
else if (shots) app.setPath("userData", path.join(app.getPath("temp"), "lorekeeper-shots"))

const singleInstance = app.requestSingleInstanceLock()
if (!singleInstance) {
  app.quit()
} else {
  app.on("second-instance", () => {
    const win = BrowserWindow.getAllWindows().find((item) => !item.isAlwaysOnTop()) || BrowserWindow.getAllWindows()[0]
    if (!win) return
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
  })
}

app.whenReady().then(async () => {
  if (!singleInstance) return
  const host = new Host({
    userData: app.getPath("userData"),
    dataDir: findData(),
    logPath: arg("--log"),
    inventoryPath: arg("--inventory")
  })
  const main = createMain()
  const dps = createOverlay("dps", 360, 320)
  const buffs = createOverlay("buffs", 320, 420)
  const windows = [main, dps, buffs]
  const send = () => {
    const snapshot = host.snapshot()
    for (const win of windows) {
      if (!win.isDestroyed()) win.webContents.send("snapshot", snapshot)
    }
  }
  host.onChange = send
  host.onQuit = () => app.quit()
  ipcMain.handle("lorekeeper", async (_event, cmd: Command) => {
    if (cmd.type === "pick-log") {
      const picked = await dialog.showOpenDialog(main, {
        title: "Choose an EverQuest Legends log",
        properties: ["openFile"],
        filters: [{ name: "Logs", extensions: ["txt"] }]
      })
      if (picked.filePaths[0]) return host.command({ type: "select-log", path: picked.filePaths[0] })
      return host.snapshot()
    }
    if (cmd.type === "pick-dir") {
      const picked = await dialog.showOpenDialog(main, {
        title: "Choose the Logs folder",
        properties: ["openDirectory"]
      })
      if (picked.filePaths[0]) return host.command({ type: "set-log-dir", dir: picked.filePaths[0] })
      return host.snapshot()
    }
    if (cmd.type === "open-external") {
      await openSafe(cmd.url)
      return host.snapshot()
    }
    if (cmd.type === "overlays") {
      host.overlays = cmd.open
      for (const win of [dps, buffs]) {
        if (cmd.open) win.show()
        else win.hide()
      }
    }
    return host.command(cmd)
  })
  ipcMain.handle(ALERT_FROM_LINE_CHANNEL, async (_event, line: unknown) => {
    const text = typeof line === "string" ? line : ""
    emitAlertFromLine(text)
    const rule = createAlertFromLine(text)
    return host.command({ type: "stage-alert", rule })
  })
  void host.start().catch((err) => {
    console.error(err)
  })
  if (!host.overlays) {
    dps.hide()
    buffs.hide()
  }
  if (preview || shots || laneShots || alertShots) {
    await loaded(main)
    await loaded(dps)
    await host.whenIdle()
    await host.whenHistoryIdle()
    await delay(500)
    if (alertShots) await shootAlerts(main, alertShots)
    if (preview) await previewShots(main, preview)
    if (shots) {
      const deadline = Date.now() + 20000
      while (Date.now() < deadline) {
        const snap = host.snapshot()
        if (!snap.patches.loading || snap.patches.cards.length >= 2) break
        await delay(500)
      }
      await delay(300)
      await shoot(main, dps, buffs, shots)
    }
    if (laneShots) await laneCapture(main, dps, laneShots)
    app.quit()
  }
})

app.on("window-all-closed", () => app.quit())

function createMain(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1180,
    minHeight: 720,
    title: "Lorekeeper",
    backgroundColor: "#14110e",
    autoHideMenuBar: true,
    webPreferences: prefs()
  })
  win.loadFile(path.join(__dirname, "../renderer/index.html"))
  return win
}

function createOverlay(panel: "dps" | "buffs", width: number, height: number): BrowserWindow {
  const win = new BrowserWindow({
    width,
    height,
    x: panel === "dps" ? 40 : 360,
    y: 40,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: true,
    title: panel === "dps" ? "Lorekeeper DPS" : "Lorekeeper buffs",
    backgroundColor: "#14110e",
    webPreferences: prefs()
  })
  win.loadFile(path.join(__dirname, "../renderer/overlay.html"), { query: { panel } })
  return win
}

function prefs() {
  return {
    preload: path.join(__dirname, "preload.js"),
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: false
  }
}

function findData(): string {
  const candidates = [path.join(app.getAppPath(), "data"), path.join(__dirname, "../../data")]
  return candidates.find((dir) => existsSync(path.join(dir, "spells.json"))) || candidates[0]
}

function loaded(win: BrowserWindow): Promise<void> {
  if (!win.webContents.isLoading()) return Promise.resolve()
  return new Promise((resolve) => win.webContents.once("did-finish-load", () => resolve()))
}

async function previewShots(main: BrowserWindow, dir: string) {
  mkdirSync(dir, { recursive: true })
  await main.webContents.executeJavaScript(`window.lorekeeper.command(${JSON.stringify({ type: "theme", theme: "dark" })})`)
  await delay(250)
  for (const tab of ["meter", "leveling", "procs", "epics"]) {
    await main.webContents.executeJavaScript(`window.__showTab(${JSON.stringify(tab)})`)
    await delay(400)
    const image = await main.webContents.capturePage()
    writeFileSync(path.join(dir, `preview-${tab}.png`), image.toPNG())
  }
}

async function shoot(main: BrowserWindow, dps: BrowserWindow, buffs: BrowserWindow, dir: string) {
  mkdirSync(dir, { recursive: true })
  const tabs = ["meter", "breakdown", "procs", "leveling", "epics", "inventory", "loot", "patches", "settings"]
  for (const theme of ["dark", "light"] as const) {
    await main.webContents.executeJavaScript(`window.lorekeeper.command(${JSON.stringify({ type: "theme", theme })})`)
    await delay(400)
    await main.webContents.executeJavaScript(`window.__sidebar("expanded")`)
    await main.webContents.executeJavaScript(`window.__showTab("meter")`)
    await delay(250)
    writeFileSync(path.join(dir, `${theme}-sidebar-expanded.png`), (await main.webContents.capturePage()).toPNG())
    for (const tab of tabs) {
      await main.webContents.executeJavaScript(`window.__showTab(${JSON.stringify(tab)})`)
      await delay(500)
      const image = await main.webContents.capturePage()
      writeFileSync(path.join(dir, `${theme}-${tab}.png`), image.toPNG())
      if (theme === "dark" && tab === "breakdown") {
        await main.webContents.executeJavaScript(`document.querySelector("button.texty")?.click()`)
        await delay(250)
        writeFileSync(path.join(dir, "dark-breakdown-pets.png"), (await main.webContents.capturePage()).toPNG())
        await main.webContents.executeJavaScript(`document.querySelector("button.texty")?.click()`)
        await delay(150)
      }
    }
    await main.webContents.executeJavaScript(`window.__showTab("meter")`)
    await main.webContents.executeJavaScript(`window.__sidebar("collapsed")`)
    await delay(250)
    writeFileSync(path.join(dir, `${theme}-sidebar-collapsed.png`), (await main.webContents.capturePage()).toPNG())
    await main.webContents.executeJavaScript(`window.__sidebar("expanded")`)
    writeFileSync(path.join(dir, `overlay-dps-${theme}.png`), (await dps.webContents.capturePage()).toPNG())
    writeFileSync(path.join(dir, `overlay-buffs-${theme}.png`), (await buffs.webContents.capturePage()).toPNG())
  }
  const summary = await main.webContents.executeJavaScript("window.__summary()")
  writeFileSync(path.join(dir, "summary.json"), JSON.stringify(summary, null, 2))
}

async function laneCapture(main: BrowserWindow, dps: BrowserWindow, dir: string) {
  mkdirSync(dir, { recursive: true })
  for (const theme of ["dark", "light"] as const) {
    await main.webContents.executeJavaScript(`window.lorekeeper.command(${JSON.stringify({ type: "theme", theme })})`)
    await delay(350)
    await main.webContents.executeJavaScript(`window.__showTab("breakdown")`)
    await main.webContents.executeJavaScript(`window.__setBreakdown("fight")`)
    await delay(400)
    await main.webContents.executeJavaScript(`{ const main = document.getElementById("main"); if (main) main.scrollTop = 0 }`)
    await delay(200)
    writeFileSync(path.join(dir, `${theme}-timeline.png`), (await main.webContents.capturePage()).toPNG())
    await main.webContents.executeJavaScript(`window.__setBreakdown("zone")`)
    await delay(300)
    await main.webContents.executeJavaScript(`{ const main = document.getElementById("main"); if (main) main.scrollTop = 0 }`)
    await delay(200)
    writeFileSync(path.join(dir, `${theme}-zone.png`), (await main.webContents.capturePage()).toPNG())
    await main.webContents.executeJavaScript(`window.__setBreakdown("fight")`)
    await delay(200)
    await main.webContents.executeJavaScript(`document.getElementById("event-log")?.scrollIntoView({ block: "start" })`)
    await delay(250)
    writeFileSync(path.join(dir, `${theme}-event-log.png`), (await main.webContents.capturePage()).toPNG())
    await dps.webContents.executeJavaScript(`window.__setOverlay("healing", "fight")`)
    await delay(250)
    writeFileSync(path.join(dir, `${theme}-overlay-healing.png`), (await dps.webContents.capturePage()).toPNG())
    await dps.webContents.executeJavaScript(`window.__setOverlay("events", "zone")`)
    await delay(250)
    writeFileSync(path.join(dir, `${theme}-overlay-events.png`), (await dps.webContents.capturePage()).toPNG())
    await dps.webContents.executeJavaScript(`window.__setOverlay("damage", "fight")`)
  }
}

async function shootAlerts(main: BrowserWindow, dir: string) {
  mkdirSync(dir, { recursive: true })
  const fromLine = createAlertFromLine("A goblin hits YOU for 42 points of damage.")
  const text = encodeRules([
    starterRules()[0],
    { ...fromLine, id: "guild-line", name: "Goblin hit", speech: "Goblin hit for {1}." }
  ])
  for (const theme of ["dark", "light"] as const) {
    await main.webContents.executeJavaScript(`window.__dismissAlertImport()`)
    await main.webContents.executeJavaScript(`window.lorekeeper.command(${JSON.stringify({ type: "theme", theme })})`)
    await main.webContents.executeJavaScript(`window.__showTab("alerts")`)
    await delay(350)
    writeFileSync(path.join(dir, `alerts-${theme}.png`), (await main.webContents.capturePage()).toPNG())
    await main.webContents.executeJavaScript(`window.__queueAlertImport(${JSON.stringify(text)})`)
    await delay(400)
    writeFileSync(path.join(dir, `alerts-import-${theme}.png`), (await main.webContents.capturePage()).toPNG())
  }
}

async function openSafe(url: string) {
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== "https:") return
    if (!["www.everquestlegends.com", "everquestlegends.com", "eqlwiki.com"].includes(parsed.hostname)) return
    await shell.openExternal(url)
  } catch {
    // A bad link stays in the card. It does not open.
  }
}

function arg(flag: string): string | null {
  const i = process.argv.indexOf(flag)
  if (i < 0) return null
  const value = process.argv[i + 1]
  if (!value || value.startsWith("--")) return null
  return value
}
