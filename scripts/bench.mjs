/**
 * Lorekeeper performance bench. Synthetic logs stay in /tmp.
 *
 *   node --expose-gc scripts/bench.mjs --out /tmp/lk-bench-before.json --tail-seconds 60
 *
 * --dist points at a compiled tree (default ./dist). The 1 GB log is reused
 * when --log already exists and is large enough.
 */
import { appendFileSync, mkdirSync, statSync, writeFileSync } from "node:fs"
import { open, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { performance } from "node:perf_hooks"
import { pathToFileURL } from "node:url"

const args = process.argv.slice(2)

function opt(name, fallback) {
  const i = args.indexOf(name)
  if (i < 0) return fallback
  return args[i + 1] ?? fallback
}

const dist = path.resolve(opt("--dist", "dist"))
const outFile = path.resolve(opt("--out", "/tmp/lk-bench.json"))
const logFile = path.resolve(opt("--log", "/tmp/lk-bench-1gb.txt"))
const targetBytes = Number(opt("--bytes", String(1024 * 1024 * 1024)))
const tailSeconds = Number(opt("--tail-seconds", "60"))
const tailRate = Number(opt("--tail-rate", "2000"))
const dataDir = path.resolve(opt("--data", "data"))

const { parseLine } = await import(pathToFileURL(path.join(dist, "shared/parse.js")).href)
const { Host } = await import(pathToFileURL(path.join(dist, "main/host.js")).href)

const MOBS = ["a moss snake", "a giant rat", "a decaying skeleton", "a goblin", "a wolf"]
const SHAPES = [
  (i) => `You slash ${MOBS[i % MOBS.length]} for ${10 + (i % 40)} points of damage.`,
  (i) => `You slash ${MOBS[i % MOBS.length]} for ${5 + (i % 15)} points of damage. (Critical)`,
  (i) => `You try to slash ${MOBS[i % MOBS.length]}, but ${MOBS[i % MOBS.length]} dodges!`,
  (i) => `You hit ${MOBS[i % MOBS.length]} for ${8 + (i % 20)} points of fire damage by Burst of Flame.`,
  (i) => `${MOBS[i % MOBS.length]} resisted your Burst of Flame!`,
  (i) => `You have entered West Karana.`,
  (i) => `someone told you, 'ready ${i}'.`,
  (i) => `this line is not a combat event ${i}`
]

function bodyAt(i) {
  return SHAPES[i % SHAPES.length](i)
}

function stamped(i, body = bodyAt(i)) {
  return `[Wed Dec 16 12:00:01 2026] ${body}\n`
}

function gc() {
  if (typeof global.gc === "function") global.gc()
}

function mem() {
  const m = process.memoryUsage()
  return {
    rss: m.rss,
    heapUsed: m.heapUsed,
    heapTotal: m.heapTotal,
    external: m.external
  }
}

function mb(n) {
  return Math.round((n / (1024 * 1024)) * 10) / 10
}

async function ensureLog() {
  let size = 0
  try {
    size = statSync(logFile).size
  } catch {
    size = 0
  }
  if (size >= targetBytes) {
    console.log(`log reuse ${logFile} ${mb(size)} MB`)
    return size
  }
  console.log(`writing ${mb(targetBytes)} MB to ${logFile}`)
  mkdirSync(path.dirname(logFile), { recursive: true })
  const fh = await open(logFile, "w")
  const t0 = performance.now()
  let written = 0
  let i = 0
  const parts = []
  let bufBytes = 0
  while (written < targetBytes) {
    const line = stamped(i)
    parts.push(line)
    bufBytes += line.length
    i++
    if (bufBytes >= 1024 * 1024) {
      const chunk = parts.join("")
      await fh.write(chunk)
      written += Buffer.byteLength(chunk)
      parts.length = 0
      bufBytes = 0
      if (i % 500000 === 0) console.log(`  wrote ${mb(written)} MB, ${i} lines`)
    }
  }
  if (parts.length) {
    const chunk = parts.join("")
    await fh.write(chunk)
    written += Buffer.byteLength(chunk)
  }
  await fh.close()
  console.log(`wrote ${i} lines, ${mb(written)} MB in ${((performance.now() - t0) / 1000).toFixed(1)}s`)
  return written
}

async function parseThroughput(file, bytes) {
  console.log("parse throughput")
  const fh = await open(file, "r")
  let pending = ""
  let pos = 0
  let lines = 0
  let hits = 0
  const t0 = performance.now()
  const chunk = 2 * 1024 * 1024
  while (pos < bytes) {
    const n = Math.min(chunk, bytes - pos)
    const buf = Buffer.allocUnsafe(n)
    const read = await fh.read(buf, 0, n, pos)
    if (!read.bytesRead) break
    pos += read.bytesRead
    const text = pending + buf.subarray(0, read.bytesRead).toString("utf8")
    const parts = text.split(/\r?\n/)
    pending = parts.pop() ?? ""
    for (const line of parts) {
      lines++
      const ev = parseLine(line)
      if (ev && ev.kind === "damage") hits++
    }
  }
  if (pending) {
    lines++
    const ev = parseLine(pending)
    if (ev && ev.kind === "damage") hits++
  }
  await fh.close()
  const seconds = (performance.now() - t0) / 1000
  const result = {
    lines,
    damageEvents: hits,
    seconds: round(seconds),
    linesPerSec: Math.round(lines / seconds)
  }
  console.log(`  ${result.linesPerSec} lines/s (${result.lines} lines in ${result.seconds}s)`)
  return result
}

function round(n) {
  return Math.round(n * 1000) / 1000
}

async function eventLoopLag(work) {
  let maxLag = 0
  let last = Date.now()
  const timer = setInterval(() => {
    const now = Date.now()
    maxLag = Math.max(maxLag, now - last - 15)
    last = now
  }, 15)
  const t0 = performance.now()
  const value = await work()
  const elapsedMs = performance.now() - t0
  await new Promise((resolve) => setTimeout(resolve, 40))
  clearInterval(timer)
  return { elapsedMs: Math.round(elapsedMs), maxLagMs: maxLag, value }
}

async function itemAndInventory() {
  console.log("item file and inventory watcher")
  const dir = path.join(os.tmpdir(), `lk-bench-side-${process.pid}`)
  mkdirSync(dir, { recursive: true })
  const user = path.join(dir, "user")
  mkdirSync(user, { recursive: true })
  const log = path.join(dir, "eqlog_Rahh_freeport.txt")
  writeFileSync(log, stamped(0, "You have entered West Karana."))
  const row = "Chest\tA Giant Blood Sac\t1001\t1\n"
  const inv = path.join(dir, "Rahh_freeport-Inventory.txt")
  writeFileSync(inv, row.repeat(200))
  const host = new Host({ userData: user, dataDir, logPath: log, inventoryPath: inv, network: false, maxRead: 1024 * 1024 })
  await host.start()
  await host.whenIdle()
  const item = await eventLoopLag(() => host.command({ type: "lookup-item", name: "A Giant Blood Sac" }))
  const big = row.repeat(Math.ceil((5 * 1024 * 1024) / row.length))
  const watch = await eventLoopLag(async () => {
    await writeFile(inv, big)
    const deadline = Date.now() + 8000
    while (Date.now() < deadline) {
      const snap = host.snapshot()
      if ((snap.inventoryCount || 0) > 1000) return snap.inventoryCount
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    return host.snapshot().inventoryCount ?? null
  })
  host.close()
  console.log(`  item lookup ${item.elapsedMs} ms, loop lag ${item.maxLagMs} ms`)
  console.log(`  inventory rewrite lag ${watch.maxLagMs} ms`)
  return {
    itemLookupMs: item.elapsedMs,
    itemLoopLagMs: item.maxLagMs,
    inventoryRewriteLagMs: watch.maxLagMs,
    inventoryRewriteMs: watch.elapsedMs,
    inventoryCount: watch.value,
    itemName: item.value?.itemNote?.name ?? null
  }
}

async function hostHistory(file) {
  console.log("host tail and history")
  const dir = path.join(os.tmpdir(), `lk-bench-host-${process.pid}`)
  const user = path.join(dir, "user")
  mkdirSync(user, { recursive: true })
  gc()
  const before = mem()
  const samples = []
  const timer = setInterval(() => samples.push(mem()), 250)
  const host = new Host({
    userData: user,
    dataDir,
    logPath: file,
    network: false
  })
  const t0 = performance.now()
  await host.start()
  const firstMeterMs = performance.now() - t0
  const early = host.snapshot()
  console.log(`  first meter ${Math.round(firstMeterMs)} ms, damage ${early.meter?.damage}`)
  await host.whenHistoryIdle()
  const historyMs = performance.now() - t0 - firstMeterMs
  const snap = host.snapshot()
  console.log(`  history ${Math.round(historyMs)} ms, damage ${snap.meter?.damage}`)
  clearInterval(timer)
  const peak = samples.reduce((m, row) => (row.rss > m.rss ? row : m), before)
  gc()
  await new Promise((resolve) => setTimeout(resolve, 200))
  gc()
  const steady = mem()
  const fights = snap.fightCount
  host.close()
  return {
    firstMeterMs: Math.round(firstMeterMs),
    historyMs: Math.round(historyMs),
    tailDamage: early.meter?.damage ?? null,
    damage: snap.meter?.damage ?? null,
    rssBeforeMB: mb(before.rss),
    rssPeakMB: mb(peak.rss),
    rssSteadyMB: mb(steady.rss),
    heapSteadyMB: mb(steady.heapUsed),
    fightCount: fights
  }
}

async function liveTail() {
  console.log(`live tail ${tailRate}/s for ${tailSeconds}s`)
  const dir = path.join(os.tmpdir(), `lk-bench-tail-${process.pid}`)
  const user = path.join(dir, "user")
  mkdirSync(user, { recursive: true })
  const log = path.join(dir, "eqlog_Rahh_freeport.txt")
  writeFileSync(log, stamped(0, "You have entered West Karana."))
  const host = new Host({ userData: user, dataDir, logPath: log, network: false, maxRead: 8 * 1024 * 1024 })
  await host.start()
  await host.whenIdle()
  let ui = host.snapshot()
  host.onChange = () => {
    ui = host.snapshot()
  }
  const latencies = []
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
  let pending = null
  const deadline = t0 + tailSeconds * 1000
  const perTick = Math.max(1, Math.round(tailRate / 20))
  while (performance.now() < deadline) {
    const tickStart = performance.now()
    let block = ""
    for (let n = 0; n < perTick; n++) {
      i++
      block += stamped(i)
    }
    if (!pending && marker < tailSeconds) {
      marker++
      const token = `markerworm${marker}`
      block += stamped(i, `You slash ${token} for 17 points of damage.`)
      pending = { token, at: performance.now() }
    }
    appendFileSync(log, block)
    if (pending) {
      const lines = ui.meter?.lines || []
      if (lines.some((line) => String(line.raw || "").includes(pending.token))) {
        latencies.push(performance.now() - pending.at)
        pending = null
      }
    }
    const spent = performance.now() - tickStart
    const wait = 50 - spent
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait))
  }
  if (pending) latencies.push(performance.now() - pending.at)
  const cpu = process.cpuUsage(cpu0)
  const elapsedMs = performance.now() - t0
  clearInterval(lagTimer)
  const cpuPct = ((cpu.user + cpu.system) / 1000 / elapsedMs) * 100
  latencies.sort((a, b) => a - b)
  const pick = (p) => (latencies.length ? Math.round(latencies[Math.min(latencies.length - 1, Math.floor(p * (latencies.length - 1)))]) : null)
  host.close()
  const result = {
    seconds: round(elapsedMs / 1000),
    lines: i,
    rate: tailRate,
    cpuPercentOneCore: Math.round(cpuPct * 10) / 10,
    eventLoopLagMs: maxLag,
    latencyMs: { n: latencies.length, p50: pick(0.5), p95: pick(0.95), max: pick(1) }
  }
  console.log(`  cpu ${result.cpuPercentOneCore}% lag ${result.eventLoopLagMs} ms latency p50 ${result.latencyMs.p50} p95 ${result.latencyMs.p95}`)
  return result
}

function linesWritten(result) {
  return result
}

const report = {
  at: new Date().toISOString(),
  dist,
  logFile,
  targetBytes,
  tailSeconds,
  loadavg: os.loadavg()
}

try {
  const size = await ensureLog()
  report.logBytes = size
  report.parse = await parseThroughput(logFile, Math.min(size, targetBytes))
  report.side = await itemAndInventory()
  report.host = await hostHistory(logFile)
  report.tail = tailSeconds > 0 ? await liveTail() : null
} catch (err) {
  report.error = err instanceof Error ? err.stack || err.message : String(err)
  console.error(report.error)
}
writeFileSync(outFile, JSON.stringify(report, null, 2))
console.log(`wrote ${outFile}`)
if (report.error) process.exit(1)
