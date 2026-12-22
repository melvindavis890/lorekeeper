/**
 * Landing lines and cast times for debuffs, from the EverQuest Legends Wiki.
 *
 *   node scripts/build-debuffs.mjs
 *
 * Reads the spell list in data/spells.json, fetches each spell page through the
 * public wiki API, and rewrites data/debuffs.json. Kinds and durations are not
 * copied: they already live in spells.json. A line the wiki leaves blank is null.
 */
import { readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const USER_AGENT = "LorekeeperDebuffScraper/1.0 (fan tool; CC BY-SA)"
const BENEFICIAL = /buff|heal|regen|vision|haste|utility beneficial|block|invisibility/i

const file = JSON.parse(readFileSync(path.join(root, "data", "spells.json"), "utf8"))
const wanted = new Map()
for (const data of Object.values(file.classes)) {
  for (const spell of data.spells) {
    if (spell.is_buff || !spell.spell_page_url || !/\d+\s*(sec|min)/i.test(spell.duration || "")) continue
    if (/friendly|self|group|pet/i.test(spell.target || "")) continue
    if (BENEFICIAL.test(spell.spell_type || "")) continue
    if (!wanted.has(spell.name)) wanted.set(spell.name, spell.spell_page_url)
  }
}

const titleOf = (url) => decodeURIComponent(new URL(url).pathname.replace(/^\//, "")).replace(/_/g, " ")

function field(text, name) {
  const found = new RegExp(`^\\|[ \\t]*${name}[ \\t]*=[ \\t]*(.*)$`, "m").exec(text)
  return found ? found[1].replace(/\s+/g, " ").trim() : ""
}

/** "Someone  has been mesmerized." → " has been mesmerized." The mob's name goes in front. */
function landingTail(line) {
  const found = /^(?:someone|target|soandso)\b\s*(.*)$/i.exec(line)
  const rest = (found ? found[1] : line).trim()
  if (rest.length < 6 || !/[a-z]/i.test(rest)) return null
  if (!found && !/^(?:'s|[a-z])/.test(rest)) return null
  return rest.startsWith("'") ? rest : ` ${rest}`
}

const names = [...wanted.keys()].sort((a, b) => a.localeCompare(b, "en"))
const pages = new Map()
for (let i = 0; i < names.length; i += 40) {
  const batch = names.slice(i, i + 40)
  const query = new URLSearchParams({
    action: "query", prop: "revisions", rvprop: "content", rvslots: "main",
    format: "json", redirects: "1", titles: batch.map((name) => titleOf(wanted.get(name))).join("|")
  })
  const res = await fetch(`https://eqlwiki.com/api.php?${query}`, { headers: { "user-agent": USER_AGENT } })
  if (!res.ok) throw new Error(`eqlwiki ${res.status}`)
  const body = (await res.json()).query
  const moved = new Map([...(body.normalized || []), ...(body.redirects || [])].map((row) => [row.from, row.to]))
  const byTitle = new Map(Object.values(body.pages).map((page) => [page.title, page.revisions?.[0]?.slots?.main?.["*"] || ""]))
  for (const name of batch) {
    let title = titleOf(wanted.get(name))
    for (let hop = 0; hop < 3 && moved.has(title); hop++) title = moved.get(title)
    pages.set(name, byTitle.get(title) || "")
  }
}

const spells = names.map((name) => {
  const text = pages.get(name)
  const cast = Number.parseFloat(field(text, "casting_time"))
  return {
    spell: name,
    lands_on_other: landingTail(field(text, "msg_cast_on_other")),
    cast_time_s: Number.isFinite(cast) ? cast : null,
    source_url: wanted.get(name)
  }
})

const out = {
  dataset: "Lorekeeper - debuff landing lines",
  source: "EverQuest Legends Wiki spell pages (fields msg_cast_on_other and casting_time)",
  license: "CC BY-SA 4.0 (EverQuest Legends Wiki, https://eqlwiki.com)",
  scraped_at: new Date().toISOString().slice(0, 10),
  note: "lands_on_other is the text after the target's name. Several spells share a line, so a line alone does not name the spell. Null means the wiki page has no line.",
  spells
}
writeFileSync(path.join(root, "data", "debuffs.json"), `${JSON.stringify(out, null, 1)}\n`)
console.log(`${spells.length} spells, ${spells.filter((row) => row.lands_on_other).length} with a landing line`)
