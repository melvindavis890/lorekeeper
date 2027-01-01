/**
 * Dev-only preview of Combat > Procs. Writes a synthetic log, opens the real
 * renderer, and saves screenshots. Not used by the packaged app.
 */
const { app, BrowserWindow } = require("electron")
const { mkdirSync, mkdtempSync, writeFileSync } = require("node:fs")
const os = require("node:os")
const path = require("node:path")

const outDir = process.argv.includes("--out")
  ? process.argv[process.argv.indexOf("--out") + 1]
  : "/opt/cursor/artifacts"
mkdirSync(outDir, { recursive: true })

const dir = mkdtempSync(path.join(os.tmpdir(), "lk-proc-preview-"))
const log = path.join(dir, "eqlog_Tamsin_preview.txt")
const stamp = (min, sec) => `[Fri Jan 01 ${String(10 + Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}:${String(sec).padStart(2, "0")} 2027]`
const line = (min, sec, body) => `${stamp(min, sec)} ${body}\n`

function fight(min, mob, hits) {
  const rows = []
  let sec = 0
  rows.push(line(min, sec, `You slash ${mob} for 38 points of damage.`))
  for (const hit of hits) {
    sec++
    rows.push(line(min, sec, `You slash ${mob} for ${40 + (sec % 7)} points of damage.`))
    if (hit.heal) rows.push(line(min, sec, `You healed Tamsin for ${hit.amount} hit points by ${hit.name}.`))
    else rows.push(line(min, sec, `You hit ${mob} for ${hit.amount} points of magic damage by ${hit.name}.`))
  }
  sec++
  rows.push(line(min, sec++, `You have slain ${mob}!`))
  return rows.join("")
}

const logText = [
  line(0, 0, "You have entered East Commonlands."),
  line(0, 1, "You begin casting Vampiric Embrace VIII."),
  line(0, 2, "You begin casting Call of Sky."),
  fight(0, "a clay guardian", [
    { name: "Earthquake", amount: 62 },
    { name: "Vampiric Embrace IV", amount: 41 },
    { name: "Call of Sky Strike", amount: 35 },
    { name: "Made Up Spark", amount: 18 }
  ]),
  line(1, 0, "You assume a Weapon Affinity stance."),
  fight(2, "a dune stalker", [
    { name: "Earthquake", amount: 70 },
    { name: "Vampiric Embrace IV", amount: 44 },
    { name: "Call of Sky Strike", amount: 35 }
  ]),
  line(3, 0, "You assume a Balanced stance."),
  line(4, 0, "You have entered Karnor's Castle - Solo 4 (Refined)."),
  fight(4, "a castle sentry", [
    { name: "Earthquake", amount: 51 },
    { name: "Vampiric Embrace V", amount: 22 },
    { name: "Call of Sky Strike", amount: 35 }
  ]),
  line(5, 0, "You shoot an embalmed champion for 30 points of damage."),
  fight(6, "an embalmed champion", [
    { name: "Vampiric Embrace IV", amount: 19 },
    { name: "Call of Sky Strike", amount: 35 },
    { name: "Made Up Spark", amount: 12 }
  ])
].join("")
writeFileSync(log, logText)

process.argv.push("--offline", "1", "--log", log, "--user-data", path.join(dir, "user"), "--no-sandbox")
app.setAppPath(path.join(__dirname, ".."))
require(path.join(__dirname, "../dist/main/main.js"))

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

app.whenReady().then(async () => {
  const until = async (test) => {
    for (let i = 0; i < 80; i++) {
      if (await test()) return true
      await wait(200)
    }
    return false
  }
  await until(() => BrowserWindow.getAllWindows().some((win) => !win.isAlwaysOnTop() && !win.webContents.isLoading()))
  const main = BrowserWindow.getAllWindows().find((win) => !win.isAlwaysOnTop())
  if (!main) {
    console.error("main window missing")
    app.exit(1)
    return
  }
  main.setBounds({ x: 40, y: 20, width: 1360, height: 860 })
  const js = (code) => main.webContents.executeJavaScript(code)
  await until(() => js("Boolean(document.getElementById('nav-combat'))"))
  await js(`window.lorekeeper.command(${JSON.stringify({ type: "theme", theme: "dark" })})`)
  await wait(300)
  await js(`window.__showTab("procs")`)
  await wait(400)

  const shot = async (name) => {
    await js(`{ const main = document.getElementById("main"); if (main) main.scrollTop = 0 }`)
    await wait(200)
    const image = await main.webContents.capturePage()
    writeFileSync(path.join(outDir, name), image.toPNG())
    console.log("wrote", name)
  }

  await js(`window.__setProcScope("fight")`)
  await wait(250)
  await shot("proc_window_current_fight.png")

  await js(`window.__setProcScope("zone")`)
  await wait(250)
  await shot("proc_window_zone.png")

  await js(`window.__setProcScope("session")`)
  await wait(250)
  console.log("affinity text", await js(`document.getElementById("proc-affinity")?.innerText || ""`))
  await shot("proc_window_session.png")
  await js(`(() => { const row = document.querySelector("[data-proc='you:Vampiric Embrace']"); if (row) { row.open = true; row.dispatchEvent(new Event("toggle")); row.scrollIntoView({ block: "start" }); const main = document.getElementById("main"); if (main) main.scrollTop += 180; } })()`)
  await wait(250)
  console.log("ve detail", await js(`document.querySelector("[data-proc='you:Vampiric Embrace']")?.innerText || ""`))
  const image = await (BrowserWindow.getAllWindows().find((win) => !win.isAlwaysOnTop())).webContents.capturePage()
  writeFileSync(path.join(outDir, "proc_window_vampiric_embrace.png"), image.toPNG())
  console.log("wrote proc_window_vampiric_embrace.png")

  await js(`window.__setProcScope("fight")`)
  await wait(200)
  const clip = await js(`(() => {
    const bar = document.querySelector(".proc-scope")
    if (!bar) return null
    const box = bar.getBoundingClientRect()
    return { x: Math.max(0, Math.floor(box.x) - 12), y: Math.max(0, Math.floor(box.y) - 12), width: Math.ceil(box.width) + 24, height: Math.ceil(box.height) + 24 }
  })()`)
  if (clip) {
    const close = await main.webContents.capturePage(clip)
    writeFileSync(path.join(outDir, "proc_window_toggle_reset.png"), close.toPNG())
    console.log("wrote proc_window_toggle_reset.png", clip)
  }

  const summary = await js(`(() => {
    const text = document.getElementById("main")?.innerText || ""
    return {
      reset: document.getElementById("proc-reset")?.textContent || "",
      pressed: [...document.querySelectorAll(".proc-scope [aria-pressed='true']")].map((n) => n.textContent),
      hasEmber: text.includes("Ember Lash"),
      snippet: text.slice(0, 500)
    }
  })()`)
  console.log(JSON.stringify(summary, null, 2))
  app.exit(0)
})
