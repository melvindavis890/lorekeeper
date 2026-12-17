import type { SpellFile, SpellRecord } from "./loadout"
import { LEVEL_CAP } from "./loadout"

export const CLASSES = [
  { name: "Bard", code: "BRD" },
  { name: "Beastlord", code: "BST" },
  { name: "Berserker", code: "BER" },
  { name: "Cleric", code: "CLR" },
  { name: "Druid", code: "DRU" },
  { name: "Enchanter", code: "ENC" },
  { name: "Magician", code: "MAG" },
  { name: "Monk", code: "MNK" },
  { name: "Necromancer", code: "NEC" },
  { name: "Paladin", code: "PAL" },
  { name: "Ranger", code: "RNG" },
  { name: "Rogue", code: "ROG" },
  { name: "Shadow Knight", code: "SHD" },
  { name: "Shaman", code: "SHM" },
  { name: "Warrior", code: "WAR" },
  { name: "Wizard", code: "WIZ" }
] as const

export const DEFAULT_TRIO = ["Shadow Knight", "Necromancer", "Shaman"]

export function classByCode(code: string) {
  const key = code.toLowerCase()
  return CLASSES.find((c) => c.code.toLowerCase() === key || c.name.toLowerCase().replace(/[^a-z]/g, "") === key.replace(/[^a-z]/g, "")) ?? null
}

/** Spells at the current level cap. Ranks 56–60 stay in the file and stay out of this list. */
export function spellsWithinCap(file: SpellFile, className: string, level: number): SpellRecord[] {
  const data = file.classes[className]
  if (!data) return []
  const cap = file.level_cap?.value ?? LEVEL_CAP
  return data.spells.filter((s) => !s.above_current_cap && s.level <= Math.min(level, cap))
}

export function spellsAboveCap(file: SpellFile, className: string): SpellRecord[] {
  return (file.classes[className]?.spells || []).filter((s) => s.above_current_cap)
}
