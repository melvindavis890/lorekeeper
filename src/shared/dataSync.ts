import type { SpellFile } from "./loadout"
import { spellKey } from "./text"
import { DATA_SCHEMA } from "./version"

export const DATA_FILES = ["spells.json", "ranks.json", "procs.json", "epics.json", "stacking.json"] as const

export function schemaAccepts(value: unknown, supported = DATA_SCHEMA): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false
  return (value as { schema?: unknown }).schema === supported
}

export function payloadOk(name: string, value: unknown): boolean {
  if (name === "schema.json") return schemaAccepts(value)
  if (name === "epics.json") return Array.isArray(value) && value.length > 0 && typeof value[0] === "object"
  if (name === "spells.json") {
    return !!value && typeof value === "object" && !Array.isArray(value) && !!(value as { classes?: unknown }).classes
  }
  if (name === "procs.json" || name === "ranks.json" || name === "stacking.json") {
    return !!value && typeof value === "object" && !Array.isArray(value)
  }
  return false
}

/** Newer Buff Lines data replaces stacking groups on matching buffs. Unknown buffs stay unknown. */
export function overlayStacking(spells: SpellFile, stacking: unknown): SpellFile {
  if (!stacking || typeof stacking !== "object" || Array.isArray(stacking)) return spells
  const groups = (stacking as { groups?: unknown }).groups
  if (!Array.isArray(groups)) return spells
  const byName = new Map<string, { groups: string[]; bonus: Record<string, string> }>()
  for (const group of groups) {
    if (!group || typeof group !== "object") continue
    const row = group as { group?: unknown; line?: unknown; members?: unknown }
    const gname = String(row.group || row.line || "")
    if (!gname || !Array.isArray(row.members)) continue
    for (const member of row.members) {
      if (!member || typeof member !== "object") continue
      const spell = String((member as { spell?: unknown }).spell || "")
      if (!spell) continue
      const key = spellKey(spell)
      const found = byName.get(key) || { groups: [], bonus: {} }
      if (!found.groups.includes(gname)) found.groups.push(gname)
      const bonus = (member as { listed_bonus?: unknown }).listed_bonus
      if (typeof bonus === "string" && bonus) found.bonus[gname] = bonus
      byName.set(key, found)
    }
  }
  for (const klass of Object.values(spells.classes || {})) {
    for (const spell of klass.spells || []) {
      if (!spell.buff) continue
      const found = byName.get(spellKey(spell.name))
      if (!found) continue
      spell.buff.stacking_groups = found.groups
      spell.buff.stacking_listed_bonus = found.bonus
      spell.buff.stacking_status = "listed"
    }
  }
  return spells
}
