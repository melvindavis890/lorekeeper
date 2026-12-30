/**
 * Respawn times and placeholders, from the EverQuest Legends Wiki.
 *
 *   node scripts/build-respawns.mjs [pages.json]
 *
 * Reads every page built on the NPC template through the public wiki API, plus
 * vendors with a respawn time, each zone page, and the "Zone Spawn Timers" list,
 * and rewrites data/respawns.json. A time comes from the respawn field, or from a
 * sentence on the page when the field gives none. One that is not stated is null.
 * Pass a file to keep the fetched pages in it and reuse them on the next run.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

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

/** Titles that redirect to an NPC page, with the page they lead to. */
async function redirectsToNpcs() {
  const out = {}
  let next = {}
  while (next) {
    const body = await api({ action: "query", prop: "redirects", rdlimit: "500", generator: "embeddedin", geititle: "Template:Namedmobpage", geinamespace: "0", geilimit: "500", ...next })
    for (const page of Object.values(body.query?.pages || {})) for (const from of page.redirects || []) out[from.title] = page.title
    next = body.continue || null
  }
  return out
}

/** Templates that fill in the NPC template for a page, such as "Coldain Crossbow Guard". */
async function wrapperTemplates(npcs) {
  const names = new Set()
  for (const text of Object.values(npcs)) {
    if (NPC_TEMPLATE.test(text)) continue
    for (const hit of text.matchAll(TEMPLATE_NAME)) names.add(`Template:${hit[1].trim()}`)
  }
  const out = {}
  const all = [...names]
  for (let i = 0; i < all.length; i += 50) {
    for (const [title, text] of Object.entries(await pagesFrom({ titles: all.slice(i, i + 50).join("|") }))) if (NPC_TEMPLATE.test(text)) out[title.replace(/^Template:/, "")] = text
  }
  return out
}

async function fetchSource() {
  const listed = (template) => pagesFrom({ generator: "embeddedin", geititle: `Template:${template}`, geinamespace: "0", geilimit: "50" })
  const [npcs, merchants, redirects, zones, timers] = await Promise.all([
    listed("Namedmobpage"),
    listed("MerchantPage"),
    redirectsToNpcs(),
    pagesFrom({ generator: "links", titles: "Zones", gplnamespace: "0", gpllimit: "50" }),
    pagesFrom({ titles: "Zone Spawn Timers" })
  ])
  return { npcs, merchants, redirects, templates: await wrapperTemplates(npcs), zones, timers: timers["Zone Spawn Timers"] || "" }
}

const NPC_TEMPLATE = /\{\{\s*Namedmobpage/i
const TEMPLATE_NAME = /\{\{\s*([^{}|\n:]+?)\s*(?=[|\n}])/g
const UNIT = { w: 604800, d: 86400, h: 3600, m: 60, s: 1 }
const NUM = String.raw`(\d+(?:\.\d+)?)`
const UNITS = "weeks?|days?|hours?|hrs?|h|minutes?|mins?|min|m|seconds?|secs?|sec|s"
// "6m40s" has a digit right after the unit, so \b does not end it.
const WORD = `(${UNITS})(?![a-z])`
const unitOf = (word) => UNIT[word[0].toLowerCase()]

function plain(text) {
  return text.replace(/<s>.*?<\/s>/g, " ").replace(/\[https?:[^\]]*\]/g, "").replace(/<[^>]*>/g, " ").replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1").replace(/'{2,}/g, "").replace(/}}/g, "").replace(/\s+/g, " ").trim()
}

/** One time in seconds, or null. A span such as "6-8 hours" is its middle, give or take half. */
export function parseRespawn(raw) {
  const text = plain(raw).replace(/^triggered\b[^\d]*(?=\d)/i, "").replace(/^[~≈]\s*|^(?:approximately|in excess of)\s+/i, "").replace(/(\d)ish\b/gi, "$1")
  if (!text || /[A-Za-z' ]{4,}: *\d/.test(text) || /\d[^()]*\([A-Z][^)]*\)\s*-\s*\d/.test(text)) return null
  const span = new RegExp(String.raw`^${NUM}\s*(?:${WORD}\s*)?(?:-|to)\s*${NUM}\s*${WORD}`, "i").exec(text)
  if (span) {
    const [low, high] = [Number(span[1]) * unitOf(span[2] || span[4]), Number(span[3]) * unitOf(span[4])]
    return high > low ? { seconds: Math.round((low + high) / 2), variance: Math.round((high - low) / 2) } : null
  }
  const vary = new RegExp(String.raw`(?:\+\s*\/?\s*-|-\s*\/\s*\+)\s*${NUM}(?:\(\?\))?[\s-]*${WORD}`, "i").exec(text)
  const variance = vary ? Number(vary[1]) * unitOf(vary[2]) : 0
  const clock = /^(\d{1,3}):([0-5]\d)(?::([0-5]\d))?\s*(h\b|hours?\b)?/i.exec(text)
  let seconds = 0
  if (clock) {
    const [a, b, c] = [Number(clock[1]), Number(clock[2]), clock[3]]
    seconds = c !== undefined ? a * 3600 + b * 60 + Number(c) : clock[4] ? a * 3600 + b * 60 : a * 60 + b
  } else {
    const part = new RegExp(String.raw`^[\s,;]*(?:and\s+)?${NUM}\+?[\s-]*${WORD}`, "i")
    let rest = text
    for (let hit = part.exec(rest); hit; hit = part.exec(rest)) {
      seconds += Number(hit[1]) * unitOf(hit[2])
      rest = rest.slice(hit[0].length)
    }
    const bare = !seconds && vary ? new RegExp(String.raw`^${NUM}\s*\(`).exec(text) : null
    if (bare) seconds = Number(bare[1]) * unitOf(vary[2])
    // "18 hours (+/- 3)" leaves the second unit out.
    const loose = seconds && !vary ? new RegExp(String.raw`^${NUM}\s*${WORD}\s*\(\+\s*\/?\s*-\s*${NUM}\)`, "i").exec(text) : null
    if (loose) return { seconds: Math.round(seconds), variance: Math.round(Math.min(Number(loose[3]) * unitOf(loose[2]), seconds)) }
  }
  if (seconds < 30 || seconds > 21 * 86400) return null
  return { seconds: Math.round(seconds), variance: Math.round(Math.min(variance, seconds)) }
}

const COUNT = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, sixty: 60 }
const COUNTED = new RegExp(String.raw`\b(${Object.keys(COUNT).join("|")})(?=[\s-]+(?:hours?|minutes?|seconds?|days?|weeks?)\b)`, "gi")
const AMOUNT = String.raw`\d+(?:\.\d+)?(?:\s*-\s*\d+(?:\.\d+)?)?\+?(?:ish)?[\s-]*(?:${UNITS})(?![a-z])(?:[\s,]*(?:and\s+)?\d+(?:\.\d+)?[\s-]*(?:${UNITS})(?![a-z]))*`
const CLOCK = String.raw`\d{1,3}:[0-5]\d(?::[0-5]\d)?(?!\d|\s*[ap]\.?m\b)(?:\s*(?:hours?|minutes?|mins?|min)\b)?`
const TIME = String.raw`(?<![\d.:,/-])(${CLOCK}|${AMOUNT})`
const SAID = [
  // "20 minute respawn timer", "on a 6 minute timer"
  new RegExp(String.raw`${TIME}[\s-]*(?:re-?spawn|re-?pop|spawn|resp|timer)\b`, "gi"),
  // "Respawn time is about 19 minutes", "Spawn timer: 22 minutes"
  new RegExp(String.raw`(?<![a-z-])(?:re-?spawn(?:s|ed)?|re-?pops?|spawn[\s-](?:time|timer|cycle))\b([^\d]{0,65}?)${TIME}`, "gi"),
  // "Spawns about every 6 minutes"
  new RegExp(String.raw`(?<![a-z-])spawns?\s+(?:(?:about|approximately|roughly|once)\s+)*every\s+(?:about\s+|~\s*)?${TIME}`, "gi")
]
/** Words between "respawn" and a time that make it some other time. */
const OTHER_TIME = /despawn|depop|\b(?:PHs?|place ?holders?|trash|on|from|failure|win|if|until|unclear|unknown|multiple)\b/i
/** Words before a time that give it to other mobs, or rule it out. */
const OTHER_MOB = /\b(?:weaker|others)\b|\bother source\b[^\d]*$|(?:\bnot|n't|\bunlike|\binstead of|\bthan)\b[^,;]{0,8}\bthe\s+$/i
/** "6 minute respawn on the Emissary" */
const ON_OTHER = /^\s+on (?:the |an? )?[A-Z][a-z]/
const PH_WORD = /\bplace ?holders?\b|\bPH(?:s|er|ers)?\b/i

/** The page's words, one sentence each, without loot, factions, or quests. */
function sentences(text) {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/<s>[\s\S]*?<\/s>/g, " ")
    .replace(/^[ \t]*\|[ \t]*(?:known_loot|common_loot|items_sold|factions|opposing_factions|related_quests?)[ \t]*=[\s\S]*?(?=\n[ \t]*\|[ \t]*[\w ]+=|\n[ \t]*\}\}|$(?![\s\S]))/gim, "")
    .replace(/<br\s*\/?>|<\/?(?:li|ul|p)\b[^>]*>/gi, "\n")
    .split(/\r?\n/)
    .flatMap((line) => plain(line.replace(/^[ \t]*\|[ \t]*[\w ]+=/, "")).replace(/\b(approx|mins?|secs?|hrs?)\.(?=\s+[a-z\d(])/gi, "$1").split(/(?<=[\w)'"%])[.!]\s+/))
    .filter(Boolean)
}

/** Whether a sentence about a placeholder gives this time to the mob the page is about. */
function ownTime(sentence, hit, name) {
  if (!PH_WORD.test(sentence)) return true
  if (/^\s*(?:timers?\s+|time\s+)?(?:on|for|- that is) (?:the |your |his |her |its )?(?:PH|place ?holder)s?\b(?!\s*(?:\/|and\b|or\b))/i.test(sentence.slice(hit.index + hit[0].length))) return false
  const before = sentence.slice(0, hit.index)
  if (!PH_WORD.test(before) || /\b(?:his|her|its)\s*\/\s*PHs?\s*$/i.test(before)) return true
  if (/^respawn time is\b/i.test(hit[0]) && !/(?:PHs?|place ?holders?)(?:'s)?\s*$/i.test(before)) return true
  if (/(?:^|[,;(])\s*(?:(?:the|his|her|its|a|an|on|with|has|about|exactly|roughly)\s+|~\s*)*$|\band\s+(?:(?:the|his|her|its|an?)\s+)?$/i.test(before)) return true
  if (/\bplace ?holder for [^,;]*$/i.test(before)) return false
  if (/\b(?:he|she)\b/i.test(before)) return true
  const words = norm(name).replace(/^(?:an?|the)\s+/, "").split(" ")
  const said = ` ${norm(before).replace(/[^a-z0-9'` -]+/g, " ")} `
  return said.includes(` ${words.join(" ")} `) || (words.length > 1 && /^[A-Z]/.test(name) && !/^an?\s/i.test(name) && words.at(-1).length > 3 && said.includes(` ${words.at(-1)} `))
}

/** The mob's own respawn time in the words of its page, or null. */
export function saidRespawn(text, name) {
  for (const line of sentences(text)) {
    const sentence = line.replace(COUNTED, (word) => String(COUNT[word.toLowerCase()]))
    const hits = SAID.flatMap((pattern) => [...sentence.matchAll(pattern)]).sort((a, b) => a.index - b.index)
    for (const hit of hits) {
      const said = hit.at(-1)
      if (hit.length > 2 && OTHER_TIME.test(hit[1])) continue
      if (/timer$/i.test(hit[0]) && /despawn|depop/i.test(sentence)) continue
      if (OTHER_MOB.test(sentence.slice(0, hit.index + hit[0].indexOf(said))) || ON_OTHER.test(sentence.slice(hit.index + hit[0].length))) continue
      if (!ownTime(sentence, hit, name)) continue
      // "18 hours, with a +/- 1 hour variance"
      const vary = new RegExp(String.raw`^[^\d.]{0,14}\+\s*\/?\s*-\s*${NUM}[\s-]*${WORD}`, "i").exec(sentence.slice(hit.index + hit[0].length))
      const wiki = `${said}${vary && hit[0].endsWith(said) ? vary[0] : ""}`.trim()
      const time = parseRespawn(wiki)
      if (time) return { ...time, wiki }
    }
  }
  return null
}

const field = (text, name) => {
  const found = new RegExp(String.raw`^[ \t]*\|[ \t]*${name}[ \t]*=[ \t]*(.*)$`, "m").exec(text)
  return found ? found[1].trim() : ""
}
const RESPAWN_FIELD = /^[ \t]*\|[ \t]*(?:respawn(?:[ _]?time(?:r)?)?|spawn[ _]?time(?:r)?|timer)[ \t]*=[ \t]*(.*(?:\n[A-Z][^|:=\n]*:[ \t]*~?\d.*)*)/gim
const NO_ANSWER = /^(?:\?*|unknown\??)$/i

/** The respawn field under any of the names editors gave it. */
function respawnField(text) {
  const found = [...text.matchAll(RESPAWN_FIELD)]
  const main = (hit) => /^[ \t]*\|[ \t]*respawn_time\b/.test(hit[0])
  const values = [...found.filter(main), ...found.filter((hit) => !main(hit))].map((hit) => hit[1].replace(/^\|[ \t]*[\w ]+=/, "").replace(/\}\}\s*$/, "").replace(/\n/g, ", ").trim())
  return values.find((value) => !NO_ANSWER.test(value)) || values.find(Boolean) || ""
}

const links = (text) => [...text.matchAll(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/g)].map((hit) => hit[1].trim())
const zoneTitle = (name) => name.replace(/\s*\(zone\)$/i, "").trim()
const norm = (name) => name.toLowerCase().replace(/[`’]/g, "'").replace(/_/g, " ").replace(/\s+/g, " ").trim()
const bareTitle = (title) => title.replace(/\s*\([^)]*\)$/, "")
/** The wiki's own spellings of one zone. */
const zoneKey = (name) => {
  const key = name.toLowerCase().replace(/^the\s+/, "").replace(/\b(north|south|east|west)ern\b/g, "$1").replace(/\bplains of\b/g, "").replace(/[^a-z0-9]+/g, "")
  return { beholdersmaze: "gorgeofkingxorbb", kaeldrakkal: "kaeldrakkel" }[key] || key
}

/** Zones from a list such as "Kaesora: 18:00, Temple of Droga: 20:30", with the time in each, or null. */
function zoneTimes(raw, zones) {
  const text = plain(raw)
  const listed = [...text.matchAll(/(?:^|,\s*)([A-Z][A-Za-z'` ]+):\s*(\d.*?)(?=,\s*[A-Z]|$)/g)].map((hit) => [hit[1], hit[2]])
  const after = [...text.matchAll(/(?:^|\s-\s)(\d[^()]*)\(([A-Z][A-Za-z'` ]+)\)/g)].map((hit) => [hit[2], hit[1]])
  const pairs = listed.length ? listed : after.length > 1 ? after : []
  const out = new Map()
  for (const [name, said] of pairs) {
    const zone = zones.find((zone) => zoneKey(zone) === zoneKey(name))
    const time = parseRespawn(said.trim())
    if (zone && time) out.set(zone, time)
  }
  return out.size ? out : null
}

/** A page that uses a wrapper template, with the NPC template it stands for. */
function unwrap(text, templates) {
  if (NPC_TEMPLATE.test(text)) return text
  for (const hit of text.matchAll(TEMPLATE_NAME)) {
    const inner = templates[hit[1].trim()]
    if (inner) return inner.replace(/<noinclude>[\s\S]*?<\/noinclude>/g, "").replace(/\{\{\{([^{}|]+)(?:\|[^{}]*)?\}\}\}/g, (_, name) => field(text, name.trim()))
  }
  return text
}

const PLACELESS = /^(?:\?|various|zone[_ ]name)$|\?/i
const HEADER = /^![^\n]*?\b(?:zone |re)?spawn timer\b[^\n]*\n\|([^\n]*)/im
const SHARE = /\bshar(?:es?|ing)\s+(?:(?:an?|the|his|her|its|same)\s+)*(?:re)?spawns?(?:\s+(?:points?|locations?|cycles?|timers?|tables?))?(?:\s+and\s+[a-z ]+?)?\s+with\b|\b(?:re)?spawns? in place of\b|\bsame spawn (?:point|location) as\b/i
const GUESS = /\b(?:might|may|possibl[ey]|perhaps|likely|unsure|seem|quests?|turn|trigger|exposed)\b/i
const FOR = /(?:\bplace ?holders?\b|\bPHs?\b)\s*(?:\w+\s+)?for\s+(.*)$/is
const NOT = /\b(?:not?|isn't|aren't|unknown|unsure|never|no longer)\b[^.]*(?:\bplace ?holders?\b|\bPH(?:s|er|ers)?\b)|(?:\bplace ?holders?\b|\bPHs?\b)[^.]*\b(?:unknown|unsure)\b/i
const NEVER = /trigger|never respawn|once per raid|^n\/a/i
const common = (name) => /^an?\s/i.test(name)

/** Zone and mob rows from the text of the wiki's pages. */
export function buildCatalog(source) {
  const lf = (pages) => Object.entries(pages || {}).map(([title, text]) => [title, text.replace(/\r\n?/g, "\n")])
  const templates = Object.fromEntries(lf(source.templates))
  const zonePages = lf(source.zones)

  const zoneRows = new Map()
  const setZone = (name, raw) => {
    const title = zoneTitle(name)
    const time = parseRespawn(raw)
    if (title && time && !zoneRows.has(zoneKey(title))) zoneRows.set(zoneKey(title), { zone: title, seconds: time.seconds, wiki: plain(raw).slice(0, 80) })
  }
  // A zone's own page is edited for this game. The list is mostly older.
  for (const [title, text] of zonePages) {
    if (/post-revamp/i.test(title)) continue
    const found = HEADER.exec(text)
    if (found) setZone(title, found[1].replace(/\*\*/g, " "))
  }
  for (const hit of (source.timers || "").replace(/\r\n?/g, "\n").matchAll(/^\|\s*\[\[([^\]|]+)(?:\|[^\]]*)?\]\]\s*\|\|\s*(.+)$/gm)) setZone(hit[1], hit[2])

  const pages = lf(source.npcs).map(([title, text]) => [title, unwrap(text, templates)])
  // Most vendors never move and never die. One with a respawn time is a mob to camp.
  for (const [title, text] of lf(source.merchants)) if (!source.npcs?.[title] && parseRespawn(respawnField(text))) pages.push([title, text])

  const zoneText = (text) => field(text, "zone")
  const zonesIn = (text) => [...new Set((links(text).length ? links(text) : [plain(text)]).map(zoneTitle).filter((zone) => zone && !PLACELESS.test(zone)))]
  const uses = new Map()
  for (const [, text] of pages) for (const zone of zonesIn(zoneText(text))) uses.set(zone, (uses.get(zone) || 0) + 1)
  for (const [title] of zonePages) uses.set(zoneTitle(title), Infinity)
  const titles = new Set(pages.map(([title]) => norm(bareTitle(title))))
  const letters = (name) => norm(name).replace(/^(?:an?|the)\s+/, "").replace(/[^a-z0-9]+/g, "")

  const mobs = []
  const byTitle = new Map()
  for (const [title, text] of pages) {
    let name = bareTitle(plain(field(text, "name"))).replace(/_/g, " ")
    // A name copied from another page's template, or never filled in.
    if (!name || /^npc name$/i.test(name) || (letters(name) !== letters(bareTitle(title)) && titles.has(norm(name)))) name = bareTitle(title)
    const placed = zoneText(text)
    let zones = zonesIn(placed)
    if (!plain(placed) || /^\[\[zone[_ ]name\]\]$/i.test(placed)) zones = [...text.matchAll(/\[\[Category:\s*([^\]|]+)/gi)].map((hit) => zoneTitle(hit[1])).filter((zone) => (uses.get(zone) || 0) >= 3)
    if (!name || !zones.length) continue
    const raw = respawnField(text)
    const mob = { name, zones, text, wiki: plain(raw), time: null, byZone: zoneTimes(raw, zones), placeholders: new Set(), shares: new Set(), holds: false }
    if (!mob.byZone) mob.time = parseRespawn(raw)
    if (!mob.time && !mob.byZone && (NO_ANSWER.test(mob.wiki) || /^(?:see\b|triggered\b)/i.test(mob.wiki))) {
      const said = saidRespawn(text, name)
      if (said) {
        mob.time = said
        mob.wiki = said.wiki
      }
    }
    mobs.push(mob)
    byTitle.set(norm(title), mob)
  }
  for (const [from, to] of Object.entries(source.redirects || {})) {
    const mob = byTitle.get(norm(to))
    if (mob && !byTitle.has(norm(from))) byTitle.set(norm(from), mob)
  }
  const inZone = new Map()
  for (const mob of mobs) for (const zone of mob.zones) inZone.set(zone, [...(inZone.get(zone) || []), mob])
  const shareZone = (a, b) => a.zones.some((zone) => b.zones.includes(zone))

  /** NPCs of the same zone that a piece of text names, by link or in plain words. `single` also takes a one-word name. */
  function namedIn(text, mob, single = false) {
    const found = new Set()
    for (const link of links(text)) {
      const other = byTitle.get(norm(link))
      if (other && other !== mob && shareZone(other, mob)) found.add(other)
    }
    const said = plain(text)
    const words = ` ${norm(said).replace(/[^a-z0-9'` -]+/g, " ")} `
    const at = new Map()
    for (const zone of mob.zones) {
      for (const other of inZone.get(zone) || []) {
        const key = norm(other.name)
        if (other === mob || key === norm(mob.name)) continue
        const index = key.includes(" ") ? words.indexOf(` ${key} `) : single && /^[A-Z].{3}/.test(other.name) ? ` ${said.replace(/[^\w'`-]+/g, " ")} `.indexOf(` ${other.name} `) : -1
        if (index >= 0) at.set(other, index)
      }
    }
    for (const [other] of [...at].sort((a, b) => a[1] - b[1] || b[0].name.length - a[0].name.length)) found.add(other)
    return found
  }
  const holds = (holder, mob) => {
    mob.placeholders.add(holder.name)
    holder.holds = true
  }

  for (const mob of mobs) {
    const own = field(mob.text, "placeholder")
    if (own) for (const other of namedIn(own, mob)) holds(other, mob)
    const body = mob.text.replace(/\|\s*known_loot[\s\S]*?(?=\n\|\s*[a-z_]+\s*=)/i, "\n")
    // A bullet list under "Place Holders:" belongs to that sentence.
    const parts = body.replace(/(place ?holders?:?|PHs?:)\s*\r?\n+(?=\*)/gi, "$1 ").replace(/\r?\n\*/g, " ; ").split(/\r?\n|(?<=[a-z)\]'])\.\s+/)
    for (const part of parts) {
      if (NOT.test(part)) continue
      const share = SHARE.exec(part)
      if (share && !GUESS.test(part)) {
        // Only trash is a placeholder. Two named mobs on one spawn point are listed apart.
        for (const other of namedIn(part.slice(share.index + share[0].length).split(/\b(?:at|in|near|throughout|similar)\b/)[0], mob, true)) {
          if (common(other.name) && !common(mob.name)) holds(other, mob)
          else if (common(mob.name) && !common(other.name)) holds(mob, other)
          else if (!common(mob.name)) {
            mob.shares.add(other.name)
            other.shares.add(mob.name)
          }
        }
      }
      if (!PH_WORD.test(part)) continue
      const forMob = FOR.exec(part)
      if (forMob) {
        const linked = [...new Set(links(forMob[1]))].map((link) => byTitle.get(norm(link))).filter(Boolean)
        const [first] = linked.length ? linked : namedIn(forMob[1], mob, true)
        if (first && first !== mob && shareZone(first, mob)) holds(mob, first)
        continue
      }
      for (const other of namedIn(part, mob)) holds(other, mob)
    }
  }

  const sorted = (names, mob) => [...new Map([...names].map((name) => [norm(name), name])).values()].filter((name) => norm(name) !== norm(mob.name)).sort((a, b) => a.localeCompare(b, "en"))
  const rows = new Map()
  for (const mob of mobs) {
    const placeholders = sorted(mob.placeholders, mob)
    const shares = sorted(mob.shares, mob).filter((name) => !placeholders.includes(name))
    const timed = Boolean(mob.time || mob.byZone)
    if (!timed && !placeholders.length && !mob.holds && (common(mob.name) || /^guard\b/i.test(mob.name))) continue
    // "orc pawn" has no article either, but holding a spawn point is all its page says of it.
    const named = !common(mob.name) && (/^[A-Z]/.test(mob.name) || timed || placeholders.length > 0 || !mob.holds)
    const groups = new Map()
    for (const zone of mob.zones) {
      const time = mob.byZone ? mob.byZone.get(zone) ?? null : mob.time
      const group = time ? `${time.seconds}/${time.variance}` : ""
      groups.set(group, { time, zones: [...(groups.get(group)?.zones || []), zone] })
    }
    for (const { time, zones } of groups.values()) {
      const row = { name: mob.name, zones, seconds: time?.seconds ?? null }
      if (time?.variance) row.variance = time.variance
      if (!time && NEVER.test(mob.wiki)) row.never = true
      if (time || row.never) row.wiki = mob.wiki.slice(0, 120)
      if (named) row.named = true
      if (placeholders.length) row.placeholders = placeholders
      if (shares.length) row.shares = shares
      const key = `${norm(mob.name)}|${zones.map(norm).sort().join("|")}`
      const have = rows.get(key)
      if (!have) rows.set(key, row)
      else {
        // Two pages for one mob. Keep what the first says and fill in the rest.
        if (have.seconds == null && row.seconds != null) {
          delete have.never
          Object.assign(have, { seconds: row.seconds, wiki: row.wiki }, row.variance ? { variance: row.variance } : {})
        }
        for (const list of ["placeholders", "shares"]) if (row[list]) have[list] = sorted([...(have[list] || []), ...row[list]], mob)
      }
    }
  }
  return {
    zones: [...zoneRows.values()].sort((a, b) => a.zone.localeCompare(b.zone, "en")),
    mobs: [...rows.values()].sort((a, b) => a.name.localeCompare(b.name, "en") || a.zones[0].localeCompare(b.zones[0], "en"))
  }
}

async function main() {
  const cache = process.argv[2]
  let source
  if (cache && existsSync(cache)) source = JSON.parse(readFileSync(cache, "utf8"))
  else {
    source = await fetchSource()
    if (cache) writeFileSync(cache, JSON.stringify(source))
  }
  const { zones, mobs } = buildCatalog(source)
  const lines = (list) => `[\n${list.map((row) => `    ${JSON.stringify(row)}`).join(",\n")}\n  ]`
  const meta = {
    source: "EverQuest Legends Wiki, https://eqlwiki.com",
    license: "CC BY-SA 4.0",
    license_url: "https://creativecommons.org/licenses/by-sa/4.0/",
    retrieved: new Date().toISOString().slice(0, 10),
    pages: "NPC pages, vendor pages with a respawn time, zone pages, and https://eqlwiki.com/Zone_Spawn_Timers",
    notes: "Seconds from death to respawn. variance is give or take. null means the wiki gives no single time. never marks a mob that only spawns when triggered or once per raid instance. wiki is the wording on the page. named marks a mob with its own name, however the wiki capitalizes it. placeholders are read from the page text. shares lists other named mobs on the same spawn point, which are not placeholders."
  }
  writeFileSync(path.join(root, "data", "respawns.json"), `{\n  "meta": ${JSON.stringify(meta, null, 2).replace(/\n/g, "\n  ")},\n  "zones": ${lines(zones)},\n  "mobs": ${lines(mobs)}\n}\n`)
  console.log(`${zones.length} zones, ${mobs.length} mobs, ${mobs.filter((row) => row.seconds).length} timed, ${mobs.filter((row) => row.placeholders).length} with placeholders`)
}

// Tests import the parser without a run against the wiki.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
