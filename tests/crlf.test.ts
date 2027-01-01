import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { Host } from "../src/main/host"
import { EPIC_CLASS_REGISTRY, guideFromWikiSources } from "../src/shared/epicWiki"
import { parseWikiChecklist } from "../src/shared/epics"
import { parseInventory, parseSpellbook } from "../src/shared/inventory"
import { parseLog } from "../src/shared/parse"
import { excerptsFromWiki } from "../src/shared/patchNotes"

const ROOT = path.join(__dirname, "..")
const FIXTURES = path.join(ROOT, "fixtures")
const WIKI = path.join(ROOT, "data", "epic-wiki")
// Git on Windows may check these files out as LF or CRLF, so build both forms here.
const lf = (text: string) => text.replace(/\r\n/g, "\n")
const crlf = (text: string) => lf(text).replace(/\n/g, "\r\n")
const read = (dir: string, name: string) => readFileSync(path.join(dir, name), "utf8")
const named = (dir: string, end: string) => readdirSync(dir).filter((name) => name.endsWith(end))

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name)
    if (entry.isDirectory()) return sources(file)
    return /\.(ts|cjs|mjs|js)$/.test(entry.name) ? [file] : []
  })
}

async function replay(text: string) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "chron-crlf-"))
  const log = path.join(dir, "eqlog_Rahh_freeport.txt")
  const userData = path.join(dir, "user")
  mkdirSync(userData)
  writeFileSync(log, text)
  const host = new Host({ userData, dataDir: path.join(ROOT, "data"), logPath: log, network: false })
  try {
    await host.start()
    await host.whenIdle()
    const { deaths, meter } = host.snapshot()
    return { deaths, damage: meter.damage }
  } finally {
    host.close()
    rmSync(dir, { recursive: true, force: true })
  }
}

describe("CRLF files", () => {
  it.each(named(FIXTURES, ".log"))("parses %s the same as LF", (name) => {
    const text = read(FIXTURES, name)
    const events = parseLog(crlf(text))
    expect(events.length).toBeGreaterThan(0)
    expect(events).toEqual(parseLog(lf(text)))
    expect(JSON.stringify(events)).not.toContain("\\r")
  })

  it.each(named(FIXTURES, ".txt"))("reads the inventory export %s the same as LF", (name) => {
    const text = read(FIXTURES, name)
    const { items } = parseInventory(crlf(text))
    expect(items.length).toBeGreaterThan(0)
    expect(items).toEqual(parseInventory(lf(text)).items)
  })

  it("parses stance and zone lines the same with CRLF", () => {
    const text = [
      "[Fri Jan 01 10:00:00 2027] You have entered East Commonlands.",
      "[Fri Jan 01 10:00:01 2027] You assume a Weapon Affinity stance.",
      "[Fri Jan 01 10:00:02 2027] You have entered Karnor's Castle - Solo 4 (Refined)."
    ].join("\n") + "\n"
    expect(parseLog(crlf(text))).toEqual(parseLog(lf(text)))
    expect(parseLog(crlf(text)).map((event) => event.kind)).toEqual(["zone", "stance", "zone"])
  })

  it("reads a spellbook export without a trailing carriage return", () => {
    expect(parseSpellbook("1\tTashani\r\n2\tMalosi\r\n")).toEqual(parseSpellbook("1\tTashani\n2\tMalosi\n"))
  })

  it("replays a CRLF log through the app the same as LF", async () => {
    const text = read(FIXTURES, "death-recap.log")
    const windows = await replay(crlf(text))
    expect(windows.deaths.list.length).toBeGreaterThan(0)
    expect(windows).toEqual(await replay(lf(text)))
  })

  it.each(EPIC_CLASS_REGISTRY.map((entry) => [entry.class, entry.eqlPage]))("rebuilds the %s epic guide the same as LF", (className, page) => {
    const eqlText = read(WIKI, `${page}.wiki`)
    const deferred = named(WIKI, ".deferred.wiki").includes(`${page}.deferred.wiki`) ? read(WIKI, `${page}.deferred.wiki`) : null
    const guide = (ending: (text: string) => string) => guideFromWikiSources({
      className,
      pageUrl: "https://eqlwiki.com/",
      eqlText: ending(eqlText),
      fetchedAt: "",
      deferredText: deferred && ending(deferred)
    })
    expect(guide(crlf)).toEqual(guide(lf))
    expect(parseWikiChecklist(crlf(eqlText))).toEqual(parseWikiChecklist(lf(eqlText)))
  })

  it("reads wiki patch notes the same as LF", () => {
    const text = "== 2026-12-10 - Hotfix ==\n* Fixed a thing\n\n== 2026-12-01 - Patch ==\n* Second note\n"
    expect(excerptsFromWiki(crlf(text))).toHaveLength(2)
    expect(excerptsFromWiki(crlf(text))).toEqual(excerptsFromWiki(text))
  })
})

describe("line splitting in the source", () => {
  it("always allows for CRLF", () => {
    // Splitting on a bare \n leaves \r on every line of a Windows checkout. Use /\r?\n/.
    const bare = /\.split\(\s*(?:["'`]\\n|\/\\n)/
    const found = ["src", "tests", "scripts"].flatMap((dir) => sources(path.join(ROOT, dir))).flatMap((file) =>
      readFileSync(file, "utf8").split(/\r?\n/).flatMap((line, i) => (bare.test(line) ? [`${path.relative(ROOT, file)}:${i + 1}`] : []))
    )
    expect(found).toEqual([])
  })
})
