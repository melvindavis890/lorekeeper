import type { InventoryItem } from "./inventory"
import { CLASSES, classByCode } from "./spells"
import { normalizeItemName } from "./text"

export const EXALT_KINDS = ["focus", "click", "worn", "proc"] as const
export type ExaltKind = (typeof EXALT_KINDS)[number]

export const CLASS_NAMES = CLASSES.map((row) => row.name)

const PLUS: Record<ExaltKind, number> = { focus: 1, click: 2, worn: 3, proc: 4 }

const WORN_ORDER = [
  "Charm", "Ear", "Head", "Face", "Neck", "Shoulders", "Arms", "Back", "Wrist", "Range",
  "Hands", "Primary", "Secondary", "Fingers", "Chest", "Legs", "Feet", "Waist", "Power Source", "Ammo", "Any Slot"
]

const ROMAN: Record<string, number> = {
  I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6, VII: 7, VIII: 8, IX: 9, X: 10, XI: 11
}

const WORD_RANK: Record<string, number> = { minor: 1, lesser: 2, major: 3, greater: 4, superior: 5 }

/** Higher families win inside a slot. The rank on the effect name breaks ties inside a family. */
const FAMILY: Record<string, number> = {
  "enhancement haste": 240,
  "spell haste": 230,
  "worn haste": 235,
  "improved healing": 220,
  "improved damage": 210,
  "burning affliction": 200,
  "affliction haste": 190,
  "extended enhancement": 180,
  "jedah's conservation": 176,
  "affliction efficiency": 170,
  "improved vampirism": 168,
  "extended range": 160,
  "reanimation efficiency": 150,
  "mana preservation": 174,
  "spirit of wolf": 140,
  "journeymanboots": 130,
  "levitate": 120,
  "levitation": 120,
  "invisibility": 118,
  "gather shadows": 116,
  "ultravision": 110,
  "see invisible": 108
}

const KIND_BASE: Record<ExaltKind, number> = { focus: 80, click: 50, worn: 70, proc: 60 }

export interface ExaltSource {
  item: string
  url: string
  zone: string
  classes: string[]
  slots: string[]
  removed?: boolean
}

export interface ExaltEffect {
  id: string
  name: string
  kind: ExaltKind
  description: string
  wiki: string
  castTime?: string
  sources: ExaltSource[]
}

export interface ExaltSlotInfo {
  id: string
  label: string
  plus: number
  summary: string
}

export interface ExaltCatalog {
  effects: ExaltEffect[]
  slots: ExaltSlotInfo[]
  credit: string
  rules: string[]
}

export interface WornPlanSlot {
  slotKey: string
  slotLabel: string
  itemName: string
  plus: number | null
  location: string
}

export interface OwnedExaltation {
  key: string
  baseName: string
  rawName: string
  ornament: boolean
  where: "worn" | "free"
  slotKey: string | null
  place: string
}

export interface PlanAlternative {
  effectId: string
  effectName: string
  sourceItem: string
  sourceUrl: string
  score: number
  owned: boolean
}

export interface PlanPick {
  slotKey: string
  slotLabel: string
  itemName: string
  plus: number | null
  kind: ExaltKind
  needsPlus: number
  lockedByLevel: boolean
  effectId: string
  effectName: string
  description: string
  wiki: string
  score: number
  sourceItem: string
  sourceUrl: string
  sourceZone: string
  status: "socketed" | "owned" | "get" | "none"
  conflict: string | null
  forced: boolean
  alternatives: PlanAlternative[]
}

export interface ChaseEntry {
  item: string
  url: string
  effect: string
  slot: string
  kind: ExaltKind | ""
  zone: string
  manual?: boolean
}

export interface ExaltBuild {
  name: string
  classes: [string, string, string]
  picks: { slotKey: string; kind: ExaltKind; effectId: string; sourceItem: string }[]
}

export interface ExaltationPlan {
  classes: string[]
  credit: string
  rules: string[]
  build: string | null
  builds: string[]
  classNote: string | null
  picks: PlanPick[]
  counts: { socketed: number; owned: number; get: number; conflicts: number; empty: number }
  chase: ChaseEntry[]
  conflicts: { slotKey: string; slotLabel: string; item: string; reason: string }[]
}

export function canonicalClass(name: string): string | null {
  const found = classByCode(name)
  if (found) return found.name
  const compact = name.toLowerCase().replace(/[^a-z]/g, "")
  return CLASS_NAMES.find((row) => row.toLowerCase().replace(/[^a-z]/g, "") === compact) || null
}

export function classesCover(restriction: string[], trio: string[]): boolean {
  const need = trio.map((name) => canonicalClass(name)).filter((name): name is string => Boolean(name))
  if (!need.length) return false
  if (!restriction.length) return false
  if (restriction.some((name) => name.toUpperCase() === "ALL")) return true
  const have = new Set(restriction.map((name) => canonicalClass(name)).filter((name): name is string => Boolean(name)))
  return need.every((name) => have.has(name))
}

export function missingClasses(restriction: string[], trio: string[]): string[] {
  const need = trio.map((name) => canonicalClass(name)).filter((name): name is string => Boolean(name))
  if (restriction.some((name) => name.toUpperCase() === "ALL")) return []
  const have = new Set(restriction.map((name) => canonicalClass(name)).filter((name): name is string => Boolean(name)))
  return need.filter((name) => !have.has(name))
}

export function slotFits(restriction: string[], wornLabel: string): boolean {
  if (!restriction.length) return false
  if (restriction.some((slot) => /^any(?: slot)?$/i.test(slot))) return true
  return restriction.some((slot) => slot.toLowerCase() === wornLabel.toLowerCase())
}

export function effectFamily(name: string): { family: string; rank: number } {
  const percent = name.match(/(\d+)\s*%/)
  let rank = percent ? Math.max(1, Math.round(Number(percent[1]) / 10)) : 1
  let family = name.trim()
  const roman = family.match(/^(.*\S)\s+([IVX]+)$/i)
  if (roman && ROMAN[roman[2].toUpperCase()]) {
    family = roman[1]
    rank = ROMAN[roman[2].toUpperCase()]
  } else {
    const number = family.match(/^(.*\S)\s+(\d+)$/)
    if (number) {
      family = number[1]
      rank = Number(number[2]) || rank
    } else {
      const word = family.match(/^(.*\S)\s+(minor|lesser|major|greater|superior)$/i)
      if (word) {
        family = word[1]
        rank = WORD_RANK[word[2].toLowerCase()] || rank
      }
    }
  }
  return { family: family.toLowerCase(), rank }
}

export function effectScore(effect: Pick<ExaltEffect, "name" | "kind" | "description" | "castTime">): number {
  const { family, rank } = effectFamily(effect.name)
  let score = FAMILY[family] ?? KIND_BASE[effect.kind]
  if (effect.kind === "proc") {
    const amount = Number((effect.description || "").match(/(\d+)\s+(?:points of\s+)?(?:[a-z]+\s+)?damage/i)?.[1] || 0)
    const heal = Number((effect.description || "").match(/(\d+)\s+(?:points of\s+)?(?:heal|health|hit points)/i)?.[1] || 0)
    score += Math.min(400, Math.max(amount, heal)) / 5
  }
  if (effect.kind === "click" && /instant/i.test(effect.castTime || effect.description || "")) score += 20
  return score + rank * 3
}

export function catalogFromJson(json: unknown): ExaltCatalog {
  const file = json as {
    meta?: { license?: string; disclaimer?: string }
    rules?: string[]
    slots?: ExaltSlotInfo[]
    effects?: ExaltEffect[]
  }
  const effects = (file.effects || []).filter((row) => row && EXALT_KINDS.includes(row.kind) && row.name && row.id)
  return {
    effects,
    slots: Array.isArray(file.slots) ? file.slots : [],
    credit: [file.meta?.license, file.meta?.disclaimer].filter(Boolean).join(" "),
    rules: Array.isArray(file.rules) ? file.rules.filter((row) => typeof row === "string") : []
  }
}

function wornLabel(location: string): string | null {
  const base = location.trim().replace(/(-slot\d+)+$/i, "")
  return WORN_ORDER.find((label) => label.toLowerCase() === base.toLowerCase()) || null
}

function plusOf(name: string): number | null {
  const match = name.match(/\+(\d+)\b/)
  if (!match) return null
  const n = Number(match[1])
  return Number.isFinite(n) ? n : null
}

function ornamentName(name: string): boolean {
  return /\(ornamentation\)$/i.test(name.trim())
}

function exaltationName(name: string): boolean {
  return /\(exaltation\)$/i.test(name.trim()) || ornamentName(name)
}

export function exaltationBase(name: string): string {
  return name.replace(/\s+\((?:exaltation|ornamentation)\)$/i, "").trim()
}

export function readGear(items: InventoryItem[]): { worn: WornPlanSlot[]; owned: OwnedExaltation[] } {
  const byLabel = new Map<string, InventoryItem[]>()
  for (const item of items) {
    if (/-slot\d+/i.test(item.location)) continue
    const label = wornLabel(item.location)
    if (!label) continue
    if (/^empty$/i.test(item.name)) continue
    const list = byLabel.get(label) || []
    list.push(item)
    byLabel.set(label, list)
  }
  const worn: WornPlanSlot[] = []
  const seen = new Map<string, number>()
  const take = (label: string) => {
    const list = byLabel.get(label)
    if (!list?.length) return null
    return list.shift() || null
  }
  for (const label of WORN_ORDER) {
    const item = take(label)
    if (!item) continue
    const n = (seen.get(label) || 0) + 1
    seen.set(label, n)
    worn.push({
      slotKey: `${label}#${n}`,
      slotLabel: label,
      itemName: item.name,
      plus: plusOf(item.name),
      location: item.location
    })
  }
  for (const [label, list] of byLabel) {
    for (const item of list) {
      const n = (seen.get(label) || 0) + 1
      seen.set(label, n)
      worn.push({ slotKey: `${label}#${n}`, slotLabel: label, itemName: item.name, plus: plusOf(item.name), location: item.location })
    }
  }
  const slotByLocation = new Map(worn.map((slot) => [slot.location.toLowerCase(), slot]))
  const owned: OwnedExaltation[] = []
  items.forEach((item, index) => {
    if (!exaltationName(item.name)) return
    const parentLoc = item.location.replace(/-slot\d+$/i, "")
    const parent = slotByLocation.get(parentLoc.toLowerCase())
    const onWorn = Boolean(parent && item.location.toLowerCase().startsWith(`${parent.location.toLowerCase()}-slot`))
    owned.push({
      key: `${item.location}|${index}|${item.name}`,
      baseName: exaltationBase(item.name),
      rawName: item.name,
      ornament: ornamentName(item.name),
      where: onWorn ? "worn" : "free",
      slotKey: onWorn ? parent?.slotKey || null : null,
      place: item.place || item.location
    })
  })
  return { worn, owned }
}

interface Choice {
  effect: ExaltEffect
  source: ExaltSource
  score: number
}

function sameItem(a: string, b: string): boolean {
  return normalizeItemName(exaltationBase(a)) === normalizeItemName(exaltationBase(b))
}

function choicesFor(catalog: ExaltCatalog, kind: ExaltKind, slotLabel: string, trio: string[], owned: OwnedExaltation[]): Choice[] {
  const rows: Choice[] = []
  for (const effect of catalog.effects) {
    if (effect.kind !== kind) continue
    for (const source of effect.sources) {
      if (source.removed) continue
      if (!classesCover(source.classes, trio)) continue
      if (!slotFits(source.slots, slotLabel)) continue
      rows.push({ effect, source, score: effectScore(effect) })
    }
  }
  rows.sort((a, b) => {
    const ownA = owned.some((row) => !row.ornament && sameItem(row.baseName, a.source.item)) ? 1 : 0
    const ownB = owned.some((row) => !row.ornament && sameItem(row.baseName, b.source.item)) ? 1 : 0
    return b.score - a.score || ownB - ownA || a.effect.name.localeCompare(b.effect.name) || a.source.item.localeCompare(b.source.item)
  })
  return rows
}

function holdingFits(holding: OwnedExaltation, effect: ExaltEffect): boolean {
  if (holding.ornament) return false
  if (sameItem(holding.baseName, effect.name)) return true
  return effect.sources.some((source) => sameItem(source.item, holding.baseName))
}

function conflictText(catalog: ExaltCatalog, holding: OwnedExaltation, trio: string[], slotLabel: string): string | null {
  const effects = catalog.effects.filter((effect) => holdingFits(holding, effect))
  if (!effects.length) return null
  const legal = effects.some((effect) => effect.sources.some((source) => sameItem(source.item, holding.baseName) && !source.removed && classesCover(source.classes, trio) && slotFits(source.slots, slotLabel)))
  if (legal) return null
  const sample = effects[0].sources.find((source) => sameItem(source.item, holding.baseName))
  const missing = missingClasses(sample?.classes || [], trio)
  if (missing.length) return `${holding.rawName} locks out ${missing.join(", ")}.`
  if (sample && !slotFits(sample.slots, slotLabel)) return `${holding.rawName} cannot stay in ${slotLabel}.`
  return `${holding.rawName} does not fit this trio.`
}

export interface PlanInput {
  catalog: ExaltCatalog
  items: InventoryItem[]
  classes: string[]
  build?: ExaltBuild | null
  dismissed?: string[]
  extras?: ChaseEntry[]
  /** Pass a gear read cached for this inventory export. Otherwise the items are read here. */
  gear?: { worn: WornPlanSlot[]; owned: OwnedExaltation[] }
}

export function planExaltations(input: PlanInput): ExaltationPlan {
  const trio = input.classes.map((name) => canonicalClass(name) || name).filter(Boolean).slice(0, 3)
  const { worn, owned } = input.gear ?? readGear(input.items)
  const claimed = new Set<string>()
  const drafts: { slot: WornPlanSlot; kind: ExaltKind; choice: Choice | null; forced: boolean; conflict: string | null }[] = []
  for (const slot of worn) {
    for (const kind of EXALT_KINDS) {
      const legal = choicesFor(input.catalog, kind, slot.slotLabel, trio, owned)
      const forcedPick = [...(input.build?.picks || [])].reverse().find((pick) => pick.slotKey === slot.slotKey && pick.kind === kind)
      let choice = legal[0] || null
      let forced = false
      let conflict: string | null = null
      if (forcedPick) {
        const effect = input.catalog.effects.find((row) => row.id === forcedPick.effectId && row.kind === kind)
        const source = effect?.sources.find((row) => sameItem(row.item, forcedPick.sourceItem)) || effect?.sources[0]
        if (effect && source) {
          choice = { effect, source, score: effectScore(effect) }
          forced = true
          if (source.removed) conflict = `${source.item} is marked removed on the wiki.`
          else if (!classesCover(source.classes, trio)) conflict = `${effect.name} locks out ${missingClasses(source.classes, trio).join(", ") || "a class"}.`
          else if (!slotFits(source.slots, slot.slotLabel)) conflict = `${effect.name} cannot be worn in ${slot.slotLabel}.`
        }
      }
      drafts.push({ slot, kind, choice, forced, conflict })
    }
  }
  drafts.sort((a, b) => (b.choice?.score || 0) - (a.choice?.score || 0))
  const picks: PlanPick[] = []
  const conflicts: ExaltationPlan["conflicts"] = []
  for (const draft of drafts) {
    const slotHoldings = owned.filter((row) => row.slotKey === draft.slot.slotKey)
    for (const holding of slotHoldings) {
      const reason = conflictText(input.catalog, holding, trio, draft.slot.slotLabel)
      if (reason && !conflicts.some((row) => row.slotKey === draft.slot.slotKey && row.item === holding.rawName)) {
        conflicts.push({ slotKey: draft.slot.slotKey, slotLabel: draft.slot.slotLabel, item: holding.rawName, reason })
      }
    }
    const needsPlus = PLUS[draft.kind]
    const lockedByLevel = draft.slot.plus != null && draft.slot.plus < needsPlus
    if (!draft.choice) {
      picks.push(emptyPick(draft.slot, draft.kind, needsPlus, lockedByLevel))
      continue
    }
    const matches = (row: OwnedExaltation) => !claimed.has(row.key) && holdingFits(row, draft.choice!.effect)
    const socketed = owned.find((row) => row.slotKey === draft.slot.slotKey && matches(row))
    const free = owned.find((row) => matches(row))
    const used = socketed || free
    if (used) claimed.add(used.key)
    const status = socketed ? "socketed" : free ? "owned" : "get"
    const legal = choicesFor(input.catalog, draft.kind, draft.slot.slotLabel, trio, owned).slice(0, 6)
    picks.push({
      slotKey: draft.slot.slotKey,
      slotLabel: draft.slot.slotLabel,
      itemName: draft.slot.itemName,
      plus: draft.slot.plus,
      kind: draft.kind,
      needsPlus,
      lockedByLevel,
      effectId: draft.choice.effect.id,
      effectName: draft.choice.effect.name,
      description: draft.choice.effect.description,
      wiki: draft.choice.effect.wiki,
      score: draft.choice.score,
      sourceItem: used && status !== "get" ? used.baseName : draft.choice.source.item,
      sourceUrl: draft.choice.source.url,
      sourceZone: draft.choice.source.zone,
      status,
      conflict: draft.conflict,
      forced: draft.forced,
      alternatives: legal.map((row) => ({
        effectId: row.effect.id,
        effectName: row.effect.name,
        sourceItem: row.source.item,
        sourceUrl: row.source.url,
        score: row.score,
        owned: owned.some((have) => !have.ornament && sameItem(have.baseName, row.source.item))
      }))
    })
  }
  const order = new Map(worn.map((slot, index) => [slot.slotKey, index]))
  picks.sort((a, b) => (order.get(a.slotKey) || 0) - (order.get(b.slotKey) || 0) || PLUS[a.kind] - PLUS[b.kind])
  const usable = (pick: PlanPick) => Boolean(pick.effectId) && !pick.conflict
  const counts = {
    socketed: picks.filter((pick) => usable(pick) && pick.status === "socketed").length,
    owned: picks.filter((pick) => usable(pick) && pick.status === "owned").length,
    get: picks.filter((pick) => usable(pick) && pick.status === "get").length,
    conflicts: conflicts.length + picks.filter((pick) => pick.conflict).length,
    empty: picks.filter((pick) => !pick.effectId).length
  }
  const build = input.build?.name || null
  const classNote = build && input.build && !sameTrio(input.build.classes, trio)
    ? `This build was saved for ${input.build.classes.filter(Boolean).join(", ")}. Restrictions below use ${trio.join(", ")}.`
    : null
  const plan: ExaltationPlan = {
    classes: trio,
    credit: input.catalog.credit,
    rules: input.catalog.rules,
    build,
    builds: [],
    classNote,
    picks,
    counts,
    chase: [],
    conflicts
  }
  plan.chase = chaseFromPlan(plan, input.dismissed || [], input.extras || [])
  return plan
}

function emptyPick(slot: WornPlanSlot, kind: ExaltKind, needsPlus: number, lockedByLevel: boolean): PlanPick {
  return {
    slotKey: slot.slotKey,
    slotLabel: slot.slotLabel,
    itemName: slot.itemName,
    plus: slot.plus,
    kind,
    needsPlus,
    lockedByLevel,
    effectId: "",
    effectName: "",
    description: "",
    wiki: "",
    score: 0,
    sourceItem: "",
    sourceUrl: "",
    sourceZone: "",
    status: "none",
    conflict: null,
    forced: false,
    alternatives: []
  }
}

function sameTrio(a: string[], b: string[]): boolean {
  const left = a.map((name) => canonicalClass(name) || name).filter(Boolean)
  const right = b.map((name) => canonicalClass(name) || name).filter(Boolean)
  return left.length === right.length && left.every((name, index) => name === right[index])
}

export function chaseKey(entry: Pick<ChaseEntry, "item" | "kind" | "slot">): string {
  return `${normalizeItemName(entry.item)}|${entry.kind}|${entry.slot}`
}

export function chaseFromPlan(plan: ExaltationPlan, dismissed: string[], extras: ChaseEntry[] = []): ChaseEntry[] {
  const skip = new Set(dismissed.map((key) => key.toLowerCase()))
  const rows: ChaseEntry[] = []
  const seen = new Set<string>()
  for (const pick of plan.picks) {
    if (pick.status !== "get" || !pick.sourceItem || pick.conflict) continue
    const entry: ChaseEntry = {
      item: pick.sourceItem,
      url: pick.sourceUrl,
      effect: pick.effectName,
      slot: pick.slotLabel,
      kind: pick.kind,
      zone: pick.sourceZone
    }
    const key = chaseKey(entry)
    if (skip.has(key.toLowerCase()) || seen.has(key)) continue
    seen.add(key)
    rows.push(entry)
  }
  for (const extra of extras) {
    const key = chaseKey(extra)
    if (seen.has(key)) continue
    seen.add(key)
    rows.push({ ...extra, manual: true })
  }
  return rows
}

export function buildFromPlan(plan: ExaltationPlan, name: string, classes: [string, string, string]): ExaltBuild {
  return {
    name: name.trim(),
    classes,
    picks: plan.picks.filter((pick) => pick.effectId).map((pick) => ({
      slotKey: pick.slotKey,
      kind: pick.kind,
      effectId: pick.effectId,
      sourceItem: pick.sourceItem
    }))
  }
}

export function readBuilds(value: unknown): ExaltBuild[] {
  if (!Array.isArray(value)) return []
  const builds: ExaltBuild[] = []
  for (const row of value) {
    if (!row || typeof row !== "object") continue
    const record = row as Partial<ExaltBuild>
    if (typeof record.name !== "string" || !record.name.trim()) continue
    const classes = Array.isArray(record.classes) ? record.classes.map((name) => String(name)) : []
    while (classes.length < 3) classes.push("")
    const picks = Array.isArray(record.picks) ? record.picks.filter((pick) => pick && typeof pick.effectId === "string" && EXALT_KINDS.includes(pick.kind)).map((pick) => ({
      slotKey: String(pick.slotKey || ""),
      kind: pick.kind,
      effectId: String(pick.effectId),
      sourceItem: String(pick.sourceItem || "")
    })) : []
    builds.push({ name: record.name.trim(), classes: [classes[0], classes[1], classes[2]], picks })
  }
  return builds
}

export function readChase(value: unknown): ChaseEntry[] {
  if (!Array.isArray(value)) return []
  const rows: ChaseEntry[] = []
  for (const row of value) {
    if (!row || typeof row !== "object") continue
    const record = row as Partial<ChaseEntry>
    if (typeof record.item !== "string" || !record.item.trim()) continue
    rows.push({
      item: record.item,
      url: typeof record.url === "string" ? record.url : "",
      effect: typeof record.effect === "string" ? record.effect : "",
      slot: typeof record.slot === "string" ? record.slot : "",
      kind: EXALT_KINDS.includes(record.kind as ExaltKind) ? record.kind as ExaltKind : "",
      zone: typeof record.zone === "string" ? record.zone : "",
      manual: record.manual === true
    })
  }
  return rows
}

export function cloneBuilds(builds: ExaltBuild[] | undefined): ExaltBuild[] {
  return (builds || []).map((build) => ({
    name: build.name,
    classes: [build.classes[0], build.classes[1], build.classes[2]],
    picks: build.picks.map((pick) => ({ ...pick }))
  }))
}

export function cloneChase(rows: ChaseEntry[] | undefined): ChaseEntry[] {
  return (rows || []).map((row) => ({ ...row }))
}
