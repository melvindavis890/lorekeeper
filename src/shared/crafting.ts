import type { InventoryItem } from "./inventory"
import { normalizeItemName } from "./text"

/**
 * What the items in your bags and bank can make.
 *
 * Recipes come from data/recipes.json. Worn gear, upgraded (+N) items,
 * exaltations, and anything socketed are never offered up as components.
 */

export interface RecipeItem {
  url?: string
  no_trade?: boolean
  attunable?: boolean
  drops?: string[]
  drops_total?: number
  sold?: string[]
  sold_total?: number
}

interface RawRecipe {
  product: string
  skill: string
  trivial: number | null
  yields: number
  era?: string
  in: string[]
  parts: { any: string[]; count: number; how?: string[]; kept?: "always" | "success" | "failure" }[]
}

export interface RecipeBook {
  recipes: RawRecipe[]
  items: Map<string, RecipeItem>
  /** Tools the wiki says come back, by name key. */
  tools: Set<string>
}

export interface CraftPart {
  /** The item you hold for it, or the first one that works. */
  name: string
  need: number
  have: number
  /** It comes back after the combine. */
  tool: boolean
  places: string[]
  /** Other items that would do. */
  others: string[]
}

export interface CraftMissing {
  name: string
  others: string[]
  short: number
  how: string[]
  drops: string[]
  moreDrops: number
  sold: string[]
  moreSold: number
  /** The missing item is itself something you can make now. */
  craftable: boolean
  noTrade: boolean
  url: string | null
}

export interface CraftRow {
  /** Stable across redraws. */
  id: string
  product: string
  url: string | null
  skill: string
  trivial: number | null
  yields: number
  era: string | null
  stations: string[]
  /** Combines your components cover. Zero when one is missing. */
  times: number
  parts: CraftPart[]
  missing: CraftMissing | null
  warnings: string[]
}

export interface CraftView {
  ready: boolean
  now: CraftRow[]
  away: CraftRow[]
  nowTotal: number
  awayTotal: number
}

export const CRAFT_CAP = 300
export const emptyCraftView = (): CraftView => ({ ready: false, now: [], away: [], nowTotal: 0, awayTotal: 0 })

/** The game stops at Kunark. Recipes from later eras cannot be made yet. */
const LATER = new Set(["Velious", "Luclin"])

export function recipeBook(json: unknown): RecipeBook {
  const raw = json as { recipes?: RawRecipe[]; items?: Record<string, RecipeItem> } | null
  const recipes = (Array.isArray(raw?.recipes) ? raw.recipes : []).filter((row) => row && typeof row.product === "string" && Array.isArray(row.parts) && row.parts.length > 0)
  const items = new Map(Object.entries(raw?.items || {}).map(([name, item]) => [normalizeItemName(name), item]))
  // Some recipe pages forget to say that the hammer comes back. The other pages settle it.
  const seen = new Map<string, { kept: number; all: number }>()
  for (const recipe of recipes) for (const part of recipe.parts) for (const name of part.any) {
    const row = seen.get(normalizeItemName(name)) || { kept: 0, all: 0 }
    row.all++
    if (part.kept === "always") row.kept++
    seen.set(normalizeItemName(name), row)
  }
  return { recipes, items, tools: new Set([...seen].filter(([, row]) => row.kept * 2 > row.all).map(([key]) => key)) }
}

interface Held {
  name: string
  count: number
  places: Set<string>
  depot: boolean
  other: boolean
}

/** Loose items in bags, bank, shared bank, and the tradeskill depot. */
export function looseItems(items: readonly InventoryItem[]): Map<string, Held> {
  const out = new Map<string, Held>()
  for (const item of items) {
    const depot = item.place === "Personal depot"
    if (!depot && !/^(?:In bags|In bank|Shared bank)/.test(item.place)) continue
    if (/-Slot\d+-Slot\d+$/i.test(item.location) || /\s\+\d+$/.test(item.name) || /\((?:Exaltation|Ornamentation)\)/i.test(item.name)) continue
    const key = normalizeItemName(item.name)
    const row = out.get(key) || { name: item.name, count: 0, places: new Set<string>(), depot: false, other: false }
    row.count += item.count
    row.places.add(depot ? "Tradeskill depot" : item.place.replace(/^In /, "").replace(/^./, (c) => c.toUpperCase()))
    if (depot) row.depot = true
    else row.other = true
    out.set(key, row)
  }
  return out
}

interface Match {
  parts: CraftPart[]
  short: { part: RawRecipe["parts"][number]; need: number; have: number }[]
  times: number
}

function match(book: RecipeBook, recipe: RawRecipe, held: Map<string, Held>): Match {
  const parts: CraftPart[] = []
  const short: Match["short"] = []
  // One stack cannot fill two parts of the same recipe.
  const used = new Map<string, number>()
  const free = (name: string) => {
    const key = normalizeItemName(name)
    return Math.max(0, (held.get(key)?.count || 0) - (used.get(key) || 0))
  }
  let times = Infinity
  // Parts with one choice go first, so a part with several takes what is left.
  for (const part of [...recipe.parts].sort((a, b) => a.any.length - b.any.length)) {
    const name = part.any.reduce((best, next) => (free(next) > free(best) ? next : best), part.any[0])
    const key = normalizeItemName(name)
    const have = free(name)
    const tool = part.kept === "always" || book.tools.has(key)
    if (have < part.count) short.push({ part, need: part.count, have })
    if (!tool) times = Math.min(times, Math.floor(have / part.count))
    used.set(key, (used.get(key) || 0) + Math.min(have, part.count))
    parts.push({ name, need: part.count, have, tool, places: [...(held.get(key)?.places || [])], others: part.any.filter((other) => other !== name) })
  }
  return { parts, short, times: short.length ? 0 : times === Infinity ? 1 : times }
}

function warningsFor(book: RecipeBook, recipe: RawRecipe, parts: CraftPart[], held: Map<string, Held>): string[] {
  const out: string[] = []
  const product = book.items.get(normalizeItemName(recipe.product))
  if (product?.no_trade) out.push(`${recipe.product} is No Trade. You cannot trade or sell it to another player.`)
  if (product?.attunable) out.push(`${recipe.product} can be attuned. Trade or sell it before it attunes to you.`)
  for (const part of parts) {
    const key = normalizeItemName(part.name)
    const item = book.items.get(key)
    if (!part.have || !item) continue
    if (item.attunable && held.get(key)?.other) out.push(`${part.name} can be attuned. One you got in a trade may already be attuned to you, and an attuned item cannot go into the tradeskill depot.`)
    if (item.no_trade && !part.tool) out.push(`${part.name} is No Trade, so another character cannot give you more.`)
  }
  return out
}

export function buildCrafting(book: RecipeBook, items: readonly InventoryItem[]): CraftView {
  const held = looseItems(items)
  const matched = book.recipes.filter((recipe) => !LATER.has(recipe.era || "")).map((recipe) => ({ recipe, ...match(book, recipe, held) }))
  const makes = new Set(matched.filter((row) => !row.short.length).map((row) => normalizeItemName(row.recipe.product)))
  const now: CraftRow[] = []
  const away: { row: CraftRow; rank: number }[] = []
  const ids = new Map<string, number>()
  for (const { recipe, parts, short, times } of matched) {
    if (short.length > 1) continue
    // Holding only a tool, or nothing, is not close to anything.
    const own = parts.filter((part) => part.have >= part.need && !part.tool).length
    if (short.length && !own && !short[0].have) continue
    const base = `${normalizeItemName(recipe.product)}|${recipe.skill}`
    const nth = (ids.get(base) || 0) + 1
    ids.set(base, nth)
    const row: CraftRow = {
      id: `${base}|${nth}`,
      product: recipe.product,
      url: safeUrl(book.items.get(normalizeItemName(recipe.product))?.url),
      skill: recipe.skill,
      trivial: recipe.trivial,
      yields: recipe.yields,
      era: recipe.era ?? null,
      stations: recipe.in,
      times,
      parts,
      missing: null,
      warnings: warningsFor(book, recipe, parts, held)
    }
    if (!short.length) {
      now.push(row)
      continue
    }
    const { part, need, have } = short[0]
    const name = parts.find((other) => part.any.includes(other.name) && other.have < other.need)?.name ?? part.any[0]
    const item = book.items.get(normalizeItemName(name))
    const how = part.how || []
    row.missing = {
      name,
      others: part.any.filter((other) => other !== name),
      short: need - have,
      how,
      drops: item?.drops || [],
      moreDrops: Math.max(0, (item?.drops_total || 0) - (item?.drops?.length || 0)),
      sold: item?.sold || [],
      moreSold: Math.max(0, (item?.sold_total || 0) - (item?.sold?.length || 0)),
      craftable: part.any.some((other) => makes.has(normalizeItemName(other))),
      noTrade: Boolean(item?.no_trade),
      url: safeUrl(item?.url)
    }
    away.push({ row, rank: (row.missing.craftable ? 0 : row.missing.sold.length || how.includes("Bought") ? 1 : 2) * 100 - own })
  }
  now.sort((a, b) => a.skill.localeCompare(b.skill) || (b.trivial ?? 0) - (a.trivial ?? 0) || a.product.localeCompare(b.product))
  away.sort((a, b) => a.rank - b.rank || a.row.product.localeCompare(b.row.product))
  return { ready: true, now: now.slice(0, CRAFT_CAP), away: away.slice(0, CRAFT_CAP).map(({ row }) => row), nowTotal: now.length, awayTotal: away.length }
}

function safeUrl(url: string | undefined): string | null {
  return url?.startsWith("https://eqlwiki.com/") ? url : null
}
