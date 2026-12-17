import { readFileSync, writeFileSync } from "node:fs"

const raw = JSON.parse(readFileSync("data/item_uses.json", "utf8"))
const map = new Map()

function asList(value) {
  if (Array.isArray(value)) return value.map((row) => String(row || "").trim()).filter(Boolean)
  if (typeof value === "string" && value.trim()) return [value.trim()]
  return []
}

function idFor(url, name) {
  const slug = (url || name || "quest")
    .replace(/^https?:\/\/eqlwiki\.com\//i, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
  return slug || "quest"
}

for (const item of raw.items || []) {
  if (!item || typeof item.name !== "string") continue
  for (const quest of item.quest_uses || []) {
    const name = String(quest.quest || "").trim()
    const url = String(quest.quest_url || "").trim()
    if (!name && !url) continue
    const id = idFor(url, name)
    let row = map.get(id)
    if (!row) {
      row = {
        id,
        name: name || id,
        url: url || (name ? `https://eqlwiki.com/${name.replace(/ /g, "_")}` : ""),
        givers: [],
        zones: [],
        velious: false,
        unimplemented: false,
        items: []
      }
      map.set(id, row)
    }
    if (name && row.name === id) row.name = name
    if (url && !row.url) row.url = url
    if (quest.out_of_era_velious) row.velious = true
    if (quest.unimplemented) row.unimplemented = true
    for (const giver of asList(quest.quest_giver)) {
      if (!row.givers.includes(giver)) row.givers.push(giver)
    }
    for (const zone of asList(quest.start_zone)) {
      if (!row.zones.includes(zone)) row.zones.push(zone)
    }
    const role = String(quest.role || "mentioned_on_quest_page")
    if (!row.items.some((have) => have.name === item.name && have.role === role)) {
      row.items.push({ name: item.name, role })
    }
  }
}

const quests = [...map.values()].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
const payload = {
  meta: {
    title: "Lorekeeper quest index",
    license: "Derived from the EverQuest Legends Wiki (https://eqlwiki.com) via data/item_uses.json, CC BY-SA 4.0. Credit the EverQuest Legends Wiki and link the source pages.",
    disclaimer: "EverQuest and EverQuest Legends are trademarks of Daybreak Game Company. Lorekeeper is an unofficial fan tool and is not affiliated with Daybreak.",
    source: "data/item_uses.json",
    built: "2026-12-17",
    counts: { quests: quests.length, items: quests.reduce((sum, quest) => sum + quest.items.length, 0) },
    notes: [
      "Roles are the item_uses roles. The wiki does not consistently separate a turn-in from a mention, so a listed item is not assumed to be a hand-in.",
      "out_of_era_velious quests are kept and flagged. The level cap in this era is 55."
    ]
  },
  quests
}
writeFileSync("data/quests.json", JSON.stringify(payload))
console.log(payload.meta.counts)
