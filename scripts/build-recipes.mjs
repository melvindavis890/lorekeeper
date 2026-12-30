/**
 * Tradeskill recipes and where their parts come from, from the EverQuest Legends Wiki.
 *
 *   node scripts/build-recipes.mjs [pages.json]
 *
 * Reads every page in "Category:Player Crafted", then the page of each component
 * those recipes name, through the public wiki API, and rewrites data/recipes.json.
 * A recipe with no readable component is left out. A blank trivial is null.
 * Pass a file to keep the fetched pages in it and reuse them on the next run.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const USER_AGENT = "LorekeeperRecipeScraper/1.0 (fan tool; CC BY-SA)"

async function api(params) {
  const query = new URLSearchParams({ format: "json", ...params })
  for (let attempt = 0; ; attempt++) {
    const res = await fetch("https://eqlwiki.com/api.php", { method: "POST", body: query, headers: { "user-agent": USER_AGENT } })
    if (res.ok) return res.json()
    if (attempt === 3) throw new Error(`eqlwiki ${res.status}`)
    await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)))
  }
}

async function crafted() {
  const titles = []
  let next = {}
  while (next) {
    const body = await api({ action: "query", list: "categorymembers", cmtitle: "Category:Player Crafted", cmnamespace: "0", cmlimit: "500", ...next })
    titles.push(...body.query.categorymembers.map((page) => page.title))
    next = body.continue || null
  }
  return titles
}

/** Page text by title. Redirects are noted in `moved`, from the asked title to the real one. */
async function fetchPages(titles, source) {
  const groups = []
  for (let i = 0; i < titles.length; i += 50) groups.push(titles.slice(i, i + 50))
  const work = async () => {
    for (let group = groups.shift(); group; group = groups.shift()) {
      let next = {}
      while (next) {
        const body = await api({ action: "query", prop: "revisions", rvprop: "content", rvslots: "main", redirects: "1", titles: group.join("|"), ...next })
        for (const row of [...(body.query?.normalized || []), ...(body.query?.redirects || [])]) source.moved[row.from] = row.to
        for (const page of Object.values(body.query?.pages || {})) source.pages[page.title] = page.revisions?.[0]?.slots?.main?.["*"] ?? source.pages[page.title] ?? ""
        next = body.continue || null
      }
    }
  }
  await Promise.all([work(), work(), work()])
}

const cleanTitle = (title) => title.replace(/_/g, " ").replace(/#.*$/, "").replace(/\s+/g, " ").trim()
const LINK = /\[\[:?([^\]|]+)(?:\|([^\]]*))?\]\]/g
const linksIn = (text) => [...text.matchAll(LINK)].map((m) => ({ title: cleanTitle(m[1]), label: (m[2] || m[1]).replace(/^:/, "").trim() }))

/** One template parameter's text: from its name to the next "|name =" line or the end of the template. */
function param(text, name) {
  const start = new RegExp(`^\\s*\\|\\s*${name}\\s*=`, "m").exec(text)
  if (!start) return ""
  const rest = text.slice(start.index + start[0].length)
  const end = /^\s*\|\s*[a-z_ ]+=|<\/onlyinclude>|^\[\[Category:/im.exec(rest)
  return end ? rest.slice(0, end.index) : rest
}

const SKILLS = { "Skill Make Poison": "Poison Making", "Make Poison": "Poison Making", Research: "Spell Research", Jewelcrafting: "Jewelry Making" }
function skillName(link) {
  const name = link.label.replace(/^Skill /, "").trim()
  return SKILLS[name] || name
}

/** The recipes in one page's "playercrafted" text. */
function recipesIn(product, text) {
  const out = []
  let recipe = null
  /** A part whose choices are listed under the recipe, and whether the list being read is one that works. */
  let open = null
  let works = false
  /** Inside "One of:", the part each line adds a choice to. */
  let oneOf = null
  let oneOfDepth = 0
  const depth = (line) => /^[:*]*/.exec(line)[0].length
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/<[^>]*>/g, " ").trim()
    if (!line) continue
    const top = /^\*?\s*\[\[[^\]]+\]\]\s*(?:\((.*)\))?\s*\??$/.test(line) && (/^\*(?!\*)/.test(line) || /^\[\[/.test(line)) ? line : null
    if (top) {
      const note = /\((.*)\)\s*\??$/.exec(top.replace(LINK, ""))?.[1] || ""
      const trivial = /(\d+)/.exec(note.replace(/yields?.*/i, ""))
      recipe = { product, skill: skillName(linksIn(top)[0]), trivial: trivial ? Number(trivial[1]) : null, yields: Number(/yields?\s*:?\s*(\d+)/i.exec(note)?.[1] || 1), in: [], parts: [] }
      out.push(recipe)
      open = oneOf = null
      continue
    }
    if (!recipe) continue
    const yields = /'''\s*yield/i.test(line) || /^\*\*\s*'''/.test(line) ? /'''[^']*'*\s*x\s*(\d+)\s*$/.exec(line) : null
    if (yields) {
      recipe.yields = Number(yields[1])
      continue
    }
    if (/'''\s*yield/i.test(line) || /^\*\*\s*'''/.test(line)) continue
    const where = /^(?:\*\*?|:)\s*(?:Combine )?In\b:?\s*(.+)$/i.exec(line)
    if (where) {
      recipe.in = linksIn(where[1]).map((link) => link.label)
      continue
    }
    const links = linksIn(line)
    if (/\bone of\b[^[]*:?\s*$/i.test(line)) {
      oneOf = { any: [], count: 1, how: [], kept: null }
      oneOfDepth = depth(line)
      recipe.parts.push(oneOf)
      continue
    }
    const below = /(\d+)\s*x\s*([^[]+?)\s*\(see below\)/i.exec(line)
    if (below) {
      open = { any: [], count: Number(below[1]), how: [], kept: null }
      recipe.parts.push(open)
      works = false
      continue
    }
    if (open && /^\*(?!\*)/.test(line)) {
      works = /^\*\s*th(?:ese|is) works?\b/i.test(line)
      continue
    }
    if (open && /^\*\*\s*\[\[/.test(line)) {
      if (works) open.any.push(linksIn(line)[0].title)
      continue
    }
    const combine = /^Combine (\d+) \[\[([^\]|]+)[^\]]*\]\] in (?:a|an|the) \[\[([^\]|]+)/i.exec(line)
    if (combine) {
      recipe.parts.push({ any: [cleanTitle(combine[2])], count: Number(combine[1]), how: ["Crafted"], kept: null })
      recipe.in = [combine[3].trim()]
      continue
    }
    const group = /^[:*\s]*(?:\{\{[^}]*\}\}\s*)?(\d+)\s*x\s+([A-Za-z][^[(]*)(\(?)\[\[/i.exec(line)
    if (group) {
      // "1 x Any [[Group]]" names a kind of item. "1 x Kind ([[A]], [[B]])" lists the ones that work.
      const names = links.map((link) => link.title)
      recipe.parts.push({ any: group[3] ? names : [`${group[2].trim()} ${links[0].label}`], count: Number(group[1]), how: [], kept: null })
      continue
    }
    const bare = /^[:*\s]*(?:\{\{[^}]*\}\}\s*)?(\d+)\s*x\s+([^[]+)$/i.exec(line)
    if (bare) {
      // Not linked, so it has no page. It is still needed.
      recipe.parts.push({ any: [bare[2].replace(/\s+-\s.*$/, "").trim()], count: Number(bare[1]), how: [], kept: null })
      continue
    }
    const count = /^[:*\s]*(?:\{\{[^}]*\}\}\s*)?(\d+)\s*x?\s*\[\[/i.exec(line)
    if (!links.length) continue
    if (oneOf && depth(line) >= oneOfDepth) {
      oneOf.any.push(...links.slice(0, 1).map((link) => link.title))
      if (count) oneOf.count = Number(count[1])
      continue
    }
    oneOf = null
    if (/^\*\*?\s*\[\[.*\]\](?:\s*\+\s*\[\[.*\]\])*\s*$/.test(line) && line.includes("+")) {
      for (const link of links) recipe.parts.push({ any: [link.title], count: 1, how: [], kept: null })
      continue
    }
    if (!count && !/^[:*]+\s*(?:\{\{[^}]*\}\}\s*)?\[\[/.test(line)) continue
    const body = line.replace(/^.*\]\]/, "")
    const any = /\]\][^[]*(?:\/|\bor\b)[^[]*\[\[/i.test(line) ? links.map((link) => link.title) : [links[0].title]
    const how = [...new Set(body.replace(/^[\s-]+/, "").split(/[,/+]/).map((word) => word.trim()).filter((word) => /^(?:Bought|Crafted|Dropped|Foraged|Summoned|Quested|Enchanted|Ground Spawn)$/i.test(word)))]
    const failure = /returned on[^,]*failure/i.test(body)
    const success = /returned on[^,]*success/i.test(body)
    recipe.parts.push({ any, count: count ? Number(count[1]) : 1, how, kept: failure && success ? "always" : success ? "success" : failure ? "failure" : null })
  }
  return out.filter((row) => row.parts.length && row.parts.every((part) => part.any.length))
}

const cache = process.argv[2]
let source
if (cache && existsSync(cache)) source = JSON.parse(readFileSync(cache, "utf8"))
else {
  source = { pages: {}, moved: {}, crafted: await crafted() }
  await fetchPages(source.crafted, source)
}
const real = (title) => {
  let at = cleanTitle(title)
  for (let i = 0; i < 4; i++) {
    const next = source.moved[at] ?? source.moved[at.charAt(0).toUpperCase() + at.slice(1)]
    if (!next || next === at) break
    at = cleanTitle(next)
  }
  return source.pages[at] === undefined && at ? at.charAt(0).toUpperCase() + at.slice(1) : at
}
const readAll = () => source.crafted.flatMap((title) => recipesIn(title, param(source.pages[real(title)] || "", "playercrafted")).map((recipe) => ({ ...recipe, page: real(title) })))

let recipes = readAll()
const wanted = [...new Set(recipes.flatMap((recipe) => recipe.parts.flatMap((part) => part.any)).map(real))].filter((title) => source.pages[title] === undefined)
if (wanted.length) await fetchPages(wanted, source)
if (cache) writeFileSync(cache, JSON.stringify(source))
recipes = readAll()

const itemName = (title) => param(source.pages[title] || "", "itemname").replace(/<[^>]*>/g, "").trim() || title.replace(/ \([^)]*\)$/, "")
/** The era banner above the item box. */
function era(title) {
  const text = source.pages[title] || ""
  return /\{\{(Classic|Kunark|Velious|Luclin|Epics|Temple|Paineel) Era\}\}/.exec(text.slice(0, Math.max(0, text.search(/\{\{\s*Itempage/i)) || 400))?.[1] ?? null
}
/** Zones the wiki's shop tables file under Velious, which is not in the game. */
const later = new Set(["Temple of Veeshan"])
for (const text of Object.values(source.pages)) for (const row of text.matchAll(/\{\{ItemWhereRowVel\s*\|\s*\[\[([^\]|]*)(?:\|([^\]]*))?\]\]/g)) later.add((row[2] || row[1]).trim())
const zoneName = (text) => linksIn(text)[0]?.label || text.replace(/[[\]{}|']/g, "").trim()

/** "a goblin (Runnyeye)" for up to four rows, and how many more there are. */
function dropped(text) {
  const out = []
  let zone = ""
  for (const line of text.split(/\r?\n/)) {
    const mob = /^\s*[*:]+\s*(.*\[\[.*)$/.exec(line)
    if (mob) {
      for (const link of linksIn(mob[1]).slice(0, 1)) out.push(zone ? `${link.label} (${zone})` : link.label)
    } else if (linksIn(line).length) zone = zoneName(line)
  }
  return [...new Set(out)].filter((row) => !later.has(/\(([^()]*)\)$/.exec(row)?.[1]))
}
function sold(text) {
  const out = []
  for (const row of text.matchAll(/\{\{ItemWhereRow(\w*)\s*\|([^\n]*)/g)) {
    if (/vel/i.test(row[1])) continue
    const cells = row[2].replace(/\[\[([^\]|]*)\|([^\]]*)\]\]/g, "$2").replace(/\[\[|\]\]/g, "").split("|").map((cell) => cell.replace(/\}\}.*/, "").trim())
    if (cells[0] && cells[1] && !later.has(cells[0])) out.push(`${cells[1]} (${cells[0]})`)
  }
  return [...new Set(out)]
}

const items = {}
function addItem(title) {
  const name = itemName(title)
  if (items[name]) return name
  const text = source.pages[title] || ""
  const stats = param(text, "statsblock")
  const drops = dropped(param(text, "dropsfrom"))
  const shops = sold(param(text, "soldby"))
  items[name] = {
    ...(text ? { url: `https://eqlwiki.com/${encodeURIComponent(title.replace(/ /g, "_")).replace(/%2C/g, ",")}` } : {}),
    ...(/\bNo (?:Trade|Drop)\b/i.test(stats) ? { no_trade: true } : {}),
    ...(/\bAttun(?:able|ement)\b/i.test(stats) ? { attunable: true } : {}),
    ...(drops.length ? { drops: drops.slice(0, 4), drops_total: drops.length } : {}),
    ...(shops.length ? { sold: shops.slice(0, 4), sold_total: shops.length } : {})
  }
  return name
}

const seen = new Set()
const rows = []
for (const recipe of recipes) {
  const parts = []
  for (const part of recipe.parts) {
    const any = [...new Set(part.any.map((title) => addItem(real(title))))]
    // A tool the wiki lists twice, or a vial listed once per slot, is one part with a count.
    const same = parts.find((row) => row.any.join("|") === any.join("|"))
    if (same) same.count += part.count
    else parts.push({ any, count: part.count, ...(part.how.length ? { how: part.how } : {}), ...(part.kept ? { kept: part.kept } : {}) })
  }
  const row = { product: addItem(recipe.page), skill: recipe.skill, trivial: recipe.trivial, yields: recipe.yields, ...(era(recipe.page) ? { era: era(recipe.page) } : {}), in: recipe.in, parts }
  const key = JSON.stringify(row)
  if (!seen.has(key)) rows.push(row)
  seen.add(key)
}
if (rows.length < 1500 || rows.filter((row) => row.trivial).length < rows.length / 2) throw new Error(`Only ${rows.length} recipes read. The wiki layout may have changed.`)
rows.sort((a, b) => a.product.localeCompare(b.product, "en") || a.skill.localeCompare(b.skill, "en"))

const meta = {
  source: "EverQuest Legends Wiki, https://eqlwiki.com",
  license: "CC BY-SA 4.0",
  license_url: "https://creativecommons.org/licenses/by-sa/4.0/",
  retrieved: new Date().toISOString().slice(0, 10),
  pages: ["https://eqlwiki.com/Category:Player_Crafted", "https://eqlwiki.com/Patch_Notes"],
  notes: "parts.any lists items that can each fill the part. kept says when a part comes back. drops and sold hold at most four rows each, with the full count beside them.",
  counts: { recipes: rows.length, items: Object.keys(items).length }
}
const sorted = Object.keys(items).sort((a, b) => a.localeCompare(b, "en"))
writeFileSync(path.join(root, "data", "recipes.json"), `{\n"meta": ${JSON.stringify(meta, null, 2)},\n"recipes": [\n${rows.map((row) => JSON.stringify(row)).join(",\n")}\n],\n"items": {\n${sorted.map((name) => `${JSON.stringify(name)}: ${JSON.stringify(items[name])}`).join(",\n")}\n}\n}\n`)
console.log(`${rows.length} recipes, ${sorted.length} items, ${sorted.filter((name) => !items[name].url).length} with no page`)
