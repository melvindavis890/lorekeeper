import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { Host } from "../src/main/host"
import { beforeText, DeathRecorder, deathText, entryText } from "../src/shared/deaths"
import { parseLine } from "../src/shared/parse"
import { parseTimestamp } from "../src/shared/text"

const ROOT = path.join(__dirname, "..")
const LOG = readFileSync(path.join(ROOT, "fixtures", "death-recap.log"), "utf8")

function record(text: string, character = "Rahh", fades = new Map<string, string[]>()) {
  const recorder = new DeathRecorder(character, fades)
  for (const line of text.split(/\r?\n/).filter(Boolean)) {
    const [, stamp, body] = /^\[(.+?)\] (.*)$/.exec(line)!
    recorder.note(parseLine(line), body, parseTimestamp(stamp), "Sebilis")
  }
  return recorder
}
const at = (second: number, body: string) => `[Mon Dec 21 20:${String(Math.floor(second / 60)).padStart(2, "0")}:${String(second % 60).padStart(2, "0")} 2026] ${body}`
const only = (...rows: [number, string][]) => record(rows.map(([second, body]) => at(second, body)).join("\n")).view(null)

describe("the seconds before a death", () => {
  const view = record(LOG).view(null)
  const boss = record(LOG).view(view.list[1].id).selected!

  it("keeps the last 15 seconds of what happened to you, in order", () => {
    expect(boss.entries.map((row) => [beforeText(row, boss), row.kind, row.source, entryText(row), row.amount])).toEqual([
      ["-11s", "damage", "Trakanon", "Slash", 310],
      ["-9s", "heal", "Healbot", "Superior Healing", 250],
      ["-7s", "damage", "Trakanon", "Trakanon's Touch (spell)", 600],
      ["-5s", "damage", "Trakanon", "Poison Breath (over time)", 120],
      ["-4s", "fade", "", "Spirit of Wolf wore off", 0],
      ["-3s", "resist", "Trakanon", "Resisted Stun Breath", 0],
      ["-2s", "absorb", "a froglok guard", "Thorns absorbed", 0],
      ["0s", "damage", "Trakanon", "Slash (critical)", 512],
      ["0s", "damage", "A froglok guard", "Slash", 12]
    ])
    expect(boss).toMatchObject({ killer: "Trakanon", zone: "Sebilis", damage: 1554, healing: 250, avoided: 1 })
    expect(boss.sources[0]).toEqual({ name: "Trakanon", damage: 1542, hits: 4 })
  })

  it("reads a CRLF log the same as LF", () => {
    const lf = LOG.replace(/\r\n/g, "\n")
    expect(record(lf.replace(/\n/g, "\r\n")).view(null)).toEqual(record(lf).view(null))
  })

  it("marks the killer's last hit, not a later scratch from someone else", () => {
    expect(boss.entries.filter((row) => row.fatal).map((row) => row.amount)).toEqual([512])
  })

  it("counts one death for two lines, and starts clean for the next", () => {
    expect(view.list).toHaveLength(2)
    expect(view.selected).toMatchObject({ killer: null, damage: 700, entries: [{ source: "", fatal: true, lane: "environment" }] })
  })

  it("marks nothing when no hit is close enough", () => {
    expect(only([10, "A rat bites YOU for 3 points of damage."], [20, "You have been slain by a rat!"]).selected!.entries[0].fatal).toBe(false)
    expect(only([20, "You have been slain by a rat!"]).selected).toMatchObject({ killer: "a rat", entries: [] })
  })

  it("knows you by name, and leaves other deaths alone", () => {
    expect(only([5, "Trakanon hits Rahh for 5 points of damage."], [6, "Rahh has been slain by Trakanon!"]).selected).toMatchObject({ killer: "Trakanon", damage: 5 })
    expect(only([6, "Tankbot has been slain by Trakanon!"], [7, "You have slain a rat!"], [8, "Bob tells the group, 'You have been slain by lag!'"], [9, "A gnoll healed itself for 50 hit points by Minor Healing."]).list).toEqual([])
  })

  it("does not blame you for damage nobody owns", () => {
    const { entries } = only([5, "You have taken 9 damage by Poison."], [6, "You have been slain!"]).selected!
    expect(entries[0]).toMatchObject({ source: "", what: "Poison", fatal: true })
  })

  it("lists a buff once when both of its lines are logged", () => {
    const fades = new Map([["the spirit of wolf leaves you", ["Spirit of Wolf"]]])
    const text = [at(1, "The spirit of wolf leaves you."), at(1, "Your Spirit of Wolf spell has worn off."), at(3, "You have been slain by a rat!")].join("\n")
    expect(record(text, "Rahh", fades).view(null).selected!.entries).toHaveLength(1)
  })

  it("stays bounded in a long fight", () => {
    const rows: [number, string][] = Array.from({ length: 9000 }, (_, i) => [Math.floor(i / 60), "A rat bites YOU for 1 points of damage."])
    const { selected } = only(...rows, [150, "You have been slain by a rat!"])
    expect(selected!.entries.length).toBeLessThanOrEqual(400)
    expect(selected!.entries.at(-1)!.fatal).toBe(true)
  })
})

describe("the Discord copy", () => {
  it("is one code block that keeps the fatal hit", () => {
    const rows: [number, string][] = Array.from({ length: 200 }, (_, i) => [100 + Math.floor(i / 20), `Trakanon hit you for ${100 + i} points of poison damage by Poison \`\`\`Breath.`])
    const text = deathText(only(...rows, [110, "You have been slain by Trakanon!"]).selected!)
    expect(text.length).toBeLessThanOrEqual(2000)
    expect(text.match(/```/g)).toHaveLength(2)
    expect(text).toContain("Rahh was killed by Trakanon")
    expect(text).toMatch(/earlier lines/)
    expect(text).toMatch(/-299 .*<< fatal/)
  })

  it("reads well for a short one", () => {
    expect(deathText(only([18, "A rat bites YOU for 3 points of damage."], [20, "You have been slain by a rat!"]).selected!)).toMatch(/Last 15s: 3 damage taken, 0 healed\n\n>  -2s  -3  A rat: Bite {2}<< fatal\n```$/)
    expect(deathText(only([20, "You have been slain by a rat!"]).selected!)).toContain("Nothing in the log before it.")
  })
})

describe("the host", () => {
  const close: (() => void)[] = []
  afterEach(() => { for (const fn of close.splice(0)) fn() })

  it("shows deaths from the log, follows the newest, and keeps the one you pick", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "chron-death-"))
    mkdirSync(path.join(dir, "Logs"))
    const log = path.join(dir, "Logs", "eqlog_Rahh_freeport.txt")
    writeFileSync(log, LOG)
    const host = new Host({ userData: path.join(dir, "data"), dataDir: path.join(ROOT, "data"), logPath: log, network: false })
    close.push(() => { host.close(); rmSync(dir, { recursive: true, force: true }) })
    await host.start()
    await host.whenIdle()
    const { deaths } = host.snapshot()
    expect(deaths.list.map((row) => row.killer)).toEqual([null, "Trakanon"])
    expect(deaths.selected).toMatchObject({ killer: null, character: "Rahh" })
    expect(deaths.list[1].zone).toContain("Sebilis")
    const picked = await host.command({ type: "select-death", id: deaths.list[1].id })
    expect(picked.deaths.selected?.killer).toBe("Trakanon")
    appendFileSync(log, `${at(1200, "A rat bites YOU for 3 points of damage.")}\n${at(1201, "You have been slain by a rat!")}\n`)
    await expect.poll(() => host.snapshot().deaths.list.length, { timeout: 8000 }).toBe(3)
    expect(host.snapshot().deaths.selected?.killer).toBe("Trakanon")
    expect((await host.command({ type: "select-death", id: null })).deaths.selected?.killer).toBe("a rat")
  })
})

it("puts older deaths before newer ones", () => {
  const newer = record(at(100, "You have been slain by a rat!"))
  newer.absorb(record(at(10, "You have been slain by a bat!")))
  expect(newer.view(null).list.map((row) => row.killer)).toEqual(["a rat", "a bat"])
})
