/**
 * Starts a built Lorekeeper.exe on a made-up log and checks it from outside: the pages come up from the
 * packed app, and Windows itself reports the overlays as on top, see-through, and click-through only
 * while locked. Usage: node scripts/smoke-packaged.mjs <exe> [user-data folder] [--old | --upgraded]
 * --old only checks that the pages come up and saves a few settings, for a release that is about to be upgraded.
 * --upgraded checks that the new build, started on the same folder, still has those settings.
 */
import { execFileSync, spawn } from "node:child_process"
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"

const args = process.argv.slice(2)
const old = args.includes("--old")
const upgraded = args.includes("--upgraded")
/** Neither is a default, so finding them again means they were kept. */
const KEPT = { theme: "light", overlayOpacity: 0.65 }
const [exe, givenUser] = args.filter((arg) => !arg.startsWith("--"))
if (!exe) throw new Error("Give the path of the exe to start.")
const dir = mkdtempSync(path.join(os.tmpdir(), "lk-packed-"))
const user = path.resolve(givenUser || path.join(dir, "user"))
const log = path.join(dir, "eqlog_Mira_testserver.txt")
const line = (sec, body) => `[Sat Jan 02 10:00:${String(sec).padStart(2, "0")} 2027] ${body}\r\n`
writeFileSync(log, line(0, "You have entered East Commonlands.") + [1, 3, 5, 7].map((sec) => line(sec, "You slash a rat for 40 points of damage.")).join(""))

const settings = () => {
  try {
    return JSON.parse(readFileSync(path.join(user, "settings.json"), "utf8"))
  } catch {
    return {}
  }
}
const kept = (found) => Object.entries(KEPT).every(([key, value]) => found[key] === value)
const port = 9300 + Math.floor(Math.random() * 500)
const problems = []
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail === "" ? "" : ` ${detail}`}`)
  if (!ok) problems.push(name)
}
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function until(test, ms = 20_000) {
  const end = Date.now() + ms
  do {
    const value = await test()
    if (value) return value
    await wait(250)
  } while (Date.now() < end)
  return null
}

async function pages() {
  try {
    const list = await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(3000) })).json()
    return list.filter((page) => page.type === "page")
  } catch {
    return []
  }
}

/** Runs code in one page over the DevTools protocol. */
function js(page, expression) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(page.webSocketDebuggerUrl)
    const timer = setTimeout(() => done(reject, new Error("The page did not answer.")), 10_000)
    const done = (settle, value) => {
      clearTimeout(timer)
      socket.close()
      settle(value)
    }
    socket.onopen = () => socket.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } }))
    socket.onerror = () => done(reject, new Error("The page closed the connection."))
    socket.onmessage = (event) => {
      const message = JSON.parse(event.data)
      if (message.id !== 1) return
      const failed = message.error || message.result.exceptionDetails
      if (failed) done(reject, new Error(JSON.stringify(failed)))
      else done(resolve, message.result.result.value)
    }
  })
}

const LOOK = `
Add-Type @'
using System; using System.Text; using System.Runtime.InteropServices;
public static class Look {
  delegate bool Each(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] static extern bool EnumWindows(Each cb, IntPtr p);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] static extern bool GetLayeredWindowAttributes(IntPtr h, out uint key, out byte alpha, out uint flags);
  public static void Print() {
    EnumWindows((h, p) => {
      var title = new StringBuilder(200); var kind = new StringBuilder(200);
      GetWindowText(h, title, 200); GetClassName(h, kind, 200);
      if (!kind.ToString().StartsWith("Chrome_WidgetWin") || !IsWindowVisible(h)) return true;
      uint key, flags; byte alpha; if (!GetLayeredWindowAttributes(h, out key, out alpha, out flags)) alpha = 255;
      Console.WriteLine(title + "|" + GetWindowLong(h, -20) + "|" + GetWindowLong(h, -16) + "|" + alpha);
      return true;
    }, IntPtr.Zero);
  }
}
'@
[Look]::Print()`

/** The overlays as Windows sees them. */
function overlays() {
  const text = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", LOOK], { encoding: "utf8" })
  return text.split(/\r?\n/).filter((row) => row.includes("|")).map((row) => {
    const [alpha, style, ex, ...title] = row.split("|").reverse()
    return { title: title.reverse().join("|"), top: (ex & 0x8) !== 0, through: (ex & 0x20) !== 0, layered: (ex & 0x80000) !== 0, resizable: (style & 0x40000) !== 0, alpha: Number(alpha) }
  }).filter((win) => win.top)
}

const started = Date.now()
const child = spawn(exe, ["--offline", "1", "--log", log, "--user-data", user, `--remote-debugging-port=${port}`, ...(process.platform === "linux" ? ["--no-sandbox"] : [])], { stdio: "ignore" })
child.on("error", (err) => check("starts", false, String(err)))
try {
  // The portable exe unpacks itself first.
  const open = await until(async () => {
    const list = await pages()
    return list.length === 3 ? list : null
  }, 120_000)
  check("three windows", Boolean(open), `after ${((Date.now() - started) / 1000).toFixed(1)} s`)
  // A page is listed before it has a body, and a question asked while it is still loading fails.
  const loaded = open && await until(async () => {
    try {
      for (const page of open) if (!await js(page, "document.readyState === 'complete' && Boolean(window.lorekeeper)")) return false
      return true
    } catch {
      return false
    }
  })
  check("the pages load", Boolean(loaded))
  const main = loaded && open.find((page) => !page.url.includes("overlay.html"))
  if (main) {
    check("the log reaches the page", Boolean(await until(() => js(main, "document.body.textContent.includes('a rat')"))))
    const electron = (await js(main, "window.lorekeeper.system ?? null"))?.electron
    const wanted = JSON.parse(readFileSync(new URL("../node_modules/electron/package.json", import.meta.url), "utf8")).version
    check(old ? "runs the released Electron" : "runs the Electron it was built with", old || electron === wanted, electron)
  }
  const send = (cmd) => js(main, `window.lorekeeper.command(${JSON.stringify(cmd)})`)
  if (main && old) {
    await send({ type: "theme", theme: KEPT.theme })
    await send({ type: "overlay-opacity", opacity: KEPT.overlayOpacity })
    check("the settings to keep are saved", Boolean(await until(() => kept(settings()))))
  }
  if (main && !old) {
    if (upgraded) check("the old theme is still on", Boolean(await until(() => js(main, `document.documentElement.dataset.theme === ${JSON.stringify(KEPT.theme)}`))))
    check("a command is acknowledged", (await send({ type: "theme", theme: "dark" }))?.ok === true)
    if (upgraded) {
      // The new build has now written the file itself, so what it did not load would be gone.
      const written = await until(() => (settings().theme === "dark" ? settings() : null))
      check("the other old settings survive its first save", written?.overlayOpacity === KEPT.overlayOpacity, `opacity ${written?.overlayOpacity}`)
    }
    if (process.platform === "win32") {
      for (const locked of [true, false, true]) {
        await send({ type: "overlay-lock", locked })
        await send({ type: "overlay-opacity", opacity: locked ? 0.6 : 0.8 })
        const alpha = Math.round(255 * (locked ? 0.6 : 0.8))
        let seen = []
        const good = await until(() => {
          seen = overlays()
          return seen.length === 2 && seen.every((win) => win.layered && win.through === locked && win.resizable === !locked && Math.abs(win.alpha - alpha) <= 1)
        }, 15_000)
        check(`overlays ${locked ? "locked: on top, see-through, click-through" : "unlocked: on top, see-through, take the mouse"}`, Boolean(good), good ? "" : JSON.stringify(seen))
      }
    }
  }
} catch (err) {
  check("ran", false, String(err?.stack || err))
} finally {
  // The portable exe is a launcher, so end everything it started.
  if (process.platform === "win32") {
    try {
      execFileSync("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" })
    } catch {
      check("still running at the end", false)
    }
  } else child.kill()
}
console.log(problems.length ? `${problems.length} failed` : "All packaged checks passed")
process.exit(problems.length ? 1 : 0)
