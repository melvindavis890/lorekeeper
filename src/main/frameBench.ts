import { appendFileSync, writeFileSync } from "node:fs"
import { performance } from "node:perf_hooks"
import type { BrowserWindow } from "electron"
import type { Host } from "./host"

const FRAME_PROBE = `
window.__lkFrames = []
let last = performance.now()
function tick(now) {
  window.__lkFrames.push(now - last)
  last = now
  if (window.__lkFrames.length > 4000) window.__lkFrames.splice(0, window.__lkFrames.length - 4000)
  requestAnimationFrame(tick)
}
requestAnimationFrame(tick)
`

/**
 * Append raid-paced lines and record overlay frame time plus how long a
 * marker takes to reach a published snapshot. This does not talk to a game.
 */
export async function runFrameBench(opts: {
  host: Host
  overlay: BrowserWindow
  seconds: number
  out: string
  logPath: string
  rate?: number
}) {
  const rate = opts.rate ?? 2000
  const perTick = Math.max(1, Math.round(rate / 20))
  await opts.overlay.webContents.executeJavaScript(FRAME_PROBE)
  const latencies: number[] = []
  let pending: { token: string; at: number } | null = null
  const previous = opts.host.onChange
  opts.host.onChange = () => {
    previous?.()
    if (!pending) return
    const lines = opts.host.snapshot().meter.lines
    if (lines.some((line) => line.raw.includes(pending!.token))) {
      latencies.push(performance.now() - pending.at)
      pending = null
    }
  }
  let maxLag = 0
  let lastTick = Date.now()
  const lagTimer = setInterval(() => {
    const now = Date.now()
    maxLag = Math.max(maxLag, now - lastTick - 50)
    lastTick = now
  }, 50)
  const cpu0 = process.cpuUsage()
  const t0 = performance.now()
  let i = 0
  let marker = 0
  const deadline = t0 + opts.seconds * 1000
  while (performance.now() < deadline) {
    const tickStart = performance.now()
    let block = ""
    for (let n = 0; n < perTick; n++) {
      i++
      const mob = i % 5 === 0 ? "a goblin" : "a moss snake"
      block += `[Wed Dec 16 12:00:01 2026] You slash ${mob} for ${10 + (i % 30)} points of damage.\n`
    }
    if (!pending) {
      marker++
      const token = `markerworm${marker}`
      block += `[Wed Dec 16 12:00:01 2026] You slash ${token} for 17 points of damage.\n`
      pending = { token, at: performance.now() }
    }
    appendFileSync(opts.logPath, block)
    const wait = 50 - (performance.now() - tickStart)
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait))
  }
  const cpu = process.cpuUsage(cpu0)
  const elapsedMs = performance.now() - t0
  clearInterval(lagTimer)
  opts.host.onChange = previous
  const frames = (await opts.overlay.webContents.executeJavaScript("window.__lkFrames || []")) as number[]
  frames.sort((a, b) => a - b)
  latencies.sort((a, b) => a - b)
  const pick = (rows: number[], p: number) => (rows.length ? Math.round(rows[Math.min(rows.length - 1, Math.floor(p * (rows.length - 1)))] * 10) / 10 : null)
  const report = {
    seconds: Math.round(elapsedMs / 10) / 100,
    lines: i,
    cpuPercentOneCore: Math.round(((cpu.user + cpu.system) / 1000 / elapsedMs) * 1000) / 10,
    eventLoopLagMs: maxLag,
    latencyMs: { n: latencies.length, p50: pick(latencies, 0.5), p95: pick(latencies, 0.95), max: pick(latencies, 1) },
    frameMs: {
      n: frames.length,
      p50: pick(frames, 0.5),
      p95: pick(frames, 0.95),
      max: pick(frames, 1),
      over32: frames.filter((ms) => ms > 32).length
    }
  }
  writeFileSync(opts.out, JSON.stringify(report, null, 2))
  return report
}
