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
  "Charm", "Power Source", "Fingers", "Finger", "Any Slot"
])

/**
 * `/outputfile inventory` is TSV. The worn and bag tables have
 * Location, Name, ID, Count, Slots. A later KeyRing table repeats a header and
 * then lists Augmentation and Equipment with only Location, Name, ID.
 * Locations nest: `General 1-Slot1-Slot7` is an augment inside a bag item,
 * `Any Slot-Slot7` is an augment, `Bank12` and `SharedBank1` are bank slots,
 * `Personal-Depot4` is the personal depot, `Hoard 3` is the hoard.
 */
export function parseInventory(text: string, updatedAt: number | null = null): InventoryFile {
  const items: InventoryItem[] = []
  for (const line of text.split(/\r?\n/)) pushInventoryLine(items, line)
  return { items, updatedAt }
}

/** Same parse, but the event loop gets a turn every few thousand rows. */
export async function parseInventoryAsync(text: string, updatedAt: number | null = null): Promise<InventoryFile> {
  const items: InventoryItem[] = []
  const lines = text.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    pushInventoryLine(items, lines[i])
    if ((i & 2047) === 2047) await yieldTick()
  }
  return { items, updatedAt }
}

function pushInventoryLine(items: InventoryItem[], line: string) {
  if (!line.trim()) return
  const parts = line.split("\t")
  if (parts.length < 3) return
  const location = parts[0].trim()
  const name = (parts[1] || "").trim()
  const idRaw = (parts[2] || "").trim()
  const countRaw = parts.length >= 4 ? (parts[3] || "").trim() : ""
  if (!name || /^name$/i.test(name) || /^id$/i.test(idRaw)) return
  if (/^empty$/i.test(name)) return
  const count = countRaw === "" ? 1 : Number(countRaw)
  if (!Number.isFinite(count) || count <= 0) return
  const id = Number(idRaw)
  items.push({
    name,
    id: Number.isFinite(id) && id > 0 ? id : null,
    count,
    location,
    place: placeLabel(location)
  })
}

function yieldTick(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve))
}

/** Quest counts skip exaltation copies and the key-ring appearance tables. */
export function countsTowardQuest(item: InventoryItem): boolean {
  if (/\(Exaltation\)/i.test(item.name)) return false
  if (/^KeyRing/i.test(item.location)) return false
  if (/^(?:Augmentation|Equipment)$/i.test(item.location)) return false
  return true
}

export function placeLabel(location: string): string {
  const raw = location.trim()
  const augment = /-Slot\d+$/i.test(raw)
  const base = raw.replace(/(-Slot\d+)+$/i, "")
  if (/^SharedBank/i.test(base)) return `Shared bank (${base})`
  const bank = base.match(/^Bank(\d*)$/i)
  if (bank) return `In bank${bank[1] ? ` (Bank ${bank[1]})` : ""}`
  const bag = base.match(/^General\s*(\d*)$/i)
  if (bag) return `In bags${bag[1] ? ` (General ${bag[1]})` : ""}`
  const hoard = base.match(/^Hoard\s*(\d*)$/i)
  if (hoard) return `In hoard${hoard[1] ? ` (Hoard ${hoard[1]})` : ""}`
  if (/^Personal(?:-Depot\d+)?$/i.test(base)) return "Personal depot"
  if (/^Equipment\b/i.test(base)) return "Equipment"
  if (/^Augmentation$/i.test(base)) return "Augmentation"
  if (/^KeyRing$/i.test(base)) return "Key ring"
  if (/^Held$/i.test(base)) return "Held"
  if (/^Activated$/i.test(base)) return "Activated"
  if (WORN.has(base)) return augment ? `Augment (${base})` : `Worn (${base})`
  return raw
}

/** Upload copies sometimes carry a short hash before .txt. The in-game name does not. */
export function inventoryFileLabel(file: string, character: string, server: string | null): string {
  const base = file.split(/[/\\]/).pop() || file
  const stripped = base.replace(/-Inventory_[0-9a-f]{4,}(\.txt)$/i, "-Inventory$1")
  if (stripped !== base) return stripped
  if (character && character !== "You" && server) return `${character}_${server}-Inventory.txt`
  return base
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
