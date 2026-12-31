import { countsTowardQuest, type InventoryItem } from "./inventory"
import { normalizeItemName } from "./text"

export interface EpicItem {
  name: string
  count: number
  how_obtained?: string
  item_id?: number | string
  item_id_source?: string
  /** The wiki never gave this a specific item name. */
  ambiguous?: boolean
}

export interface EpicStep {
  n: number
  title: string
  npc: string
  zone: string
  location_hint?: string
  instructions: string
  required_items: EpicItem[]
  reward_items?: string[]
  reward?: string[] | string
  log_hints?: string[]
  verified: boolean
  source_url: string
  source_type?: string
  absentFromLatestWiki?: boolean
  /** Checklist bullets, wiki markup removed, wording unchanged. */
  bullets?: string[]
  /** True when the wiki says this part is not required. */
  optional?: boolean
  /** True when a required name is missing or the wiki contradicts itself. */
  ambiguous?: boolean
  /** Quoting problems found on the page. Not guessed quest text. */
  ambiguity_notes?: string[]
  notes?: string
}

export interface EpicGuide {
  class: string
  epic_name: string
  final_reward: string
  source_urls: string[]
  license_note?: string
  steps: EpicStep[]
  /** ISO time the scraper fetched the wiki page. Absent on older hand-entered guides. */
  scraped_at?: string
  /** Sentences on the page that mention EverQuest Legends or EQL. */
  eql_notes?: string[]
  /** Bold notes in the checklist that are not themselves steps. */
  checklist_notes?: string[]
  /** Page the steps were parsed from. */
  authoritative?: string
  /** Set when the EQL page points at another wiki. */
  deferred_url?: string | null
}

export interface ItemHold {
  name: string
  need: number
  have: number
  places: string[]
  match: "exact" | "fuzzy" | "alias" | "none"
  how: string
  /** The checklist did not give this a clear item name. It still displays, and it does not auto-complete the step. */
  ambiguous?: boolean
}

export interface StepProgress {
  step: EpicStep
  items: ItemHold[]
  ready: boolean
  done: boolean
  /** True when loot or inventory covered the step and the player has not held it off. */
  auto?: boolean
  /** A reward check means the turn-in item is already in the bags. */
  autoReason?: "items" | "reward"
  logHits: string[]
}

export interface LootTick {
  item: string
  count: number
  disposition: "kept" | "sold" | "depot" | "collections"
  /** Local-time epoch ms from the log stamp. Missing stamps cannot be placed after an export. */
  t?: number
}

const ALIASES: [string, string][] = [
  ["mcarik reagent bag", "mcarik reagent satchel"],
  ["prepared regents", "prepared reagents"],
  ["prepared regents box", "prepared reagents box"],
  ["nature walkers scimitar", "nature walker s scimitar"],
  ["innoruuk s curse", "innoruk s curse"],
  ["drusilla sathir", "drusella sathir"],
  ["tomar s terrorlands", "tomar s terrorfields"],
  ["refined mainsi herb", "refined manisi herb"],
  ["gkzzallk in a bottle", "gkzzallk in a box"]
]

function aliasKeys(name: string): string[] {
  const n = normalizeItemName(name)
  const out = new Set<string>([n])
  for (const [a, b] of ALIASES) {
    if (n.includes(a)) out.add(n.replace(a, b))
    if (n.includes(b)) out.add(n.replace(b, a))
  }
  return [...out]
}

export function matchItemName(need: string, have: string): "exact" | "fuzzy" | "alias" | null {
  const needs = aliasKeys(need)
  const haves = aliasKeys(have)
  const baseNeed = normalizeItemName(need)
  const baseHave = normalizeItemName(have)
  for (const a of needs) {
    for (const b of haves) {
      if (a === b) return a === baseNeed && b === baseHave ? "exact" : "alias"
    }
  }
  for (const a of needs) {
    for (const b of haves) {
      const short = a.length <= b.length ? a : b
      const long = a.length <= b.length ? b : a
      const next = long[short.length] || ""
      if (short.length >= 8 && long.startsWith(short) && (next === "" || next === " ")) return "fuzzy"
    }
  }
  return null
}

interface ItemGroup {
  name: string
  count: number
  places: string[]
}

const groupCache = new WeakMap<InventoryItem[], ItemGroup[]>()

/** One row per item name. Repeated slots must not make every quest scan every row. */
function groupsFor(items: InventoryItem[]): ItemGroup[] {
  const cached = groupCache.get(items)
  if (cached) return cached
  const map = new Map<string, ItemGroup>()
  for (const item of items) {
    if (!countsTowardQuest(item)) continue
    const key = normalizeItemName(item.name)
    let group = map.get(key)
    if (!group) {
      group = { name: item.name, count: 0, places: [] }
      map.set(key, group)
    }
    group.count += item.count
    const label = `${item.place}: ${item.name}`
    if (group.places.length < 8 && !group.places.includes(label)) group.places.push(label)
  }
  const groups = [...map.values()]
  groupCache.set(items, groups)
  return groups
}

export function holdingsFor(need: EpicItem, items: InventoryItem[]): ItemHold {
  let have = 0
  const places: string[] = []
  let match: ItemHold["match"] = "none"
  const rank = { none: 0, fuzzy: 1, alias: 2, exact: 3 }
  for (const item of groupsFor(items)) {
    const how = matchItemName(need.name, item.name)
    if (!how) continue
    if (rank[how] > rank[match]) match = how
    have += item.count
    for (const label of item.places) {
      if (places.length >= 8) break
      if (!places.includes(label)) places.push(label)
    }
  }
  return {
    name: need.name,
    need: need.count || 1,
    have,
    places,
    match,
    how: need.how_obtained || "",
    ambiguous: Boolean(need.ambiguous)
  }
}

/**
 * A step is ready when every named item is in hand.
 * A step with an unnamed wiki phrase stays unchecked until the player marks it.
 */
export function stepReady(holds: ItemHold[]): boolean {
  return holds.length > 0 && holds.every((h) => !h.ambiguous && h.have >= h.need)
}

/** Wiki log hints are candidate strings, not confirmed EverQuest Legends lines. */
export function softHintMatch(hint: string, line: string): boolean {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()
  const h = norm(hint)
  const l = norm(line)
  if (h.length < 6 || l.length < 6) return false
  if (l.includes(h)) return true
  const stop = new Set(["you", "have", "been", "given", "receive", "received", "looted", "the", "a", "an", "from", "your"])
  const words = h.split(" ").filter((w) => !stop.has(w))
  const item = words.slice(-5).join(" ")
  return item.length >= 8 && l.includes(item)
}

/**
 * Kept, depot, and collection loot, keyed by normalized item name.
 * One pass, then each name check is a map lookup. A sale does not count.
 */
export function lootTotals(loot: LootTick[], exportedAt: number | null = null): Map<string, number> {
  const totals = new Map<string, number>()
  for (const row of loot) {
    if (row.disposition === "sold") continue
    if (exportedAt !== null && !(typeof row.t === "number" && row.t > exportedAt)) continue
    const key = normalizeItemName(row.item)
    const add = row.count > 0 ? row.count : 1
    totals.set(key, (totals.get(key) || 0) + add)
  }
  return totals
}

/** Kept, depot, and collection loot. A sale does not count, and a fuzzy name does not tick a step. */
export function lootCount(name: string, loot: LootTick[], exportedAt: number | null = null, totals?: Map<string, number>): number {
  const index = totals ?? lootTotals(loot, exportedAt)
  let total = 0
  for (const key of aliasKeys(name)) total += index.get(key) || 0
  return total
}

export function progressFor(
  guide: EpicGuide,
  items: InventoryItem[],
  done: Record<string, boolean>,
  recentLines: string[]
): StepProgress[] {
  return guide.steps.map((step) => {
    const holds = (step.required_items || []).map((need) => holdingsFor(need, items))
    const logHits: string[] = []
    for (const hint of step.log_hints || []) {
      for (const line of recentLines) {
        if (softHintMatch(hint, line)) {
          logHits.push(hint)
          break
        }
      }
    }
    return {
      step,
      items: holds,
      ready: stepReady(holds),
      done: Boolean(done[String(step.n)]),
      logHits
    }
  })
}

const VAGUE_REWARD = new Set(["gem", "head", "journal", "book", "books", "ring", "diary", "scale", "symbol", "item", "epic", "pelt"])

function rewardNames(step: EpicStep): string[] {
  const listed = step.reward_items || []
  const extra = Array.isArray(step.reward) ? step.reward : step.reward ? [step.reward] : []
  return [...listed, ...extra]
}

function clearReward(name: string): boolean {
  const words = normalizeItemName(name).split(" ").filter(Boolean)
  return words.length > 0 && !(words.length === 1 && VAGUE_REWARD.has(words[0]))
}

/** A named reward sitting in the bags means the turn-in already happened. */
export function rewardInHand(
  step: EpicStep,
  items: InventoryItem[],
  loot: LootTick[] = [],
  exportedAt: number | null = null,
  totals?: Map<string, number>
): boolean {
  for (const name of rewardNames(step)) {
    if (!clearReward(name)) continue
    const held = holdingsFor({ name, count: 1 }, items)
    const added = lootCount(name, loot, exportedAt, totals)
    if (held.have + added >= 1 && (held.match === "exact" || held.match === "alias" || added > 0)) return true
  }
  return false
}

/**
 * Inventory still counts. Loot kept after the export is added on top of those counts.
 * Loot from before the export is already in the file. A reward in the bags checks the
 * step after the materials were turned in. Marking a step not done holds that off.
 */
export function progressWithLoot(
  guide: EpicGuide,
  items: InventoryItem[],
  loot: LootTick[],
  done: Record<string, boolean>,
  holdOff: Record<string, boolean>,
  recentLines: string[],
  exportedAt: number | null = null
): StepProgress[] {
  const totals = lootTotals(loot, exportedAt)
  return progressFor(guide, items, done, recentLines).map((row) => {
    const holds = row.items.map((hold) => {
      const looted = lootCount(hold.name, loot, exportedAt, totals)
      if (looted <= 0) return hold
      return {
        ...hold,
        have: hold.have + looted,
        match: hold.match === "none" ? "exact" as const : hold.match,
        places: [...hold.places, "Looted"]
      }
    })
    const ready = stepReady(holds)
    const rewardHeld = rewardInHand(row.step, items, loot, exportedAt, totals)
    const manual = Boolean(done[String(row.step.n)])
    const suppressed = Boolean(holdOff[String(row.step.n)])
    const autoItems = ready && holds.length > 0 && !manual && !suppressed
    const autoReward = rewardHeld && !manual && !suppressed && !autoItems
    const auto = autoItems || autoReward
    return {
      ...row,
      items: holds,
      ready,
      done: manual || auto,
      auto,
      autoReason: autoItems ? "items" : autoReward ? "reward" : undefined
    }
  })
}

export interface ParsedChecklistStep {
  title: string
  bullets: string[]
}

function wikiChecklistTitle(raw: string): string {
  return raw
    .replace(/\{\{[^{}]*\}\}/g, " ")
    .replace(/\[\[(?:[^\]|]+\|)?([^\]]+)\]\]/g, "$1")
    .replace(/'{2,}/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/_/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

/** Pull the wiki Checklist headings. Headings may be === or ====, and flat lists count too. */
export function parseWikiChecklist(wikitext: string): ParsedChecklistStep[] {
  const start = wikitext.search(/==\s*Checklist\s*==/i)
  if (start < 0) return []
  let chunk = wikitext.slice(start)
  const end = chunk.slice(12).search(/\n==[^=]/)
  if (end >= 0) chunk = chunk.slice(0, end + 12)
  const body = chunk.replace(/^==\s*Checklist\s*==\s*/i, "")
  const marks = [...body.matchAll(/^(={3,6})\s*(.*?)\s*\1\s*$/gm)]
  if (!marks.length) {
    const steps: ParsedChecklistStep[] = []
    let current: string[] | null = null
    const flush = () => {
      if (!current?.length) return
      const bullets = current.map(wikiChecklistTitle).filter(Boolean)
      const title = (bullets[0] || "").slice(0, 88)
      if (title) steps.push({ title, bullets })
      current = null
    }
    for (const line of body.split(/\r?\n/)) {
      if (/^\*\s+/.test(line)) {
        flush()
        current = [line.replace(/^\*\s+/, "")]
      } else if (/^[:*#]+\s+/.test(line) && current) current.push(line.replace(/^[:*#]+\s+/, ""))
    }
    flush()
    return steps
  }
  const steps: ParsedChecklistStep[] = []
  for (let i = 0; i < marks.length; i++) {
    const title = wikiChecklistTitle(marks[i][2] || "")
    const from = (marks[i].index ?? 0) + marks[i][0].length
    const to = i + 1 < marks.length ? (marks[i + 1].index ?? body.length) : body.length
    const bullets = body.slice(from, to).split(/\r?\n/)
      .map((line) => line.replace(/^[:*#]+\s*/, "").trim())
      .filter((line) => line.length > 0 && !line.startsWith("{{") && !line.startsWith("="))
      .map(wikiChecklistTitle)
      .filter(Boolean)
    if (title) steps.push({ title, bullets })
  }
  return steps
}

/** The refresh banner is one string for every class, so the class name has to be on it. */
export function prefixEpicNote(className: string, note: string): string {
  const prefix = `${className}: `
  return note.startsWith(prefix) ? note : prefix + note
}

export function mergeWikiRefresh(guide: EpicGuide, parsed: ParsedChecklistStep[]): { guide: EpicGuide; note: string } {
  if (parsed.length === 0) {
    return { guide, note: "The wiki page had no Checklist section, so the bundled steps were kept." }
  }
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "")
  const seen = new Set<string>()
  const steps = guide.steps.map((step) => {
    const hit = parsed.find((p) => norm(p.title) === norm(step.title))
    if (hit) seen.add(norm(hit.title))
    return { ...step, absentFromLatestWiki: !hit }
  })
  let added = 0
  for (const p of parsed) {
    if (seen.has(norm(p.title))) continue
    added++
    steps.push({
      n: steps.length + 1,
      title: p.title,
      npc: "",
      zone: "",
      instructions: p.bullets.join(" "),
      bullets: p.bullets,
      required_items: [],
      verified: false,
      source_url: guide.source_urls[0] || "https://eqlwiki.com/Class_Epic_Quest_List",
      source_type: "EQL wiki refresh",
      absentFromLatestWiki: false
    })
  }
  const missing = steps.filter((s) => s.absentFromLatestWiki).length
  return {
    guide: { ...guide, steps },
    note: `Wiki checklist: ${parsed.length} headings. ${added} new unverified heading${added === 1 ? "" : "s"}. ${missing} bundled step${missing === 1 ? "" : "s"} not on that checklist.`
  }
}

export interface EpicNeedIndex {
  exact: Set<string>
  fuzzy: string[]
}

/** Names from every epic step, normalized the same way inventory matching works. */
export function epicNeedIndex(guides: EpicGuide[]): EpicNeedIndex {
  const exact = new Set<string>()
  const fuzzy: string[] = []
  for (const guide of guides) {
    for (const step of guide.steps || []) {
      for (const item of step.required_items || []) {
        for (const key of aliasKeys(item.name)) {
          exact.add(key)
          if (key.length >= 8 && !fuzzy.includes(key)) fuzzy.push(key)
        }
      }
    }
  }
  return { exact, fuzzy }
}

export function matchesEpicNeed(have: string, index: EpicNeedIndex): boolean {
  const keys = aliasKeys(have)
  for (const key of keys) if (index.exact.has(key)) return true
  for (const key of keys) {
    for (const needle of index.fuzzy) {
      const short = key.length <= needle.length ? key : needle
      const long = key.length <= needle.length ? needle : key
      const next = long[short.length] || ""
      if (short.length >= 8 && long.startsWith(short) && (next === "" || next === " ")) return true
    }
  }
  return false
}

/** Stable id for the bundled epic file. A wiki refresh is kept only while this stays the same. */
export function epicBundleRevision(guides: EpicGuide[]): string {
  const raw = guides.map((guide) => `${guide.class}\t${guide.scraped_at || ""}\t${guide.steps.map((step) => step.title).join("|")}`).join("\n")
  let hash = 5381
  for (let i = 0; i < raw.length; i++) hash = ((hash * 33) ^ raw.charCodeAt(i)) >>> 0
  return hash.toString(16)
}

/**
 * A saved checklist wins over both the bundled file and a wiki-data cache.
 * `fallback` is what to show when the refresh does not belong to this bundle.
 */
export function guidesPreferRefresh(saved: unknown, bundled: EpicGuide[], fallback: EpicGuide[]): EpicGuide[] {
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) return fallback
  const record = saved as { bundledRevision?: unknown; guides?: unknown }
  if (record.bundledRevision !== epicBundleRevision(bundled)) return fallback
  if (!Array.isArray(record.guides) || record.guides.length === 0) return fallback
  if (!record.guides.every(isEpicGuide)) return fallback
  return record.guides
}

function isEpicGuide(value: unknown): value is EpicGuide {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false
  const guide = value as { class?: unknown; epic_name?: unknown; steps?: unknown }
  return typeof guide.class === "string" && typeof guide.epic_name === "string" && Array.isArray(guide.steps)
}

/** A saved refresh replaces the bundle only when it was built from this same bundle. */
export function guidesFromRefresh(saved: unknown, bundled: EpicGuide[]): EpicGuide[] {
  return guidesPreferRefresh(saved, bundled, bundled)
}

export const EPIC_CREDIT =
  "Quest steps are from the EverQuest Legends Wiki (eqlwiki.com), licensed CC BY-SA 4.0. The data file stays CC BY-SA 4.0. Lorekeeper's code is MIT. Reward names were checked against Daybreak's Rulers of Kunark pages."
