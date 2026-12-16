import { app, BrowserWindow, dialog, ipcMain, shell } from "electron"
import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"
import { Host } from "./host"
import { delay } from "./net"
import type { Command } from "../shared/view"

const shots = arg("--shots")
const userData = arg("--user-data")
if (userData) app.setPath("userData", userData)
else if (shots) app.setPath("userData", path.join(app.getPath("temp"), "lorekeeper-shots"))

app.whenReady().then(async () => {
  const host = new Host({
    userData: app.getPath("userData"),
    dataDir: findData(),
    logPath: arg("--log"),
    inventoryPath: arg("--inventory")
  })
  const main = createMain()
  const dps = createOverlay("dps", 300, 168)
  const buffs = createOverlay("buffs", 320, 420)
  const windows = [main, dps, buffs]
  const send = () => {
    const snapshot = host.snapshot()
    for (const win of windows) {
      if (!win.isDestroyed()) win.webContents.send("snapshot", snapshot)
    }
  }
  host.onChange = send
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
  void host.start().catch((err) => {
    console.error(err)
  })
  if (!host.overlays) {
    dps.hide()
    buffs.hide()
  }
  if (shots) {
    await loaded(main)
    await host.whenIdle()
    await delay(700)
    await shoot(main, dps, buffs, shots)
    app.quit()
  }
})

app.on("window-all-closed", () => app.quit())

function createMain(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 980,
    minHeight: 640,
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

async function shoot(main: BrowserWindow, dps: BrowserWindow, buffs: BrowserWindow, dir: string) {
  mkdirSync(dir, { recursive: true })
  const dark = ["meter", "breakdown", "procs", "leveling", "epics", "loot", "patches", "settings"]
  const light = ["meter", "leveling", "procs", "epics"]
  for (const theme of ["dark", "light"] as const) {
    await main.webContents.executeJavaScript(`window.lorekeeper.command(${JSON.stringify({ type: "theme", theme })})`)
    await delay(350)
    for (const tab of theme === "dark" ? dark : light) {
      await main.webContents.executeJavaScript(`window.__showTab(${JSON.stringify(tab)})`)
      await delay(450)
      const image = await main.webContents.capturePage()
      writeFileSync(path.join(dir, `${theme}-${tab}.png`), image.toPNG())
    }
  }
  await delay(200)
  writeFileSync(path.join(dir, "overlay-dps.png"), (await dps.webContents.capturePage()).toPNG())
  writeFileSync(path.join(dir, "overlay-buffs.png"), (await buffs.webContents.capturePage()).toPNG())
  const summary = await main.webContents.executeJavaScript("window.__summary()")
  writeFileSync(path.join(dir, "summary.json"), JSON.stringify(summary, null, 2))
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
