import { app, BrowserWindow, Menu, Tray, dialog, ipcMain, nativeImage, screen, shell } from "electron"
import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"
import { crashLogDir, writeCrash } from "./crashLog"
import { runFrameBench } from "./frameBench"
import { Host } from "./host"
import { destroyTrayForUpdate, destroyWindowsForUpdate, performUpdateShutdown } from "./updater"
import { snapshotDelivery, thinOverlaySnapshot, windowIsDrawing } from "./overlaySnapshot"
import { readDetailNeed, readProcNeed, SnapshotFeed, type DetailNeed, type ProcNeed } from "../shared/snapshotWire"
import { allowAppNavigation, blockNewWindow, defaultUserDataDir, focusTarget, openExternalLink, planMainClose, planOverlayClose, resolveUserDataPath } from "./windowLife"
import { delay } from "./net"
import { readCommand, trustedSender, type IpcSender } from "./ipcGuard"
import type { Command, CommandAck } from "../shared/view"
import {
  DEFAULT_OVERLAY_BOUNDS,
  OVERLAY_MIN_HEIGHT,
  OVERLAY_MIN_WIDTH,
  defaultOverlayPlacement,
  overlayChrome,
  resolveOverlayBounds,
  type DeskDisplay,
  type OverlayPanel
} from "../shared/overlayBounds"
import { ALERT_FROM_LINE_CHANNEL, createAlertFromLine, stageLineAlert, starterRules } from "../shared/alerts"
import { encodeRules } from "../shared/alertShare"
import { allowedFeedbackUrl } from "../shared/feedback"

const frameBenchSeconds = Number(arg("--frame-bench") || "0")
const benchOut = arg("--bench-out")
const shots = arg("--shots")
const laneShots = arg("--lane-shots")
const alertShots = arg("--alert-shots")
const preview = arg("--preview")
const trayShot = arg("--tray-shot")
const userData = arg("--user-data")
if (userData) app.setPath("userData", resolveUserDataPath(userData))
else if (alertShots) app.setPath("userData", path.join(app.getPath("temp"), "lorekeeper-alert-shots"))
else if (shots) app.setPath("userData", path.join(app.getPath("temp"), "lorekeeper-shots"))
else app.setPath("userData", defaultUserDataDir(app.getPath("appData")))

const ACK: CommandAck = { ok: true }
const REFUSED: CommandAck = { ok: false }
const RENDERER_DIR = path.join(__dirname, "../renderer")

let quitting = false
let tray: Tray | null = null

function noteCrash(kind: string, err: unknown) {
  try {
    writeCrash(app.getPath("userData"), kind, err)
  } catch {
    try {
      writeCrash(path.join(process.cwd(), "lorekeeper-logs"), kind, err)
    } catch {
      // A failure while writing the note must not loop.
    }
  }
}

process.on("uncaughtException", (err) => noteCrash("uncaughtException", err))
process.on("unhandledRejection", (reason) => noteCrash("unhandledRejection", reason))

const singleInstance = app.requestSingleInstanceLock()
if (!singleInstance) {
  app.quit()
} else {
  app.on("second-instance", () => {
    const target = focusTarget(BrowserWindow.getAllWindows().map((win) => ({ win, alwaysOnTop: win.isAlwaysOnTop() })))
    if (!target) return
    showMain(target.win)
  })
}

app.whenReady().then(async () => {
  if (!singleInstance) return
  const host = new Host({
    userData: app.getPath("userData"),
    dataDir: findData(),
    logPath: arg("--log"),
    inventoryPath: arg("--inventory"),
    network: arg("--offline") ? false : undefined
  })
  host.preloadItems()
  app.on("render-process-gone", (_event, _webContents, details) => noteCrash("render-process-gone", details.reason))
  app.on("child-process-gone", (_event, details) => noteCrash("child-process-gone", `${details.type} ${details.reason}`))
  const main = createMain()
  let dps = createOverlay(host, "dps")
  let buffs = createOverlay(host, "buffs")
  let allowOverlayClose = false
  const liveOverlays = () => [dps, buffs]
  const watchOverlay = (win: BrowserWindow) => {
    win.on("close", (event) => {
      if (!planOverlayClose({ quitting, closingForApp: allowOverlayClose }).hide) return
      event.preventDefault()
      for (const overlay of liveOverlays()) {
        if (!overlay.isDestroyed()) overlay.hide()
      }
      host.overlays = false
      void host.run({ type: "overlays", open: false })
      paintTray()
      send()
    })
  }
  let lastFullMain = 0
  const feed = new SnapshotFeed()
  let rendererDrawing = true
  /** Which combat log the main window is showing. Live ticks leave the others out. */
  let detailNeed: DetailNeed = null
  let procNeed: ProcNeed = null
  const send = (forceFull = false) => {
    const openOverlays = liveOverlays().filter((win) => windowIsDrawing(win))
    const visible = windowIsDrawing(main) && rendererDrawing
    const sinceFull = forceFull ? 1000 : Date.now() - lastFullMain
    const delivery = snapshotDelivery(visible, openOverlays.length, {
      history: host.loadingHistory,
      sinceFullMainMs: sinceFull
    })
    if (!main.isDestroyed() && delivery.alerts) main.webContents.send("alerts", host.alertPulse())
    if (!delivery.build) return
    const snapshot = host.snapshot()
    if (delivery.main && !main.isDestroyed()) {
      main.webContents.send("snapshot", feed.next(snapshot, host, detailNeed, forceFull, procNeed))
      lastFullMain = Date.now()
    }
    if (!delivery.overlays) return
    // Overlays draw a few numbers and recent lines. Catalogs stay on the main window.
    const thin = thinOverlaySnapshot(snapshot)
    for (const win of openOverlays) win.webContents.send("snapshot", thin)
  }
  const trusted = (event: IpcSender) =>
    trustedSender(event, [main, ...liveOverlays()].filter((win) => !win.isDestroyed()).map((win) => win.webContents), RENDERER_DIR)
  main.on("show", () => send(true))
  main.on("restore", () => send(true))
  main.webContents.on("did-start-loading", () => {
    detailNeed = null
    procNeed = null
  })
  main.webContents.on("did-finish-load", () => {
    feed.reset()
    send(true)
  })
  ipcMain.on("main-drawing", (event, drawing: unknown) => {
    if (!trusted(event)) return
    const next = drawing !== false
    if (next === rendererDrawing) return
    rendererDrawing = next
    if (rendererDrawing) send(true)
  })
  ipcMain.on("detail-need", (event, need: unknown) => {
    if (!trusted(event)) return
    const next = readDetailNeed(need)
    if (next === detailNeed) return
    detailNeed = next
    // Leaving Breakdown has to drop the combat log on the next tick, not keep sending it.
    send()
  })
  ipcMain.on("proc-need", (event, need: unknown) => {
    if (!trusted(event)) return
    const next = readProcNeed(need)
    if (next === procNeed) return
    procNeed = next
    send()
  })
  watchOverlay(dps)
  watchOverlay(buffs)
  host.onChange = send
  host.onQuit = () => exitForUpdate()
  ipcMain.handle("lookup-item", async (event, name: unknown) => {
    if (!trusted(event) || typeof name !== "string" || !name.trim()) return null
    return host.lookupItem(name)
  })
  ipcMain.handle("open-feedback", (event, url: unknown) => trusted(event) && openExternalLink(url, allowedFeedbackUrl, (link) => shell.openExternal(link)))
  /** Commands answer with this. The page they lead to arrives on the "snapshot" channel like any other. */
  const runCommand = async (cmd: Command): Promise<CommandAck> => {
    // The window asks for this at startup, and when it notices that it missed a message.
    if (cmd.type === "snapshot") feed.reset()
    if (cmd.type === "pick-log") {
      const picked = await dialog.showOpenDialog(main, {
        title: "Choose an EverQuest Legends log",
        // Without a path Electron opens Downloads.
        defaultPath: host.logFolder() ?? undefined,
        properties: ["openFile"],
        filters: [{ name: "Logs", extensions: ["txt"] }]
      })
      if (!picked.filePaths[0]) return ACK
      await host.run({ type: "select-log", path: picked.filePaths[0] })
    } else if (cmd.type === "pick-dir") {
      const picked = await dialog.showOpenDialog(main, {
        title: "Choose the Logs folder",
        defaultPath: host.logFolder() ?? undefined,
        properties: ["openDirectory"]
      })
      if (!picked.filePaths[0]) return ACK
      await host.run({ type: "set-log-dir", dir: picked.filePaths[0] })
    } else if (cmd.type === "open-external") {
      await openSafe(cmd.url)
      return ACK
    } else if (cmd.type === "open-logs") {
      const folder = host.logFolder()
      if (!folder) return REFUSED
      await shell.openPath(folder)
      return ACK
    } else if (cmd.type === "open-crash-notes") {
      const dir = crashLogDir(app.getPath("userData"))
      mkdirSync(dir, { recursive: true })
      await shell.openPath(dir)
      return ACK
    } else {
      if (cmd.type === "overlays") setOverlaysOpen(cmd.open)
      await host.run(cmd)
      if (cmd.type === "overlay-lock" || cmd.type === "overlay-opacity") applyOverlayChrome()
      if (cmd.type === "reset-overlays") placeDefaultOverlays()
      if (cmd.type === "overlay-lock" || cmd.type === "reset-overlays") paintTray()
    }
    send(true)
    return ACK
  }
  ipcMain.handle("lorekeeper", (event, value: unknown) => {
    const cmd = trusted(event) ? readCommand(value) : null
    if (!cmd || (cmd.type === "select-log" && !host.listsLog(cmd.path))) return REFUSED
    return runCommand(cmd)
  })
  ipcMain.handle(ALERT_FROM_LINE_CHANNEL, (event, line: unknown) =>
    trusted(event) ? runCommand({ type: "stage-alert", rule: stageLineAlert(typeof line === "string" ? line : "") }) : REFUSED)
  void host.start().catch((err) => {
    console.error(err)
  })
  const reviveOverlay = (panel: "dps" | "buffs", current: BrowserWindow) => {
    if (!current.isDestroyed()) return current
    const next = createOverlay(host, panel)
    watchOverlay(next)
    next.webContents.once("did-finish-load", () => send())
    if (panel === "dps") dps = next
    else buffs = next
    return next
  }
  const setOverlaysOpen = (open: boolean) => {
    host.overlays = open
    const nextDps = open ? reviveOverlay("dps", dps) : dps
    const nextBuffs = open ? reviveOverlay("buffs", buffs) : buffs
    for (const win of [nextDps, nextBuffs]) {
      if (win.isDestroyed()) continue
      if (open) {
        if (win.isMinimized()) win.restore()
        win.show()
      } else win.hide()
    }
    paintTray()
  }
  const closeOverlayWindows = () => {
    allowOverlayClose = true
    try {
      closeWindows(liveOverlays())
    } finally {
      allowOverlayClose = false
    }
  }
  const applyOverlayChrome = () => {
    for (const win of liveOverlays()) applyOverlayWindow(win, host)
  }
  const placeDefaultOverlays = () => {
    const placed = defaultOverlayPlacement(connectedDisplays())
    for (const panel of ["dps", "buffs"] as const) {
      const win = panel === "dps" ? dps : buffs
      if (!win.isDestroyed()) win.setBounds(placed[panel])
      host.rememberOverlayBounds(panel, placed[panel])
    }
  }
  const resetOverlayPositions = () => {
    void host.run({ type: "reset-overlays" }).then(() => {
      placeDefaultOverlays()
      paintTray()
    })
  }
  const setOverlayLocked = (locked: boolean) => {
    void host.run({ type: "overlay-lock", locked }).then(() => {
      applyOverlayChrome()
      paintTray()
    })
  }
  if (!host.overlays) setOverlaysOpen(false)
  const trayReady = installTray(host, main, setOverlaysOpen, { lock: setOverlayLocked, reset: resetOverlayPositions })
  flushOnExit = () => host.flushSettings()
  main.on("close", (event) => {
    const plan = planMainClose({ minimizeToTray: host.minimizeToTray, quitting, trayReady })
    if (plan.hide) {
      event.preventDefault()
      main.hide()
      return
    }
    if (plan.closeOverlays) closeOverlayWindows()
  })
  app.on("before-quit", () => {
    quitting = true
    flushPendingOverlayBounds()
    closeOverlayWindows()
    host.flushSettings()
  })
  if (frameBenchSeconds > 0 && benchOut) {
    await loaded(main)
    await loaded(dps)
    await host.whenIdle()
    const logPath = arg("--log")
    if (logPath) {
      await runFrameBench({ host, overlay: dps, seconds: frameBenchSeconds, out: benchOut, logPath })
    }
    app.quit()
    return
  }
  if (preview || shots || laneShots || alertShots || trayShot) {
    await loaded(main)
    await loaded(dps)
    await host.whenIdle()
    await host.whenHistoryIdle()
    await delay(500)
    if (alertShots) await shootAlerts(main, alertShots)
    if (preview) await previewShots(main, preview)
    if (laneShots) {
      try {
        await captureLane(main, laneShots)
      } catch (err) {
        console.error(err)
      }
    }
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
    if (trayShot) {
      dps.hide()
      buffs.hide()
      main.setBounds({ x: 80, y: 40, width: 1100, height: 760 })
      main.show()
      main.focus()
      paintTray()
      trayMenu?.popup({ window: main, x: 280, y: 180 })
      writeFileSync(trayShot, "menu-up\n")
      await delay(15000)
    }
    app.quit()
  }
})

app.on("window-all-closed", () => {
  if (!quitting) app.quit()
})

function showMain(win: BrowserWindow) {
  if (win.isDestroyed()) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

function closeWindows(windows: BrowserWindow[]) {
  for (const win of windows) {
    if (!win.isDestroyed()) win.close()
  }
}

let paintTray = () => {}
let trayMenu: Menu | null = null

/**
 * The update helper waits until this process is gone, then installs.
 * app.quit() can be cancelled when a window hides to the tray, and a detached
 * cmd child keeps a console alive. Drop the tray and windows, then exit.
 */
let flushOnExit: () => void = () => {}

function exitForUpdate() {
  try {
    flushPendingOverlayBounds()
    flushOnExit()
  } catch {
    // A settings write must not keep the installer from starting.
  }
  performUpdateShutdown({
    markQuitting: () => {
      quitting = true
    },
    destroyTray: () => {
      tray = destroyTrayForUpdate(tray)
    },
    destroyWindows: () => {
      destroyWindowsForUpdate(BrowserWindow.getAllWindows())
    },
    releaseSingleInstanceLock: () => {
      app.releaseSingleInstanceLock()
    },
    exit: (code) => {
      app.exit(code)
    }
  })
}

function installTray(
  host: Host,
  main: BrowserWindow,
  setOpen: (open: boolean) => void,
  overlays: { lock: (locked: boolean) => void; reset: () => void }
): boolean {
  try {
    const image = loadTrayImage()
    if (image.isEmpty()) return false
    tray = new Tray(image)
    tray.setToolTip("Lorekeeper")
    paintTray = () => {
      trayMenu = Menu.buildFromTemplate([
        { label: "Show Lorekeeper", click: () => showMain(main) },
        {
          label: "Overlays",
          type: "checkbox",
          checked: host.overlays,
          click: (item) => {
            setOpen(Boolean(item.checked))
            void host.run({ type: "overlays", open: Boolean(item.checked) })
          }
        },
        {
          label: "Lock overlays",
          type: "checkbox",
          checked: host.overlayLocked,
          click: (item) => overlays.lock(Boolean(item.checked))
        },
        { label: "Reset overlay positions", click: () => overlays.reset() },
        { label: "Check for updates", click: () => { void host.run({ type: "check-update" }) } },
        { type: "separator" },
        { label: "Quit Lorekeeper", click: () => app.quit() }
      ])
      if (tray && !tray.isDestroyed()) tray.setContextMenu(trayMenu)
    }
    paintTray()
    tray.on("click", () => showMain(main))
    return true
  } catch (err) {
    console.error(err)
    tray = null
    return false
  }
}

function loadTrayImage() {
  const candidates = [
    path.join(__dirname, "../tray.png"),
    path.join(app.getAppPath(), "assets/tray.png"),
    path.join(__dirname, "../../assets/tray.png")
  ]
  for (const file of candidates) {
    if (!existsSync(file)) continue
    const image = nativeImage.createFromPath(file)
    if (!image.isEmpty()) return image.resize({ width: 22, height: 22 })
  }
  return nativeImage.createEmpty()
}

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
  guardWindow(win)
  win.loadFile(path.join(RENDERER_DIR, "index.html"))
  return win
}

function guardWindow(win: BrowserWindow) {
  win.webContents.on("will-navigate", (event, url) => {
    if (!allowAppNavigation(url, win.webContents.getURL())) event.preventDefault()
  })
  win.webContents.setWindowOpenHandler(() => blockNewWindow())
}

const BOUNDS_DEBOUNCE_MS = 250

function createOverlay(host: Host, panel: OverlayPanel): BrowserWindow {
  const saved = host.overlayBounds[panel]
  const bounds = resolveOverlayBounds(saved, connectedDisplays(), DEFAULT_OVERLAY_BOUNDS[panel])
  const win = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    minWidth: OVERLAY_MIN_WIDTH,
    minHeight: OVERLAY_MIN_HEIGHT,
    frame: false,
    maximizable: false,
    fullscreenable: false,
    minimizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: !host.overlayLocked,
    title: panel === "dps" ? "Lorekeeper DPS" : "Lorekeeper buffs",
    backgroundColor: "#14110e",
    webPreferences: prefs()
  })
  applyOverlayWindow(win, host)
  watchOverlayBounds(win, panel, host)
  if (bounds.x !== saved.x || bounds.y !== saved.y || bounds.width !== saved.width || bounds.height !== saved.height) {
    host.rememberOverlayBounds(panel, bounds)
  }
  guardWindow(win)
  win.loadFile(path.join(RENDERER_DIR, "overlay.html"), { query: { panel } })
  return win
}

function applyOverlayWindow(win: BrowserWindow, host: Host) {
  if (win.isDestroyed()) return
  const chrome = overlayChrome(host.overlayLocked, host.overlayOpacity)
  // Click-through without mouse-event forwarding. On Windows, forwarding
  // installs a WH_MOUSE_LL hook that can lag the game cursor while overlays are locked.
  if (chrome.ignoreMouseEvents) win.setIgnoreMouseEvents(true)
  else win.setIgnoreMouseEvents(false)
  win.setResizable(chrome.resizable)
  win.setOpacity(chrome.opacity)
}

const pendingBoundSaves: Array<() => void> = []

function watchOverlayBounds(win: BrowserWindow, panel: OverlayPanel, host: Host) {
  let timer: ReturnType<typeof setTimeout> | null = null
  const saveNow = () => {
    if (timer) clearTimeout(timer)
    timer = null
    if (win.isDestroyed() || win.isMinimized() || win.isMaximized()) return
    host.rememberOverlayBounds(panel, win.getNormalBounds())
  }
  const schedule = () => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(saveNow, BOUNDS_DEBOUNCE_MS)
  }
  pendingBoundSaves.push(saveNow)
  win.on("move", schedule)
  win.on("moved", schedule)
  win.on("resize", schedule)
  win.on("resized", schedule)
  win.on("close", saveNow)
  win.on("closed", () => {
    if (timer) clearTimeout(timer)
    timer = null
    const index = pendingBoundSaves.indexOf(saveNow)
    if (index >= 0) pendingBoundSaves.splice(index, 1)
  })
}

function flushPendingOverlayBounds() {
  for (const save of [...pendingBoundSaves]) save()
}

function connectedDisplays(): DeskDisplay[] {
  const primaryId = screen.getPrimaryDisplay().id
  return screen.getAllDisplays().map((display) => ({
    primary: display.id === primaryId,
    workArea: {
      x: display.workArea.x,
      y: display.workArea.y,
      width: display.workArea.width,
      height: display.workArea.height
    }
  }))
}

function prefs() {
  return {
    preload: path.join(__dirname, "preload.js"),
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    backgroundThrottling: true,
    spellcheck: false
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

async function captureLane(main: BrowserWindow, dir: string) {
  mkdirSync(dir, { recursive: true })
  for (const theme of ["dark", "light"] as const) {
    await main.webContents.executeJavaScript(`window.__hideTip?.()`)
    await main.webContents.executeJavaScript(`window.lorekeeper.command(${JSON.stringify({ type: "theme", theme })}).then(function () {})`)
    await delay(300)
    await main.webContents.executeJavaScript(`window.__showTab("raids")`)
    await delay(200)
    await main.webContents.executeJavaScript(`document.getElementById("main").scrollTop = 0; var row = document.querySelector("[data-defeated='true']"); if (row) row.scrollIntoView({block:"center"})`)
    await delay(200)
    writeFileSync(path.join(dir, `${theme}-raids.png`), (await main.webContents.capturePage()).toPNG())
    await main.webContents.executeJavaScript(`window.__showEpicPane("sky")`)
    await delay(250)
    await main.webContents.executeJavaScript(`document.getElementById("main").scrollTop = 0; var skyChip = document.querySelector(".chip.reward") || document.querySelector(".chip"); if (skyChip) { skyChip.classList.add("open"); skyChip.scrollIntoView({block:"center"}) }`)
    await delay(150)
    writeFileSync(path.join(dir, `${theme}-sky.png`), (await main.webContents.capturePage()).toPNG())
    await main.webContents.executeJavaScript(`window.__showTab("leveling")`)
    await delay(200)
    await main.webContents.executeJavaScript(`document.getElementById("main").scrollTop = 0`)
    writeFileSync(path.join(dir, `${theme}-leveling.png`), (await main.webContents.capturePage()).toPNG())
    await main.webContents.executeJavaScript(`window.__showTab("loot")`)
    await delay(200)
    await main.webContents.executeJavaScript(`document.getElementById("main").scrollTop = 0`)
    await main.webContents.executeJavaScript(`window.__hoverItem("A Giant Blood Sac")`)
    await delay(300)
    writeFileSync(path.join(dir, `${theme}-item-tooltip.png`), (await main.webContents.capturePage()).toPNG())
    await main.webContents.executeJavaScript(`window.__hideTip?.()`)
    await main.webContents.executeJavaScript(`window.__openSwitcher(true)`)
    await delay(200)
    writeFileSync(path.join(dir, `${theme}-switcher.png`), (await main.webContents.capturePage()).toPNG())
    await main.webContents.executeJavaScript(`window.__openSwitcher(false)`)
  }
}

async function shoot(main: BrowserWindow, dps: BrowserWindow, buffs: BrowserWindow, dir: string) {
  mkdirSync(dir, { recursive: true })
  const tabs = ["meter", "breakdown", "procs", "leveling", "epics", "inventory", "loot", "raids", "alerts", "patches", "settings"]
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
      if (tab === "breakdown") {
        await main.webContents.executeJavaScript(`window.__setBreakdown("fight")`)
        await main.webContents.executeJavaScript(`{ const main = document.getElementById("main"); if (main) main.scrollTop = 0 }`)
        await delay(200)
      }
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

/** A bad link stays in the card. It does not open. */
async function openSafe(url: string) {
  await openExternalLink(url, allowedSiteUrl, (link) => shell.openExternal(link))
}

function allowedSiteUrl(url: string): boolean {
  try {
    const parsed = new URL(url)
    return parsed.protocol === "https:" && ["www.everquestlegends.com", "everquestlegends.com", "eqlwiki.com"].includes(parsed.hostname)
  } catch {
    return false
  }
}

function arg(flag: string): string | null {
  const i = process.argv.indexOf(flag)
  if (i < 0) return null
  const value = process.argv[i + 1]
  if (!value || value.startsWith("--")) return null
  return value
}
