import { holdingsFor } from "./epics"
import type { InventoryItem } from "./inventory"

export interface SkyChip {
  name: string
  have: number
  need: number
  drops: string
  pages: string[]
  sourceCode: string | null
  wikiUrl: string | null
  stats: string[]
  role: "turn-in" | "reward"
}

export interface SkyTestView {
  className: string
  quest: string
  npc: string
  zone: string
  trigger: string
  have: number
  total: number
  pct: number
  wikiUrl: string
  items: SkyChip[]
  rewards: SkyChip[]
}

export interface SkyFile {
  credit: string
  note: string
  tests: SkyTestView[]
}

interface RawItem {
  name?: string
  wiki_url?: string
  drops_from?: string
  drops_from_item_page?: string[]
  quest_table_source_code?: string | null
  key_stats?: { statsblock_lines?: string[] }
}

interface RawTest {
  class?: string
  quest_name?: string
  trigger_phrase?: string
  hand_in_npc?: string
  zone?: string
  required_items?: RawItem[]
  rewards?: RawItem[]
  wiki_urls?: string[]
}

export function skyFileFromJson(json: unknown): { credit: string; note: string; tests: RawTest[] } {
  const file = json as { meta?: { license?: string; notes?: string[] }; tests?: RawTest[] }
  const notes = Array.isArray(file.meta?.notes) ? file.meta.notes.filter((note) => typeof note === "string") : []
  const note = notes.find((row) => /inferred/i.test(row)) || notes[0] || ""
  return {
    credit: file.meta?.license || "",
    note,
    tests: Array.isArray(file.tests) ? file.tests : []
  }
}

export function skyViews(tests: RawTest[], items: InventoryItem[]): SkyTestView[] {
  return tests.map((test) => {
    const required = (test.required_items || []).filter((item) => item?.name)
    const chips = required.map((item) => chipFor(item, "turn-in", items))
    const have = chips.filter((item) => item.have >= item.need).length
    const total = chips.length
    return {
      className: test.class || "",
      quest: test.quest_name || "",
      npc: test.hand_in_npc || "",
      zone: test.zone || "",
      trigger: test.trigger_phrase || "",
      have,
      total,
      pct: total ? Math.round((have / total) * 100) : 0,
      wikiUrl: (test.wiki_urls || []).find((url) => typeof url === "string" && url) || "",
      items: chips,
      rewards: (test.rewards || []).filter((item) => item?.name).map((item) => chipFor(item, "reward", items))
    }
  })
}

function chipFor(item: RawItem, role: SkyChip["role"], items: InventoryItem[]): SkyChip {
  const name = item.name || ""
  const hold = role === "turn-in" ? holdingsFor({ name, count: 1, how_obtained: item.drops_from || "" }, items) : null
  const lines = item.key_stats?.statsblock_lines
  return {
    name,
    have: hold?.have ?? 0,
    need: hold?.need ?? (role === "turn-in" ? 1 : 0),
    drops: item.drops_from || "",
    pages: Array.isArray(item.drops_from_item_page) ? item.drops_from_item_page.filter((page) => typeof page === "string") : [],
    sourceCode: item.quest_table_source_code || null,
    wikiUrl: item.wiki_url || null,
    stats: Array.isArray(lines) ? lines.filter((line) => typeof line === "string" && line.trim()).slice(0, 12) : [],
    role
  }
}

export function filterSky(tests: SkyTestView[], mode: "mine" | "all", classes: string[]): SkyTestView[] {
  if (mode === "all") return tests
  const want = new Set(classes.map((name) => name.toLowerCase()).filter(Boolean))
  return tests.filter((test) => want.has(test.className.toLowerCase()))
}

export function sortSky(tests: SkyTestView[], mode: "closest" | "class"): SkyTestView[] {
  const copy = [...tests]
  if (mode === "class") {
    copy.sort((a, b) => a.className.localeCompare(b.className) || a.quest.localeCompare(b.quest))
    return copy
  }
  copy.sort((a, b) => b.pct - a.pct || a.total - a.have - (b.total - b.have) || a.className.localeCompare(b.className) || a.quest.localeCompare(b.quest))
  return copy
}
