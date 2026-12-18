import type { InventoryItem } from "./inventory"
import { normalizeItemName } from "./text"
import { checklistSteps } from "./epicWiki"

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
  /** A reward this step hands out is already in inventory, so the turn-in happened. */
  rewardHeld?: boolean
  logHits: string[]
}

export interface LootTick {
  item: string
  count: number
  disposition: "kept" | "sold" | "depot" | "collections"
  /** Log time: the line's wall clock read as UTC, as parseTimestamp returns it. */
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

/** Loot lines say "a Black Dire Pelt"; the inventory and the wiki say "Black Dire Pelt". */
function itemKey(name: string): string {
  return normalizeItemName(name).replace(/^(?:a|an|the) (?=\S)/, "")
}

function aliasKeys(name: string): string[] {
  const n = itemKey(name)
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
  const baseNeed = itemKey(need)
  const baseHave = itemKey(have)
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

/**
 * The KeyRing table lists unlocked appearances and augments, and an "(Exaltation)" row is the
 * exaltation copy of the item it sits in. Neither is a separate item that can be handed in.
 */
function countsAsHeld(item: InventoryItem): boolean {
  if (/^(?:Equipment|Augmentation)(?:-|$)/i.test(item.location.trim())) return false
  return !/\(Exaltation\)\s*$/i.test(item.name)
}

/** One row per item name. Repeated slots must not make every quest scan every row. */
function groupsFor(items: InventoryItem[]): ItemGroup[] {
  const cached = groupCache.get(items)
  if (cached) return cached
  const map = new Map<string, ItemGroup>()
  for (const item of items) {
    if (!countsAsHeld(item)) continue
    const key = itemKey(item.name)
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

/** Kept, depot, and collection loot. A sale does not count, and a fuzzy name does not tick a step. */
export function lootCount(name: string, loot: LootTick[], after: number | null = null): number {
  let total = 0
  for (const row of loot) {
    if (row.disposition === "sold") continue
    if (after !== null && typeof row.t === "number" && row.t > 0 && row.t <= after) continue
    const how = matchItemName(name, row.item)
    if (how === "exact" || how === "alias") total += row.count > 0 ? row.count : 1
  }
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

/**
 * File times are real epoch milliseconds. Log stamps are the wall clock read as UTC.
 * This puts an export time on the log clock so the two can be compared.
 */
export function exportOnLogClock(mtimeMs: number | null, offsetMinutes?: number): number | null {
  if (!mtimeMs || !Number.isFinite(mtimeMs)) return null
  const offset = offsetMinutes ?? new Date(mtimeMs).getTimezoneOffset()
  return mtimeMs - offset * 60_000
}

/** Any reward of the step in inventory, by exact or alias name. */
function rewardInHand(step: EpicStep, items: InventoryItem[]): boolean {
  const rewards = step.reward_items || []
  if (!rewards.length || !items.length) return false
  return rewards.some((name) => groupsFor(items).some((group) => {
    const how = matchItemName(name, group.name)
    return how === "exact" || how === "alias"
  }))
}

/**
 * Inventory still counts. Loot after the export adds to it: an export taken before the drop
 * cannot show the drop, and an export taken after it already does. Without an export time,
 * every loot line counts toward the larger of the two totals.
 * A step also counts once its reward is in inventory, because the inputs were handed in for it.
 * Marking a step not done holds the automatic tick off until the player marks it done again.
 */
export function progressWithLoot(
  guide: EpicGuide,
  items: InventoryItem[],
  loot: LootTick[],
  done: Record<string, boolean>,
  holdOff: Record<string, boolean>,
  recentLines: string[],
  /** The inventory export time on the log clock (see exportOnLogClock), or null when unknown. */
  inventoryAt: number | null = null
): StepProgress[] {
  const known = inventoryAt !== null && items.length > 0
  return progressFor(guide, items, done, recentLines).map((row) => {
    const holds = row.items.map((hold) => {
      const looted = lootCount(hold.name, loot, known ? inventoryAt : null)
      if (looted <= 0) return hold
      const have = known ? hold.have + looted : Math.max(hold.have, looted)
      if (have === hold.have) return hold
      return {
        ...hold,
        have,
        match: hold.match === "none" ? "exact" as const : hold.match,
        places: [...hold.places, "Looted"]
      }
    })
    const ready = stepReady(holds)
    const rewardHeld = rewardInHand(row.step, items)
    const manual = Boolean(done[String(row.step.n)])
    const suppressed = Boolean(holdOff[String(row.step.n)])
    const auto = (ready || rewardHeld) && !manual && !suppressed
    return { ...row, items: holds, ready, done: manual || auto, auto, rewardHeld }
  })
}

export interface ParsedChecklistStep {
  title: string
  bullets: string[]
}

/**
 * Pull the wiki Checklist steps the same way the scraper splits them: `===` to `======`
 * headings, or one step per top-level bullet when the checklist has no headings.
 * Titles and bullets have wiki markup removed. The bundled file stays the structured source.
 */
export function parseWikiChecklist(wikitext: string): ParsedChecklistStep[] {
  return checklistSteps(wikitext)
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
      instructions: "",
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

export const EPIC_CREDIT =
  "Quest steps are from the EverQuest Legends Wiki (eqlwiki.com), licensed CC BY-SA 4.0. The data file stays CC BY-SA 4.0. Lorekeeper's code is MIT. Reward names were checked against Daybreak's Rulers of Kunark pages."
