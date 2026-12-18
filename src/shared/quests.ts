import type { EpicGuide } from "./epics"
import { lootCount, lootTotals, matchItemName, type LootTick } from "./epics"
import { normalizeItemName } from "./text"
import { zonesEquivalent } from "./zones"

export interface QuestItemRef {
  name: string
  role: string
}

export interface QuestRecord {
  id: string
  name: string
  url: string
  givers: string[]
  zones: string[]
  velious: boolean
  unimplemented: boolean
  items: QuestItemRef[]
}

export interface QuestFile {
  quests: QuestRecord[]
  credit: string
}

export interface QuestQuery {
  text?: string
  zone?: string
  giver?: string
  item?: string
  includeVelious?: boolean
}

export interface QuestProgress {
  pins: string[]
  done: Record<string, boolean>
  itemDone: Record<string, Record<string, boolean>>
  itemHold: Record<string, Record<string, boolean>>
}

const ROLE_LABEL: Record<string, string> = {
  reward: "Reward",
  mentioned_on_quest_page: "Mentioned",
  listed_in_item_relatedquests: "Related",
  epic_required_item: "Required",
  epic_step_reward: "Step reward",
  epic_final_reward: "Epic reward",
  sky_test_required_item: "Sky test",
  sky_test_reward: "Sky reward",
  key_required: "Required",
  key_reward: "Reward"
}

export function roleLabel(role: string): string {
  return ROLE_LABEL[role] || role || "Mentioned"
}

export function emptyQuestProgress(): QuestProgress {
  return { pins: [], done: {}, itemDone: {}, itemHold: {} }
}

export function questsFromJson(json: unknown): QuestFile {
  const file = json as { meta?: { license?: string }; quests?: QuestRecord[] }
  const quests = Array.isArray(file.quests) ? file.quests.filter((quest) => quest && quest.id && quest.name) : []
  return { quests, credit: file.meta?.license || "" }
}

export function questIdFromGuide(guide: EpicGuide): string {
  return `key-${guide.class.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`
}

/** Kunark key guides join the browser without replacing the class epics. */
export function withKeyQuests(quests: QuestRecord[], guides: EpicGuide[]): QuestRecord[] {
  const extra: QuestRecord[] = guides.map((guide) => ({
    id: questIdFromGuide(guide),
    name: guide.epic_name || guide.class,
    url: guide.source_urls[0] || "",
    givers: [...new Set(guide.steps.map((step) => step.npc).filter(Boolean))],
    zones: [...new Set(guide.steps.flatMap((step) => step.zone.split(/[;,]/).map((zone) => zone.trim()).filter(Boolean)))],
    velious: false,
    unimplemented: false,
    items: guide.steps.flatMap((step) => [
      ...(step.required_items || []).map((item) => ({ name: item.name, role: "key_required" })),
      ...(step.reward_items || []).map((name) => ({ name, role: "key_reward" }))
    ])
  }))
  const ids = new Set(quests.map((quest) => quest.id))
  return [...extra.filter((quest) => !ids.has(quest.id)), ...quests]
}

function haystack(quest: QuestRecord): string {
  return [quest.name, quest.zones.join(" "), quest.givers.join(" "), quest.items.map((item) => item.name).join(" ")].join(" ").toLowerCase()
}

export function questMatchesZone(quest: QuestRecord, zone: string): boolean {
  const current = zone.trim()
  if (!current) return false
  return quest.zones.some((entry) => {
    return entry.split(/[;,]/).some((part) => {
      const name = part.trim()
      if (!name) return false
      if (zonesEquivalent(name, current)) return true
      return name.toLowerCase().includes(current.toLowerCase())
    })
  })
}

export function searchQuests(quests: QuestRecord[], query: QuestQuery): QuestRecord[] {
  const text = (query.text || "").trim().toLowerCase()
  const zone = (query.zone || "").trim().toLowerCase()
  const giver = (query.giver || "").trim().toLowerCase()
  const item = (query.item || "").trim().toLowerCase()
  return quests.filter((quest) => {
    if (quest.velious && query.includeVelious !== true) {
      const searching = Boolean(text || zone || giver || item)
      if (query.includeVelious === false || !searching) return false
    }
    if (text && !haystack(quest).includes(text)) return false
    if (zone && !quest.zones.some((name) => name.toLowerCase().includes(zone)) && !questMatchesZone(quest, query.zone || "")) return false
    if (giver && !quest.givers.some((name) => name.toLowerCase().includes(giver))) return false
    if (item && !quest.items.some((row) => row.name.toLowerCase().includes(item))) return false
    return true
  })
}

export function itemKey(name: string): string {
  return normalizeItemName(name)
}

function obtained(name: string, loot: LootTick[], inventory: { name: string }[], totals?: Map<string, number>): boolean {
  if (inventory.some((item) => {
    const how = matchItemName(name, item.name)
    return how === "exact" || how === "alias"
  })) return true
  return lootCount(name, loot, null, totals) > 0
}

export interface QuestItemView {
  name: string
  role: string
  done: boolean
  auto: boolean
}

export interface QuestView {
  id: string
  name: string
  url: string
  givers: string[]
  zones: string[]
  velious: boolean
  pinned: boolean
  done: boolean
  items: QuestItemView[]
  have: number
  total: number
}

export function questViews(
  quests: QuestRecord[],
  progress: QuestProgress,
  loot: LootTick[],
  inventory: { name: string }[]
): QuestView[] {
  const totals = lootTotals(loot)
  return quests.map((quest) => {
    const manual = progress.itemDone[quest.id] || {}
    const held = progress.itemHold[quest.id] || {}
    const items = quest.items.map((item) => {
      const key = itemKey(item.name)
      const auto = obtained(item.name, loot, inventory, totals) && !held[key]
      const marked = Boolean(manual[key]) && !held[key]
      return { name: item.name, role: roleLabel(item.role), done: marked || auto, auto: auto && !marked }
    })
    const have = items.filter((item) => item.done).length
    return {
      id: quest.id,
      name: quest.name,
      url: quest.url,
      givers: quest.givers,
      zones: quest.zones,
      velious: quest.velious,
      pinned: progress.pins.includes(quest.id),
      done: Boolean(progress.done[quest.id]),
      items,
      have,
      total: items.length
    }
  })
}

export function togglePin(progress: QuestProgress, id: string): QuestProgress {
  const pins = progress.pins.includes(id) ? progress.pins.filter((row) => row !== id) : [...progress.pins, id]
  return { ...progress, pins }
}

export function setQuestDone(progress: QuestProgress, id: string, done: boolean): QuestProgress {
  return { ...progress, done: { ...progress.done, [id]: done } }
}

export function setQuestItem(progress: QuestProgress, id: string, name: string, done: boolean): QuestProgress {
  const key = itemKey(name)
  const itemDone = { ...(progress.itemDone[id] || {}) }
  const itemHold = { ...(progress.itemHold[id] || {}) }
  if (done) {
    itemDone[key] = true
    delete itemHold[key]
  } else {
    delete itemDone[key]
    itemHold[key] = true
  }
  return { ...progress, itemDone: { ...progress.itemDone, [id]: itemDone }, itemHold: { ...progress.itemHold, [id]: itemHold } }
}

function flagBag(input: unknown): Record<string, boolean> {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {}
  const out: Record<string, boolean> = {}
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) if (value === true) out[key] = true
  return out
}

function nestedBag(input: unknown): Record<string, Record<string, boolean>> {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {}
  const out: Record<string, Record<string, boolean>> = {}
  for (const [id, row] of Object.entries(input as Record<string, unknown>)) out[id] = flagBag(row)
  return out
}

export function readQuestProgress(value: unknown): QuestProgress {
  if (!value || typeof value !== "object" || Array.isArray(value)) return emptyQuestProgress()
  const record = value as Partial<QuestProgress>
  return {
    pins: Array.isArray(record.pins) ? record.pins.filter((id) => typeof id === "string" && id) : [],
    done: flagBag(record.done),
    itemDone: nestedBag(record.itemDone),
    itemHold: nestedBag(record.itemHold)
  }
}

export function cloneQuestProgress(progress: QuestProgress | undefined): QuestProgress {
  const row = progress || emptyQuestProgress()
  const copy = (bag: Record<string, Record<string, boolean>>) => {
    const next: Record<string, Record<string, boolean>> = {}
    for (const [id, flags] of Object.entries(bag || {})) next[id] = { ...flags }
    return next
  }
  return {
    pins: [...(row.pins || [])],
    done: { ...(row.done || {}) },
    itemDone: copy(row.itemDone || {}),
    itemHold: copy(row.itemHold || {})
  }
}

export function normalizeQuestProgress(value: unknown): QuestProgress {
  return readQuestProgress(value)
}
