import { normalizeItemName } from "./text"

export interface InventoryItem {
  name: string
  id: number | null
  count: number
  location: string
  place: string
}

export interface InventoryFile {
  items: InventoryItem[]
  updatedAt: number | null
}

const WORN = new Set([
  "Ear", "Head", "Face", "Neck", "Shoulders", "Arms", "Back", "Wrist", "Range",
  "Hands", "Primary", "Secondary", "Chest", "Legs", "Feet", "Waist", "Ammo",
  "Charm", "Power Source", "Fingers", "Finger"
])

export function parseInventory(text: string, updatedAt: number | null = null): InventoryFile {
  const items: InventoryItem[] = []
  const lines = text.split(/\r?\n/)
  for (const line of lines) {
    if (!line.trim()) continue
    const parts = line.split("\t")
    if (parts.length < 4) continue
    const [location, name, idRaw, countRaw] = parts
    if (location === "Location" && name === "Name") continue
    if (!name || /^empty$/i.test(name)) continue
    const count = Number(countRaw)
    if (!Number.isFinite(count) || count <= 0) continue
    const id = Number(idRaw)
    items.push({
      name: name.trim(),
      id: Number.isFinite(id) && id > 0 ? id : null,
      count,
      location: location.trim(),
      place: placeLabel(location.trim())
    })
  }
  return { items, updatedAt }
}

export function placeLabel(location: string): string {
  const base = location.split("-")[0].trim()
  if (/^SharedBank/i.test(base)) return "Shared bank"
  const bank = base.match(/^Bank(\d*)$/i)
  if (bank) return `In bank${bank[1] ? ` (Bank ${bank[1]})` : ""}`
  const bag = base.match(/^General\s*(\d*)$/i)
  if (bag) return `In bags${bag[1] ? ` (General ${bag[1]})` : ""}`
  if (WORN.has(base)) return `Worn (${base})`
  return location
}

export function inventoryAgeHours(updatedAt: number | null, now = Date.now()): number | null {
  if (!updatedAt) return null
  return (now - updatedAt) / 36e5
}

/** Spellbook files are one spell name per line, or a TSV. Ranks are stripped by the caller. */
export function parseSpellbook(text: string): string[] {
  const names: string[] = []
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || /^name\b/i.test(trimmed) || trimmed.startsWith("#")) continue
    const cell = trimmed.split("\t")[0].replace(/^\d+\s+/, "").trim()
    if (cell && !/^empty$/i.test(cell)) names.push(cell)
  }
  return names
}
