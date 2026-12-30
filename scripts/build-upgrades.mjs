/**
 * Item upgrade costs, from the EverQuest Legends Wiki.
 *
 *   node scripts/build-upgrades.mjs
 *
 * Reads the tables on "Item Upgrade System" and "Mote Guide" through the public
 * wiki API and rewrites data/upgrades.json. It stops if a table has changed shape.
 */
import { writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

async function page(title) {
  const query = new URLSearchParams({ action: "parse", page: title, prop: "wikitext", format: "json", redirects: "1" })
  const res = await fetch(`https://eqlwiki.com/api.php?${query}`, { headers: { "user-agent": "LorekeeperUpgradeScraper/1.0 (fan tool; CC BY-SA)" } })
  if (!res.ok) throw new Error(`eqlwiki ${res.status}`)
  return (await res.json()).parse.wikitext["*"]
}

/** Rows of a table as cell text, links and markup removed. */
function rows(table) {
  return table.split(/^\|-.*$/m).map((row) => row.split(/\r?\n/).filter((line) => /^\|(?![-}+])/.test(line)).map((line) => line.slice(1).replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1").trim()))
}
function table(text, heading, header) {
  const from = text.indexOf(heading)
  const at = from < 0 ? -1 : text.indexOf(header, from)
  if (at < 0) throw new Error(`No table "${header}" under "${heading}"`)
  return rows(text.slice(at, text.indexOf("\n|}", at)))
}

const [system, motes] = await Promise.all([page("Item Upgrade System"), page("Mote Guide")])

const tiers = table(system, "== Tiers ==", "!Exp to Next Level")
  .filter((row) => /^\d+$/.test(row[0] || ""))
  .map(([tier, total, next]) => ({ tier: Number(tier), total: Number(total), next: /^\d+$/.test(next) ? Number(next) : null }))
const merges = table(system, "== Gear Experience Rules ==", "!Exp When Merged")
  .filter((row) => /^\d+$/.test(row[0] || "") && /^\d+$/.test(row[1] || ""))
  .map(([tier, exp]) => ({ tier: Number(tier), exp: Number(exp) }))

const materials = []
for (const [kind, heading, header] of [["mote", "== Motes of Potential Tiers ==", "!Mote Name"], ["fragment", "== Fragments of Potential Tiers ==", "!Fragment Name"]]) {
  const spells = new Map(table(motes.slice(motes.indexOf("'''Spells'''", motes.indexOf(heading))), "'''Spells'''", header).filter((row) => row.length >= 2).map((row) => [row[0], Number(row[1])]))
  for (const row of table(motes, heading, header)) {
    if (row.length < 3) continue
    materials.push({ name: row[0], kind, points: Number(row[1]), max_tier: Number(row[2].replace("+", "")), spell_points: spells.get(row[0]) ?? null })
  }
}

if (tiers.length !== 11 || merges.length !== 10 || materials.length !== 20 || materials.some((row) => !(row.points > 0) || !(row.max_tier >= 0) || !(row.spell_points > 0))) throw new Error("A wiki table changed shape")
if (!/512\/1,024/.test(motes) || !motes.includes("Void Fragment of the Beyond")) throw new Error("The +10 to +11 steps changed")

const list = (items) => `[\n${items.map((row) => `    ${JSON.stringify(row)}`).join(",\n")}\n  ]`
const meta = {
  source: "EverQuest Legends Wiki, https://eqlwiki.com",
  license: "CC BY-SA 4.0",
  license_url: "https://creativecommons.org/licenses/by-sa/4.0/",
  retrieved: new Date().toISOString().slice(0, 10),
  pages: ["https://eqlwiki.com/Item_Upgrade_System", "https://eqlwiki.com/Mote_Guide"],
  notes: "next is the experience from this tier to the one above. A merged copy of the item gives the experience in merges and has no tier limit. A mote or fragment works on an item up to max_tier."
}
const beyond = { from: 10, to: 11, materials: ["Void-Touched Potential", "Void Fragment of the Beyond"] }
const advance = { name: "Void-Touched Potential", max_tier: 9, held_limit: 3 }
writeFileSync(path.join(root, "data", "upgrades.json"), `{\n  "meta": ${JSON.stringify(meta, null, 2).replace(/\n/g, "\n  ")},\n  "tiers": ${list(tiers)},\n  "merges": ${list(merges)},\n  "materials": ${list(materials)},\n  "advance": ${JSON.stringify(advance)},\n  "beyond": ${JSON.stringify(beyond)}\n}\n`)
console.log(`${tiers.length} tiers, ${materials.length} materials`)
