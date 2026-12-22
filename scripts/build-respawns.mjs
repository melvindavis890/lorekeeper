/**
 * Respawn times and placeholders, from the EverQuest Legends Wiki.
 *
 *   node scripts/build-respawns.mjs [pages.json]
 *
 * Reads every page built on the NPC template through the public wiki API, plus
 * each zone page and the "Zone Spawn Timers" list, and rewrites data/respawns.json.
 * A time the wiki leaves blank, or words in a way that is not one time, is null.
 * Pass a file to keep the fetched pages in it and reuse them on the next run.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const USER_AGENT = "LorekeeperRespawnScraper/1.0 (fan tool; CC BY-SA)"

async function api(params) {
  const query = new URLSearchParams({ format: "json", ...params })
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`https://eqlwiki.com/api.php?${query}`, { headers: { "user-agent": USER_AGENT } })
    if (res.ok) return res.json()
    if (attempt === 3) throw new Error(`eqlwiki ${res.status}`)
    await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)))
  }
}

/** Every main-namespace page a query generator lists, with its text. */
async function pagesFrom(generator) {
  const out = {}
  let next = {}
  while (next) {
    const body = await api({ action: "query", prop: "revisions", rvprop: "content", rvslots: "main", ...generator, ...next })
    for (const page of Object.values(body.query?.pages || {})) {
      const text = page.revisions?.[0]?.slots?.main?.["*"]
      if (text) out[page.title] = text
    }
    next = body.continue || null
  }
  return out
}

const cache = process.argv[2]
let source
if (cache && existsSync(cache)) source = JSON.parse(readFileSync(cache, "utf8"))
else {
  source = {
    npcs: await pagesFrom({ generator: "embeddedin", geititle: "Template:Namedmobpage", geinamespace: "0", geilimit: "50" }),
    zones: await pagesFrom({ generator: "links", titles: "Zones", gplnamespace: "0", gpllimit: "50" }),
    timers: (await pagesFrom({ titles: "Zone Spawn Timers" }))["Zone Spawn Timers"] || ""
  }
  if (cache) writeFileSync(cache, JSON.stringify(source))
}

const UNIT = { w: 604800, d: 86400, h: 3600, m: 60, s: 1 }
const NUM = String.raw`(\d+(?:\.\d+)?)`
const WORD = String.raw`(weeks?|days?|hours?|hrs?|h|minutes?|mins?|min|m|seconds?|secs?|sec|s)\b`

function plain(text) {
  return text.replace(/<s>.*?<\/s>/g, " ").replace(/\[https?:[^\]]*\]/g, "").replace(/<[^>]*>/g, " ").replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1").replace(/'{2,}/g, "").replace(/}}/g, "").replace(/\s+/g, " ").trim()
}

/** One time in seconds, or null. A span such as "6-8 hours" is its middle, give or take half. */
export function parseRespawn(raw) {
  const text = plain(raw).replace(/^[~≈]\s*|^approximately\s+/i, "")
  if (!text || /[A-Za-z' ]{4,}: *\d/.test(text) || /\d[^()]*\([A-Z][^)]*\)\s*-\s*\d/.test(text)) return null
  const span = new RegExp(String.raw`^${NUM}\s*(?:-|to)\s*${NUM}\s*${WORD}`, "i").exec(text)
  if (span) {
    const unit = UNIT[span[3][0].toLowerCase()]
    const [low, high] = [Number(span[1]) * unit, Number(span[2]) * unit]
    return high > low ? { seconds: Math.round((low + high) / 2), variance: Math.round((high - low) / 2) } : null
  }
  const vary = new RegExp(String.raw`(?:\+\s*\/?\s*-|-\s*\/\s*\+)\s*${NUM}(?:\(\?\))?[\s-]*${WORD}`, "i").exec(text)
  const variance = vary ? Number(vary[1]) * UNIT[vary[2][0].toLowerCase()] : 0
  const clock = /^(\d{1,3}):([0-5]\d)(?::([0-5]\d))?\s*(h\b|hours?\b)?/i.exec(text)
  let seconds = 0
  if (clock) {
    const [a, b, c] = [Number(clock[1]), Number(clock[2]), clock[3]]
    seconds = c !== undefined ? a * 3600 + b * 60 + Number(c) : clock[4] ? a * 3600 + b * 60 : a * 60 + b
  } else {
    const part = new RegExp(String.raw`^[\s,;]*${NUM}\+?\s*${WORD}`, "i")
    let rest = text
    for (let hit = part.exec(rest); hit; hit = part.exec(rest)) {
      seconds += Number(hit[1]) * UNIT[hit[2][0].toLowerCase()]
      rest = rest.slice(hit[0].length)
    }
    const bare = !seconds && vary ? new RegExp(String.raw`^${NUM}\s*\(`).exec(text) : null
    if (bare) seconds = Number(bare[1]) * UNIT[vary[2][0].toLowerCase()]
  }
  if (seconds < 30 || seconds > 21 * 86400) return null
  return { seconds: Math.round(seconds), variance: Math.round(Math.min(variance, seconds)) }
}

const field = (text, name) => {
  const found = new RegExp(String.raw`^\|[ \t]*${name}[ \t]*=[ \t]*(.*)$`, "m").exec(text)
  return found ? found[1].trim() : ""
}
const links = (text) => [...text.matchAll(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/g)].map((hit) => hit[1].trim())
const zoneTitle = (name) => name.replace(/\s*\(zone\)$/i, "").trim()
const norm = (name) => name.toLowerCase().replace(/[`’]/g, "'").replace(/\s+/g, " ").trim()

const zoneRows = new Map()
const setZone = (name, raw) => {
  const title = zoneTitle(name)
  const time = parseRespawn(raw)
  if (title && time && !zoneRows.has(title.toLowerCase())) zoneRows.set(title.toLowerCase(), { zone: title, seconds: time.seconds, wiki: plain(raw).slice(0, 80) })
}
for (const [title, text] of Object.entries(source.zones)) {
  if (/post-revamp/i.test(title)) continue
  const found = /Zone Spawn Timer\]\][^\n]*\n\|([^\n]*)/.exec(text)
  if (found) setZone(title, found[1].replace(/\*\*/g, " "))
}
for (const hit of source.timers.matchAll(/^\|\s*\[\[([^\]|]+)(?:\|[^\]]*)?\]\]\s*\|\|\s*(.+)$/gm)) setZone(hit[1], hit[2])

const mobs = []
const byTitle = new Map()
for (const [title, text] of Object.entries(source.npcs)) {
  const name = plain(field(text, "name")).replace(/\s*\([^)]*\)$/, "") || title.replace(/\s*\([^)]*\)$/, "")
  const zoneText = field(text, "zone")
  const zones = [...new Set((links(zoneText).length ? links(zoneText) : [plain(zoneText)]).map(zoneTitle).filter((zone) => zone && !/^(?:\?|various|zone_name)$|\?/i.test(zone)))]
  if (!name || !zones.length) continue
  const raw = field(text, "respawn_time")
  const mob = { title, name, zones, text, wiki: plain(raw), time: parseRespawn(raw), placeholders: new Set() }
  // "Respawn time is 19 minutes." in the description, when the field itself is blank.
  if (!mob.time && (!mob.wiki || mob.wiki === "?")) {
    const said = /(?:respawn(?:s| time)?(?: is| of| every|:)?|spawn timer:)\s*(?:exactly |about |around |~)?(\d[\d:.]*(?:\s*(?:hours?|minutes?|mins?|min|seconds?|secs?|sec)(?:\s*\d+\s*(?:seconds?|secs?|sec))?)?)/i.exec(plain(text))
    if (said && (/[a-z]/i.test(said[1]) || said[1].includes(":"))) {
      mob.time = parseRespawn(said[1])
      if (mob.time) mob.wiki = said[1].trim()
    }
  }
  mobs.push(mob)
  byTitle.set(norm(title), mob)
}
const inZone = new Map()
for (const mob of mobs) for (const zone of mob.zones) inZone.set(zone, [...(inZone.get(zone) || []), mob])
const shareZone = (a, b) => a.zones.some((zone) => b.zones.includes(zone))

/** NPCs of the same zone that a piece of text names, by link or in plain words. */
function namedIn(text, mob) {
  const found = new Set()
  for (const link of links(text)) {
    const other = byTitle.get(norm(link))
    if (other && other !== mob && shareZone(other, mob)) found.add(other)
  }
  const words = ` ${norm(plain(text)).replace(/[^a-z0-9'` -]+/g, " ")} `
  for (const zone of mob.zones) {
    for (const other of inZone.get(zone) || []) {
      const key = norm(other.name)
      if (other !== mob && key.includes(" ") && key !== norm(mob.name) && words.includes(` ${key} `)) found.add(other)
    }
  }
  return found
}

const HOLDER = /\bplace ?holders?\b|\bPHs?\b/i
const FOR = /(?:\bplace ?holders?\b|\bPHs?\b)\s*(?:\w+\s+)?for\s+(.*)$/is
const NOT = /\b(?:not?|isn't|aren't|unknown|unsure|never|no longer)\b[^.]*(?:\bplace ?holders?\b|\bPHs?\b)|(?:\bplace ?holders?\b|\bPHs?\b)[^.]*\b(?:unknown|unsure)\b/i
for (const mob of mobs) {
  const own = field(mob.text, "placeholder")
  if (own) for (const other of namedIn(own, mob)) mob.placeholders.add(other.name)
  const body = mob.text.replace(/\|\s*known_loot[\s\S]*?(?=\n\|\s*[a-z_]+\s*=)/i, "\n")
  // A bullet list under "Place Holders:" belongs to that sentence.
  const parts = body.replace(/(place ?holders?:?|PHs?:)\s*\n+(?=\*)/gi, "$1 ").replace(/\n\*/g, " ; ").split(/\n|(?<=[a-z)\]'])\.\s+/)
  for (const part of parts) {
    if (!HOLDER.test(part) || NOT.test(part)) continue
    const forMob = FOR.exec(part)
    if (forMob) {
      const [first] = links(forMob[1]).length ? [...new Set(links(forMob[1]))].map((link) => byTitle.get(norm(link))).filter(Boolean) : namedIn(forMob[1], mob)
      if (first && first !== mob && shareZone(first, mob)) first.placeholders.add(mob.name)
      continue
    }
    for (const other of namedIn(part, mob)) mob.placeholders.add(other.name)
  }
}

const proper = (name) => !/^(?:an?|the)\s/i.test(name) && /^[A-Z]/.test(name)
const NEVER = /trigger|never respawn|once per raid|^n\/a/i
const seen = new Set()
const rows = []
for (const mob of mobs) {
  const placeholders = [...new Map([...mob.placeholders].map((name) => [norm(name), name])).values()].filter((name) => norm(name) !== norm(mob.name)).sort((a, b) => a.localeCompare(b, "en"))
  if (!mob.time && !placeholders.length && !(proper(mob.name) && !/^guard\b/i.test(mob.name))) continue
  const key = `${norm(mob.name)}|${mob.zones.map(norm).sort().join("|")}`
  if (seen.has(key)) continue
  seen.add(key)
  const row = { name: mob.name, zones: mob.zones, seconds: mob.time?.seconds ?? null }
  if (mob.time?.variance) row.variance = mob.time.variance
  if (NEVER.test(mob.wiki) && !mob.time) row.never = true
  if (mob.time || row.never) row.wiki = mob.wiki.slice(0, 120)
  if (placeholders.length) row.placeholders = placeholders
  rows.push(row)
}
rows.sort((a, b) => a.name.localeCompare(b.name, "en") || a.zones[0].localeCompare(b.zones[0], "en"))
const zones = [...zoneRows.values()].sort((a, b) => a.zone.localeCompare(b.zone, "en"))
const lines = (list) => `[\n${list.map((row) => `    ${JSON.stringify(row)}`).join(",\n")}\n  ]`
const meta = {
  source: "EverQuest Legends Wiki, https://eqlwiki.com",
  license: "CC BY-SA 4.0",
  license_url: "https://creativecommons.org/licenses/by-sa/4.0/",
  retrieved: new Date().toISOString().slice(0, 10),
  pages: "NPC pages, zone pages, and https://eqlwiki.com/Zone_Spawn_Timers",
  notes: "Seconds from death to respawn. variance is give or take. null means the wiki gives no single time. never marks a mob that only spawns when triggered or once per raid instance. wiki is the wording on the page. placeholders are read from the page text."
}
writeFileSync(path.join(root, "data", "respawns.json"), `{\n  "meta": ${JSON.stringify(meta, null, 2).replace(/\n/g, "\n  ")},\n  "zones": ${lines(zones)},\n  "mobs": ${lines(rows)}\n}\n`)
console.log(`${zones.length} zones, ${rows.length} mobs, ${rows.filter((row) => row.seconds).length} timed, ${rows.filter((row) => row.placeholders).length} with placeholders`)
