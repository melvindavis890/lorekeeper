/**
 * Opens the built app on a made-up log and checks what unit tests cannot: the sandboxed preload, the
 * content policy, and the IPC guard, in real windows. Run `npm run build` first, then `npm run smoke`.
 */
const { app, BrowserWindow } = require("electron")
const { mkdtempSync, rmSync, writeFileSync } = require("node:fs")
const os = require("node:os")
const path = require("node:path")

const dir = mkdtempSync(path.join(os.tmpdir(), "lk-smoke-"))
const log = path.join(dir, "eqlog_Mira_testserver.txt")
const line = (sec, body) => `[Sat Jan 02 10:00:${String(sec).padStart(2, "0")} 2027] ${body}\r\n`
writeFileSync(log, line(0, "You have entered East Commonlands.") + [1, 3, 5, 7].map((sec) => line(sec, "You slash a rat for 40 points of damage.")).join(""))

process.argv.push("--offline", "1", "--log", log, "--user-data", path.join(dir, "user"))
app.setAppPath(path.join(__dirname, ".."))

const problems = []
/** True while a check breaks the content policy on purpose. */
let probing = false
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail === "" ? "" : ` ${detail}`}`)
  if (!ok) problems.push(name)
}
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function finish() {
  console.log(problems.length ? `${problems.length} failed` : "All smoke checks passed")
  try {
    rmSync(dir, { recursive: true, force: true })
  } catch {
    // Windows can still hold a file here. The temp folder is cleaned by the system.
  }
  app.exit(problems.length ? 1 : 0)
}

setTimeout(() => {
  check("finished in time", false)
  finish()
}, 60_000)

app.on("web-contents-created", (_event, contents) => {
  contents.on("preload-error", (_e, file, err) => check(`preload ${path.basename(file)}`, false, String(err)))
  contents.on("console-message", (...args) => {
    const message = typeof args[2] === "string" ? args[2] : args[0]?.message ?? ""
    if (!probing && /Content Security Policy|Uncaught|Refused to/i.test(message)) check("clean console", false, message)
  })
})

require(path.join(__dirname, "../dist/main/main.js"))

app.whenReady().then(async () => {
  const until = async (test) => {
    for (let i = 0; i < 100; i++) {
      if (await test()) return true
      await wait(200)
    }
    return false
  }
  await until(() => BrowserWindow.getAllWindows().length === 3 && BrowserWindow.getAllWindows().every((win) => !win.webContents.isLoading()))
  const wins = BrowserWindow.getAllWindows()
  const main = wins.find((win) => !win.isAlwaysOnTop())
  const js = (code, win = main) => win.webContents.executeJavaScript(code)
  check("three windows", wins.length === 3)
  check("the log reaches the page", await until(() => js("document.body.textContent.includes('a rat')")))
  for (const win of wins) {
    const prefs = win.webContents.getLastWebPreferences()
    check(`${win.getTitle()} is sandboxed`, prefs.sandbox === true && prefs.contextIsolation === true && prefs.nodeIntegration === false)
    check(`${win.getTitle()} has the bridge and no Node`, await js("typeof window.lorekeeper.command === 'function' && typeof require === 'undefined' && typeof process === 'undefined'", win))
    check(`${win.getTitle()} is styled`, await js("document.styleSheets.length === 1 && document.styleSheets[0].cssRules.length > 100", win))
    probing = true
    check(`${win.getTitle()} blocks inline script`, await js("new Promise((done) => { window.__ran = false; const s = document.createElement('script'); s.textContent = 'window.__ran = true'; document.head.append(s); s.remove(); setTimeout(() => done(!window.__ran), 50) })", win))
    await wait(100)
    probing = false
  }
  const system = await js("window.lorekeeper.system")
  check("system details", Boolean(system.platform && system.version && system.arch && system.electron), JSON.stringify(system))
  check("alert sounds load", await js("new Promise((done) => { const a = new Audio('sounds/chime.wav'); a.oncanplaythrough = () => done(true); a.onerror = () => done(false); a.load() })"))
  const send = (cmd) => js(`window.lorekeeper.command(${JSON.stringify(cmd)})`)
  check("a command is acknowledged", JSON.stringify(await send({ type: "theme", theme: "light" })) === "{\"ok\":true}")
  check("and its page arrives", await until(() => js("document.documentElement.dataset.theme === 'light'")))
  for (const bad of [{ type: "set-log-dir", dir }, { type: "select-log", path: process.execPath }, { type: "theme", theme: 5 }, { type: "nope" }, null, "snapshot"]) {
    check(`refuses ${JSON.stringify(bad)?.slice(0, 40)}`, (await send(bad)).ok === false)
  }
  const tabs = ["meter", "breakdown", "compare", "bows", "drops", "tells", "spawns", "deaths", "epics", "inventory", "alerts", "patches", "settings"]
  for (const tab of tabs) await js(`window.__showTab(${JSON.stringify(tab)})`)
  await js("window.__showTab('breakdown'); window.__setBreakdown('zone')")
  check("Breakdown lists the lines", await until(() => js("document.getElementById('main').textContent.includes('for 40 points')")))
  finish()
}).catch((err) => {
  check("ran", false, String(err?.stack || err))
  finish()
})
