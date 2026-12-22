import { exaltationBase, type ExaltCatalog, type readGear } from "./exaltations"
import type { ProcRow } from "./fold"
import { normalizeItemName, spellKey } from "./text"

/** Fewer tries than this say little about a resist rate. */
export const FEW_TRIES = 10

export interface Tries {
  resists: number
  fires: number
}

export interface ProcValue {
  boss: Tries
  trash: Tries
  /** Damage per second it really added: resists count as zero. */
  dps: number
  /** The same at its boss results: overall procs per minute, boss damage per fire. Null with no boss fire. */
  bossDps: number | null
  trashDps: number | null
  /** What the resisted fires would have added at the average landed fire. */
  lostDps: number
}

/** `ppm` has to be fires per minute of the same stretch the row covers. */
export function procValue(row: Pick<ProcRow, "fires" | "resists" | "damage" | "ppm" | "bossFires" | "bossResists" | "bossDamage">): ProcValue {
  const trash = { fires: Math.max(0, row.fires - row.bossFires), resists: Math.max(0, row.resists - row.bossResists) }
  const perSecond = row.ppm / 60
  const landed = row.fires - row.resists
  return {
    boss: { fires: row.bossFires, resists: row.bossResists },
    trash,
    dps: row.fires > 0 ? (perSecond * row.damage) / row.fires : 0,
    bossDps: row.bossFires > 0 ? (perSecond * row.bossDamage) / row.bossFires : null,
    trashDps: trash.fires > 0 ? (perSecond * Math.max(0, row.damage - row.bossDamage)) / trash.fires : null,
    lostDps: landed > 0 ? (perSecond * (row.resists / row.fires) * row.damage) / landed : 0
  }
}

/** "20% (2 of 10)", or a dash with nothing to count. */
export function resistText(tries: Tries): string {
  if (tries.fires <= 0) return "—"
  return `${Math.round((tries.resists / tries.fires) * 100)}% (${tries.resists} of ${tries.fires})`
}

export function dpsText(value: number | null): string {
  if (value == null) return "—"
  return value > 0 && value < 9.95 ? value.toFixed(1) : Math.round(value).toLocaleString("en-US")
}

/** A proc from an exaltation or a weapon in your export. */
export interface GearProc {
  effect: string
  /** The item the proc comes from. */
  source: string
  /** The worn item it sits on, or where it is stored. */
  on: string
  /** On the item itself, socketed from another item, or not worn. */
  how: "own" | "socketed" | "stored"
  /** The wiki's rate modifier for that weapon, such as "+50%". */
  rate: string | null
  wiki: string
  description: string
  /** Other worn sources of the same proc. The log cannot tell them apart. */
  shared: number
}

/** Rate modifiers from data/procs.json, by proc and item. */
export function procRates(json: unknown): Map<string, string> {
  const out = new Map<string, string>()
  const rows = (json as { weapon_procs?: { proc_name?: unknown; sources?: { item?: unknown; rate_modifier?: unknown }[] }[] } | null)?.weapon_procs
  for (const row of Array.isArray(rows) ? rows : []) {
    for (const source of Array.isArray(row?.sources) ? row.sources : []) {
      if (typeof source?.rate_modifier === "string" && source.rate_modifier && typeof source.item === "string" && typeof row.proc_name === "string") {
        out.set(rateKey(row.proc_name, source.item), source.rate_modifier)
      }
    }
  }
  return out
}

const rateKey = (effect: string, item: string) => `${spellKey(effect)}|${normalizeItemName(item)}`

export function gearProcs(gear: ReturnType<typeof readGear>, catalog: ExaltCatalog, rates: Map<string, string>): GearProc[] {
  const byItem = new Map<string, { effect: ExaltCatalog["effects"][number]; item: string }[]>()
  for (const effect of catalog.effects) {
    if (effect.kind !== "proc") continue
    for (const source of effect.sources) {
      const key = normalizeItemName(source.item)
      byItem.set(key, [...(byItem.get(key) || []), { effect, item: source.item }])
    }
  }
  const out: GearProc[] = []
  const seen = new Set<string>()
  const add = (name: string, slot: string, on: string, how: GearProc["how"]) => {
    for (const { effect, item } of byItem.get(normalizeItemName(name)) || []) {
      const key = `${effect.id}|${normalizeItemName(item)}|${how === "stored" ? "stored" : slot}`
      if (seen.has(key)) continue
      seen.add(key)
      out.push({ effect: effect.name, source: item, on, how, rate: rates.get(rateKey(effect.name, item)) ?? null, wiki: effect.wiki, description: effect.description, shared: 0 })
    }
  }
  const slots = new Map(gear.worn.map((slot) => [slot.slotKey, slot]))
  // An item lists its own exaltation as a socket too, so the item goes first and the copy is dropped.
  for (const slot of gear.worn) add(slot.itemName, slot.slotKey, slot.slotLabel, "own")
  for (const row of gear.owned) {
    if (row.ornament) continue
    const slot = row.slotKey ? slots.get(row.slotKey) : undefined
    if (slot) add(exaltationBase(row.rawName), slot.slotKey, slot.itemName, "socketed")
  }
  const worn = new Set(out.map((row) => `${spellKey(row.effect)}|${normalizeItemName(row.source)}`))
  for (const row of gear.owned) {
    if (row.ornament || row.where === "worn") continue
    const before = out.length
    add(exaltationBase(row.rawName), "", row.place, "stored")
    for (const made of out.splice(before)) if (!worn.has(`${spellKey(made.effect)}|${normalizeItemName(made.source)}`)) out.push(made)
  }
  for (const row of out) if (row.how !== "stored") row.shared = out.filter((other) => other !== row && other.how !== "stored" && spellKey(other.effect) === spellKey(row.effect)).length
  return out
}

/** Your log row for a proc from your gear. A pet's row is not yours. */
export function rowForGearProc(proc: Pick<GearProc, "effect">, rows: readonly ProcRow[]): ProcRow | null {
  const key = spellKey(proc.effect)
  return rows.find((row) => row.ownerKind === "you" && spellKey(row.name) === key) ?? null
}
