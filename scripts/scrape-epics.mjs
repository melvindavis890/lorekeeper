/**
 * Refresh epic checklists from the EverQuest Legends Wiki.
 *
 *   npm run scrape:epics
 *   npm run scrape:epics -- --classes "Paladin,Monk"
 *   npm run scrape:epics -- --all
 *   npm run scrape:epics -- --offline   (re-parse the cached data/epic-wiki pages, no network)
 *
 * Compile first (`tsc`) so this can load dist/shared/epicWiki.js.
 * The EQL page is fetched first. A Project 1999 URL is fetched only when the
 * EQL checklist is a short pointer at wiki.project1999.com.
 */
import { createRequire } from "node:module"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const require = createRequire(import.meta.url)
const wiki = require("../dist/shared/epicWiki.js")
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const USER_AGENT = "LorekeeperEpicScraper/1.0 (fan tool; CC BY-SA; https://github.com/melvindavis890/lorekeeper)"

function wantedClasses() {
  const args = process.argv.slice(2)
  if (args.includes("--all")) return wiki.EPIC_CLASS_REGISTRY.map((entry) => entry.class)
  const flag = args.indexOf("--classes")
  if (flag >= 0 && args[flag + 1]) return args[flag + 1].split(",").map((name) => name.trim()).filter(Boolean)
  return wiki.DEFAULT_SCRAPE_CLASSES
}

async function fetchText(url) {
  const response = await fetch(url, { headers: { "user-agent": USER_AGENT, accept: "application/json,text/plain,*/*" } })
  if (!response.ok) throw new Error(`${response.status} ${response.statusText}`)
  return response.text()
}

const OFFLINE = process.argv.includes("--offline")

function cachedManifest() {
  try {
    return JSON.parse(readFileSync(path.join(root, "data", "epic-wiki", "manifest.json"), "utf8"))
  } catch {
    return null
  }
}

async function eqlWikitext(page) {
  if (OFFLINE) return readFileSync(path.join(root, "data", "epic-wiki", `${page}.wiki`), "utf8")
  const raw = await fetchText(wiki.eqlApiUrl(page))
  const parsed = JSON.parse(raw)
  const text = parsed?.parse?.wikitext?.["*"]
  if (!text) throw new Error(`eqlwiki returned no wikitext for ${page}`)
  return text
}

async function deferredWikitext(url) {
  if (OFFLINE) throw new Error("offline mode only reads cached EQL pages")
  const title = decodeURIComponent(new URL(url).pathname.replace(/^\//, ""))
  const api = `https://wiki.project1999.com/api.php?action=parse&page=${encodeURIComponent(title)}&prop=wikitext&format=json`
  const raw = await fetchText(api)
  const parsed = JSON.parse(raw)
  const text = parsed?.parse?.wikitext?.["*"]
  if (!text) throw new Error(`Project 1999 returned no wikitext for ${url}`)
  return text
}

async function scrapeClass(className, fetchedAt) {
  const entry = wiki.epicEntry(className)
  if (!entry) throw new Error(`No wiki page is registered for ${className}. Add it to EPIC_CLASS_REGISTRY.`)
  const pageUrl = wiki.eqlPageUrl(entry.eqlPage)
  const eqlText = await eqlWikitext(entry.eqlPage)
  const deferred = wiki.deferralUrl(eqlText)
  let wikitext = eqlText
  let authoritative = pageUrl
  const extraNotes = []
  if (deferred && wiki.checklistIsThin(eqlText)) {
    try {
      wikitext = await deferredWikitext(deferred)
      authoritative = deferred
      extraNotes.push(`The EverQuest Legends Wiki checklist points at ${deferred}. Steps were parsed from that page.`)
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      extraNotes.push(`The EverQuest Legends Wiki points at ${deferred}, and that page could not be fetched (${message}). No steps were invented.`)
    }
  } else if (deferred) {
    extraNotes.push(`The EverQuest Legends Wiki links to ${deferred} and also has its own checklist. Steps were parsed from the EQL checklist.`)
  }
  const guide = wiki.parseEpicWikitext({
    className: entry.class,
    pageUrl: authoritative,
    fetchedAt,
    wikitext,
    sourceUrls: authoritative === pageUrl ? [] : [pageUrl],
    extraNotes,
    authoritative,
    deferredUrl: deferred
  })
  const rawDir = path.join(root, "data", "epic-wiki")
  mkdirSync(rawDir, { recursive: true })
  if (!OFFLINE) writeFileSync(path.join(rawDir, `${entry.eqlPage}.wiki`), eqlText)
  if (authoritative !== pageUrl) writeFileSync(path.join(rawDir, `${entry.eqlPage}.deferred.wiki`), wikitext)
  return { guide, page: entry.eqlPage, pageUrl, deferred, authoritative }
}

async function main() {
  const classes = wantedClasses()
  const fetchedAt = (OFFLINE && cachedManifest()?.fetched_at) || new Date().toISOString()
  const scraped = []
  const manifest = []
  for (const className of classes) {
    process.stdout.write(`Fetching ${className}...\n`)
    const result = await scrapeClass(className, fetchedAt)
    scraped.push(result.guide)
    manifest.push({
      class: result.guide.class,
      epic_name: result.guide.epic_name,
      steps: result.guide.steps.length,
      page: result.pageUrl,
      authoritative: result.authoritative,
      deferred_url: result.deferred,
      fetched_at: fetchedAt
    })
    process.stdout.write(`  ${result.guide.epic_name || "(no reward title)"} · ${result.guide.steps.length} steps\n`)
  }
  const dataPath = path.join(root, "data", "epics.json")
  const existing = JSON.parse(readFileSync(dataPath, "utf8"))
  const merged = wiki.mergeScrapedGuides(existing, scraped)
  writeFileSync(dataPath, `${JSON.stringify(merged, null, 2)}\n`)
  writeFileSync(path.join(root, "data", "epic-wiki", "manifest.json"), `${JSON.stringify({
    license: "CC BY-SA 4.0",
    credit: "EverQuest Legends Wiki (https://eqlwiki.com). Credit the wiki and keep derived quest text under CC BY-SA 4.0.",
    fetched_at: fetchedAt,
    pages: manifest
  }, null, 2)}\n`)
  process.stdout.write(`Updated ${scraped.length} class${scraped.length === 1 ? "" : "es"} in data/epics.json\n`)
}

main().catch((err) => {
  process.stderr.write(`${err instanceof Error ? err.stack || err.message : String(err)}\n`)
  process.exitCode = 1
})
