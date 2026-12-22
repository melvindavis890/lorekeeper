import type { InventoryItem } from "./inventory"
import { normalizeItemName } from "./text"

/**
 * What your motes, fragments, and spare copies can buy.
 *
 * Costs come from data/upgrades.json. The inventory export shows an item's
 * tier and not the experience inside it, so every cost is counted from the
 * start of the tier and is the most you can need.
 */

export interface UpgradeMaterial {
  key: string
  name: string
  kind: "mote" | "fragment"
  points: number
  maxTier: number
}

export interface UpgradeTable {
  /** Experience from each tier to the next. */
  next: number[]
  /** Experience a merged copy gives, by its tier. */
  merges: number[]
  materials: UpgradeMaterial[]
  /** One of these raises an item a whole tier. */
  advance: string
  /** What takes +10 to +11. */
  beyond: string[]
}

export interface MaterialCount {
  name: string
  count: number
}

export interface UpgradeSet {
  id: string
  name: string
  target: number
  items: { slot: string; name: string; tier: number }[]
}

export interface UpgradeState {
  sets: UpgradeSet[]
  wornTarget: number
  /** The set on screen, or "worn". */
  view: string
  /** Items left out of every plan, by name without the tier. */
  skip: string[]
}

export interface UpgradeRow {
  slot: string
  /** Name without its tier. */
  name: string
  tier: number
  /** False for a saved item that is not in the export. */
  found: boolean
  worn: boolean
  skipped: boolean
  /** Spare copies in your bags and bank. */
  copies: number
  /** Points to the next tier. Zero at the target. */
  nextCost: number
  /** Points you hold that work at this tier, up to the cost. */
  nextHave: number
  /** Highest tier if you spent everything on this one item. */
  reach: number
  /** What is still missing for the next tier, and for the target. */
  missingNext: MaterialCount[]
  missingTarget: MaterialCount[]
  /** Its share of the plan for the whole set. */
  planTo: number
  spend: MaterialCount[]
}

export interface UpgradeSetView {
  id: string
  name: string
  target: number
  items: number
  notFound: number
  averageTier: number
  /** Tiers the plan gains, and items it brings to the target. */
  gains: number
  done: number
  /** Points from where the set is now to the target. */
  points: number
  /** Still missing after the plan. */
  missing: MaterialCount[]
}

export interface UpgradeView {
  ready: boolean
  held: (MaterialCount & { points: number; maxTier: number })[]
  advance: MaterialCount
  beyond: MaterialCount[]
  selected: string
  rows: UpgradeRow[]
  sets: UpgradeSetView[]
}

export const MAX_TARGET = 11
const SET_CAP = 12
const ITEM_CAP = 40

export function upgradeTable(json: unknown): UpgradeTable | null {
  const raw = json as { tiers?: { tier: number; next: number | null }[]; merges?: { tier: number; exp: number }[]; materials?: { name: string; kind: "mote" | "fragment"; points: number; max_tier: number }[]; advance?: { name: string }; beyond?: { materials: string[] } } | null
  if (!raw?.tiers || !raw.merges || !raw.materials || !raw.advance || !raw.beyond) return null
  const next: number[] = []
  for (const row of raw.tiers) if (row.next) next[row.tier] = row.next
  const merges: number[] = []
  for (const row of raw.merges) merges[row.tier] = row.exp
  return {
    next,
    merges,
    materials: raw.materials.map((row) => ({ key: materialKey(row.name), name: row.name, kind: row.kind, points: row.points, maxTier: row.max_tier })).sort((a, b) => a.maxTier - b.maxTier || a.points - b.points),
    advance: raw.advance.name,
    beyond: raw.beyond.materials
  }
}

export function defaultUpgradeState(): UpgradeState {
  return { sets: [], wornTarget: 10, view: "worn", skip: [] }
}

export function clampTarget(value: unknown): number {
  const n = Math.round(Number(value))
  return Number.isFinite(n) && value != null ? Math.max(1, Math.min(MAX_TARGET, n)) : 10
}

export function readUpgradeState(value: unknown): UpgradeState {
  const raw = value && typeof value === "object" ? value as Partial<UpgradeState> : {}
  const sets: UpgradeSet[] = []
  for (const row of Array.isArray(raw.sets) ? raw.sets : []) {
    if (!row || typeof row.id !== "string" || typeof row.name !== "string" || !Array.isArray(row.items) || sets.some((set) => set.id === row.id)) continue
    const items = row.items.filter((item) => item && typeof item.slot === "string" && typeof item.name === "string" && Number.isInteger(item.tier) && item.tier >= 0).slice(0, ITEM_CAP)
    if (items.length) sets.push({ id: row.id, name: row.name.slice(0, 40), target: clampTarget(row.target), items: items.map(({ slot, name, tier }) => ({ slot, name, tier })) })
  }
  const kept = sets.slice(-SET_CAP)
  return {
    sets: kept,
    wornTarget: clampTarget(raw.wornTarget),
    view: typeof raw.view === "string" && kept.some((set) => set.id === raw.view) ? raw.view : "worn",
    skip: Array.isArray(raw.skip) ? raw.skip.filter((name): name is string => typeof name === "string").slice(-200) : []
  }
}

/** "Training Blade +5" is Training Blade at tier 5. */
export function splitTier(name: string): { base: string; tier: number } {
  const found = /^(.*?)\s+\+(\d{1,2})$/.exec(name.trim())
  return found ? { base: found[1], tier: Number(found[2]) } : { base: name.trim(), tier: 0 }
}

export function materialKey(name: string): string {
  return normalizeItemName(name).replace(/^an? /, "").replace(/^(mote|fragment)s /, "$1 ")
}

interface Piece {
  slot: string
  base: string
  tier: number
  worn: boolean
}

const EXTRA = /\((?:Exaltation|Ornamentation)\)/i

/** Gear you wear, and every other copy you could merge or upgrade. */
export function readPieces(items: readonly InventoryItem[]): { worn: Piece[]; spare: Piece[] } {
  const worn: Piece[] = []
  const spare: Piece[] = []
  const slots = new Map<string, number>()
  for (const item of items) {
    if (EXTRA.test(item.name)) continue
    const { base, tier } = splitTier(item.name)
    // Gear does not stack. A stack is ammunition, food, or motes.
    if (item.count > 1) continue
    if (item.place.startsWith("Worn")) {
      const nth = (slots.get(item.location) || 0) + 1
      slots.set(item.location, nth)
      worn.push({ slot: nth > 1 ? `${item.location} ${nth}` : item.location, base, tier, worn: true })
    } else if (/^(?:In bags|In bank|Shared bank|Held|Personal depot|In hoard)/.test(item.place) && !/-Slot\d+-Slot\d+$/i.test(item.location)) {
      spare.push({ slot: item.place, base, tier, worn: false })
    }
  }
  return { worn, spare }
}

/** Counts of every upgrade material you hold, bags and bank together. */
export function heldMaterials(items: readonly InventoryItem[], table: UpgradeTable): Map<string, number> {
  const wanted = new Set([...table.materials.map((row) => row.key), materialKey(table.advance), ...table.beyond.map(materialKey)])
  const held = new Map<string, number>()
  for (const item of items) {
    if (/^(?:KeyRing|Augmentation|Equipment)/i.test(item.location)) continue
    const key = materialKey(item.name)
    if (wanted.has(key)) held.set(key, (held.get(key) || 0) + item.count)
  }
  return held
}

interface Progress {
  tier: number
  exp: number
}

/** Copies of one item, as a count per tier. */
type Copies = Map<number, number>

interface Stock {
  held: Map<string, number>
  copies: Copies
}

const copyStock = (stock: Stock): Stock => ({ held: new Map(stock.held), copies: new Map(stock.copies) })

/**
 * One tier up, or null when the stock does not cover it. The stock changes only on success.
 * Points past the tier carry over. A material with a low limit goes first, since it stops working soonest.
 */
function step(table: UpgradeTable, at: Progress, stock: Stock, copiesFirst: boolean): { at: Progress; spent: Map<string, number> } | null {
  const spent = new Map<string, number>()
  if (at.tier === 10) {
    const keys = table.beyond.map(materialKey)
    if (keys.some((key) => !stock.held.get(key))) return null
    table.beyond.forEach((name, i) => {
      stock.held.set(keys[i], (stock.held.get(keys[i]) || 0) - 1)
      spent.set(name, 1)
    })
    return { at: { tier: 11, exp: 0 }, spent }
  }
  const cost = table.next[at.tier]
  if (!cost) return null
  let need = cost - at.exp
  const sources: { name: string; points: number; count: number; maxTier: number; take(n: number): void }[] = []
  const trial = copyStock(stock)
  for (const row of table.materials) {
    const count = trial.held.get(row.key) || 0
    if (count && row.maxTier >= at.tier) sources.push({ name: row.name, points: row.points, count, maxTier: row.maxTier, take: (n) => trial.held.set(row.key, (trial.held.get(row.key) || 0) - n) })
  }
  const spare = [...trial.copies].filter(([tier, count]) => count > 0 && table.merges[tier]).sort((a, b) => a[0] - b[0])
    .map(([tier, count]) => ({ name: `Copy at +${tier}`, points: table.merges[tier], count, take: (n: number) => { trial.copies.set(tier, (trial.copies.get(tier) || 0) - n) } }))
  // Materials at their limit are no use above this tier. Copies fit only this item, so they go before motes another item could take.
  const last = sources.filter((row) => row.maxTier === at.tier)
  const later = sources.filter((row) => row.maxTier > at.tier)
  const order = copiesFirst ? [...last, ...spare, ...later] : [...last, ...later, ...spare]
  if (order.reduce((sum, row) => sum + row.points * row.count, 0) < need) return null
  const use = (row: (typeof order)[number], n: number) => {
    row.take(n)
    row.count -= n
    need -= n * row.points
    spent.set(row.name, (spent.get(row.name) || 0) + n)
  }
  for (const row of order) {
    if (need <= 0) break
    use(row, Math.min(row.count, Math.floor(need / row.points)))
  }
  while (need > 0) {
    // The smallest single source that finishes the tier wastes the least.
    const left = order.filter((row) => row.count > 0).sort((a, b) => a.points - b.points)
    use(left.find((row) => row.points >= need) || left[left.length - 1], 1)
  }
  stock.held = trial.held
  stock.copies = trial.copies
  return { at: settle(table, { tier: at.tier + 1, exp: -need }), spent }
}

/** Points left over can carry an item past the next tier too. */
function settle(table: UpgradeTable, at: Progress): Progress {
  let { tier, exp } = at
  while (tier < 10 && table.next[tier] && exp >= table.next[tier]) exp -= table.next[tier++]
  return { tier, exp: tier >= 10 ? 0 : exp }
}

function climb(table: UpgradeTable, tier: number, target: number, stock: Stock): number {
  let best = tier
  for (const copiesFirst of [false, true]) {
    const mine = copyStock(stock)
    let at: Progress = { tier, exp: 0 }
    while (at.tier < target) {
      const made = step(table, at, mine, copiesFirst)
      if (!made) break
      at = made.at
    }
    best = Math.max(best, at.tier)
  }
  return best
}

/** Motes to farm from here to the target, after using up the stock. Counted in the mote made for each tier. */
function shortfall(table: UpgradeTable, from: Progress, target: number, mine: Stock): Map<string, number> {
  const missing = new Map<string, number>()
  let at = from
  while (at.tier < target) {
    const made = step(table, at, mine, true)
    if (made) {
      at = made.at
      continue
    }
    if (at.tier === 10) {
      for (const name of table.beyond) {
        const key = materialKey(name)
        const have = mine.held.get(key) || 0
        if (have) mine.held.set(key, have - 1)
        else missing.set(name, (missing.get(name) || 0) + 1)
      }
      at = { tier: 11, exp: 0 }
      continue
    }
    const nominal = table.materials.find((row) => row.kind === "mote" && row.maxTier === at.tier)
    if (!nominal) break
    // Everything that still works at this tier goes in, and the rest is what you lack.
    let points = 0
    for (const row of table.materials) {
      const count = mine.held.get(row.key) || 0
      if (count && row.maxTier >= at.tier) {
        points += count * row.points
        mine.held.set(row.key, 0)
      }
    }
    for (const [tier, count] of mine.copies) {
      points += count * (table.merges[tier] || 0)
      mine.copies.set(tier, 0)
    }
    const lack = table.next[at.tier] - at.exp - points
    const count = Math.ceil(lack / nominal.points)
    missing.set(nominal.name, (missing.get(nominal.name) || 0) + count)
    at = settle(table, { tier: at.tier + 1, exp: count * nominal.points - lack })
  }
  return missing
}

interface Target {
  slot: string
  name: string
  tier: number
  found: boolean
  worn: boolean
}

/** Match a saved set to what you own now. Two rings of one name take two different copies. */
function locate(set: UpgradeSet, pieces: { worn: Piece[]; spare: Piece[] }): Target[] {
  const pool = [...pieces.worn, ...[...pieces.spare].sort((a, b) => b.tier - a.tier)]
  const used = new Set<Piece>()
  return set.items.map((item) => {
    const key = normalizeItemName(item.name)
    const found = pool.find((piece) => !used.has(piece) && normalizeItemName(piece.base) === key)
    if (found) used.add(found)
    return { slot: item.slot, name: found?.base ?? item.name, tier: found?.tier ?? item.tier, found: Boolean(found), worn: found?.worn ?? false }
  })
}

function sparesFor(targets: Target[], spare: Piece[]): Map<string, Copies> {
  const out = new Map<string, Copies>()
  for (const piece of spare) {
    const key = normalizeItemName(piece.base)
    const row = out.get(key) || new Map<number, number>()
    row.set(piece.tier, (row.get(piece.tier) || 0) + 1)
    out.set(key, row)
  }
  // The copy you are upgrading is not also a spare.
  for (const target of targets) {
    if (!target.found || target.worn) continue
    const row = out.get(normalizeItemName(target.name))
    if (row) row.set(target.tier, Math.max(0, (row.get(target.tier) || 0) - 1))
  }
  return out
}

const list = (counts: Map<string, number>): MaterialCount[] => [...counts].filter(([, count]) => count > 0).map(([name, count]) => ({ name, count }))

function planSet(table: UpgradeTable, targets: Target[], goal: number, skip: ReadonlySet<string>, held: Map<string, number>, spare: Piece[]) {
  const copies = sparesFor(targets, spare)
  const pool = new Map(held)
  const live = targets.map((target) => ({ target, key: normalizeItemName(target.name), at: { tier: target.tier, exp: 0 } as Progress, spent: new Map<string, number>() }))
  const active = live.filter((row) => !skip.has(row.key) && row.target.found)
  let gains = 0
  // The cheapest tier first, so the same motes buy the most tiers.
  for (;;) {
    let moved = false
    const open = active.filter((row) => row.at.tier < goal).sort((a, b) => cost(table, a.at) - cost(table, b.at))
    for (const row of open) {
      const stock: Stock = { held: pool, copies: copies.get(row.key) || new Map() }
      const made = step(table, row.at, stock, true)
      if (!made) continue
      pool.clear()
      for (const [key, count] of stock.held) pool.set(key, count)
      copies.set(row.key, stock.copies)
      gains += made.at.tier - row.at.tier
      row.at = made.at
      for (const [name, count] of made.spent) row.spent.set(name, (row.spent.get(name) || 0) + count)
      moved = true
      break
    }
    if (!moved) break
  }
  const missing = new Map<string, number>()
  let points = 0
  let rest = new Map(pool)
  for (const row of live) {
    if (skip.has(row.key)) continue
    for (let tier = row.target.tier; tier < Math.min(goal, 10); tier++) points += table.next[tier] || 0
    // Leftovers that could not finish a tier still count toward the first items that take them.
    const stock: Stock = { held: rest, copies: copies.get(row.key) || new Map() }
    for (const [name, count] of shortfall(table, row.at, goal, stock)) missing.set(name, (missing.get(name) || 0) + count)
    rest = stock.held
    copies.set(row.key, stock.copies)
  }
  return { live, gains, points, missing: ordered(table, missing), done: active.filter((row) => row.at.tier >= goal).length }
}

const cost = (table: UpgradeTable, at: Progress) => (at.tier === 10 ? 1024 : (table.next[at.tier] || Infinity) - at.exp)

function ordered(table: UpgradeTable, counts: Map<string, number>): MaterialCount[] {
  const rank = (name: string) => {
    const at = table.materials.findIndex((row) => row.name === name)
    return at < 0 ? 100 : at
  }
  return list(counts).sort((a, b) => rank(a.name) - rank(b.name))
}

export function emptyUpgradeView(): UpgradeView {
  return { ready: false, held: [], advance: { name: "", count: 0 }, beyond: [], selected: "worn", rows: [], sets: [] }
}

export function buildUpgrades(table: UpgradeTable, items: readonly InventoryItem[], state: UpgradeState): UpgradeView {
  const pieces = readPieces(items)
  const held = heldMaterials(items, table)
  const skip = new Set(state.skip)
  const worn: Target[] = pieces.worn.map((piece) => ({ slot: piece.slot, name: piece.base, tier: piece.tier, found: true, worn: true }))
  const all = [{ id: "worn", name: "Worn now", goal: state.wornTarget, targets: worn }, ...state.sets.map((set) => ({ id: set.id, name: set.name, goal: set.target, targets: locate(set, pieces) }))]
  const selected = all.find((set) => set.id === state.view) || all[0]
  let rows: UpgradeRow[] = []
  const sets = all.map((set): UpgradeSetView => {
    const plan = planSet(table, set.targets, set.goal, skip, held, pieces.spare)
    if (set === selected) rows = plan.live.map((row) => describe(table, row, set.goal, skip, held, sparesFor(set.targets, pieces.spare).get(row.key) || new Map()))
    const counted = set.targets.filter((target) => !skip.has(normalizeItemName(target.name)))
    return {
      id: set.id,
      name: set.name,
      target: set.goal,
      items: counted.length,
      notFound: counted.filter((target) => !target.found).length,
      averageTier: counted.length ? counted.reduce((sum, target) => sum + target.tier, 0) / counted.length : 0,
      gains: plan.gains,
      done: plan.done,
      points: plan.points,
      missing: plan.missing
    }
  })
  const count = (name: string) => held.get(materialKey(name)) || 0
  return {
    ready: true,
    held: table.materials.filter((row) => count(row.name) > 0).map((row) => ({ name: row.name, count: count(row.name), points: row.points, maxTier: row.maxTier })),
    advance: { name: table.advance, count: count(table.advance) },
    beyond: table.beyond.map((name) => ({ name, count: count(name) })),
    selected: selected.id,
    rows,
    sets
  }
}

function describe(table: UpgradeTable, row: { target: Target; key: string; at: Progress; spent: Map<string, number> }, goal: number, skip: ReadonlySet<string>, held: Map<string, number>, copies: Copies): UpgradeRow {
  const { target } = row
  const stock: Stock = { held, copies }
  const from: Progress = { tier: target.tier, exp: 0 }
  const open = target.tier < goal
  const nextCost = open && target.tier < 10 ? table.next[target.tier] || 0 : 0
  let have = 0
  for (const material of table.materials) if (material.maxTier >= target.tier) have += (held.get(material.key) || 0) * material.points
  for (const [tier, count] of copies) have += count * (table.merges[tier] || 0)
  return {
    slot: target.slot,
    name: target.name,
    tier: target.tier,
    found: target.found,
    worn: target.worn,
    skipped: skip.has(row.key),
    copies: [...copies.values()].reduce((sum, count) => sum + count, 0),
    nextCost,
    nextHave: Math.min(nextCost, have),
    reach: open ? climb(table, target.tier, goal, stock) : target.tier,
    missingNext: open ? ordered(table, shortfall(table, from, target.tier + 1, copyStock(stock))) : [],
    missingTarget: open ? ordered(table, shortfall(table, from, goal, copyStock(stock))) : [],
    planTo: row.at.tier,
    spend: list(row.spent)
  }
}

/** Save the gear you wear now as a set. A name you already used is replaced. */
export function saveWornSet(state: UpgradeState, name: string, items: readonly InventoryItem[]): UpgradeState {
  const label = name.trim().slice(0, 40)
  const worn = readPieces(items).worn
  if (!label || !worn.length) return state
  const have = state.sets.find((set) => set.name.toLowerCase() === label.toLowerCase())
  const used = new Set(state.sets.map((set) => set.id))
  let n = 1
  while (used.has(`set${n}`)) n++
  const set: UpgradeSet = { id: have?.id ?? `set${n}`, name: label, target: have?.target ?? state.wornTarget, items: worn.map((piece) => ({ slot: piece.slot, name: piece.base, tier: piece.tier })) }
  const sets = have ? state.sets.map((row) => (row === have ? set : row)) : [...state.sets, set].slice(-SET_CAP)
  return { ...state, sets, view: set.id }
}
