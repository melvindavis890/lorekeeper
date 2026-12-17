import { epicNeedIndex, matchesEpicNeed, type EpicGuide } from "./epics"

export interface GearItem {
  name: string
  count: number
  id: number | null
  epic: boolean
  wiki: string | null
  where: "worn" | "bag" | "bank" | "other"
  whereLabel: string
}

export interface GearSocket extends GearItem {
  slot: string
}

export interface BagItem extends GearItem {
  sockets: GearSocket[]
}

export interface WornSlotView {
  key: string
  label: string
  area: string
  empty: boolean
  item: GearItem | null
  sockets: GearSocket[]
}

export interface ContainerView {
  key: string
  label: string
  group: string
  where: "bag" | "bank" | "other"
  empty: boolean
  container: GearItem | null
  items: BagItem[]
}

export interface InventoryLayout {
  total: number
  worn: WornSlotView[]
  bags: ContainerView[]
  bank: ContainerView[]
  other: ContainerView[]
}

const WORN_PLAN: { label: string; area: string }[] = [
  { label: "Charm", area: "charm" },
  { label: "Ear", area: "ear1" },
  { label: "Head", area: "head" },
  { label: "Face", area: "face" },
  { label: "Ear", area: "ear2" },
  { label: "Neck", area: "neck" },
  { label: "Shoulders", area: "shoulder" },
  { label: "Arms", area: "arms" },
  { label: "Back", area: "back" },
  { label: "Wrist", area: "wrist1" },
  { label: "Wrist", area: "wrist2" },
  { label: "Range", area: "range" },
  { label: "Hands", area: "hands" },
  { label: "Primary", area: "primary" },
  { label: "Secondary", area: "secondary" },
  { label: "Fingers", area: "finger1" },
  { label: "Fingers", area: "finger2" },
  { label: "Chest", area: "chest" },
  { label: "Legs", area: "legs" },
  { label: "Feet", area: "feet" },
  { label: "Waist", area: "waist" },
  { label: "Power Source", area: "power" },
  { label: "Ammo", area: "ammo" },
  { label: "Any Slot", area: "any" }
]

interface Node {
  location: string
  name: string
  id: number | null
  count: number
  empty: boolean
  children: Node[]
}

/** A wiki title built from the item name. Empty slots and header rows have no page. */
export function wikiItemUrl(name: string): string | null {
  let base = name.trim()
  if (!base || /^empty$/i.test(base)) return null
  for (let i = 0; i < 4; i++) {
    const next = base.replace(/\s+\+\d+$/i, "").replace(/\s+\((?:Exaltation|Ornamentation)\)$/i, "").trim()
    if (next === base) break
    base = next
  }
  base = base.replace(/^Spell:\s*/i, "").trim()
  if (!base || !/[A-Za-z]/.test(base)) return null
  const title = base.replace(/ /g, "_")
  return `https://eqlwiki.com/${encodeURIComponent(title).replace(/%5F/g, "_")}`
}

export function layoutInventory(text: string): InventoryLayout {
  return finishLayout(parseTree(text))
}

/** Layout a large export without holding the UI for the whole file. */
export async function layoutInventoryAsync(text: string): Promise<InventoryLayout> {
  return finishLayout(await parseTreeAsync(text))
}

function finishLayout(roots: Node[]): InventoryLayout {
  const worn = layoutWorn(roots)
  const used = new Set(roots.filter((node) => wornKey(node.location)))
  const bags = layoutBags(roots, used)
  const bank = layoutBank(roots, used)
  const other = layoutOther(roots, used)
  const layout: InventoryLayout = { total: 0, worn, bags, bank, other }
  layout.total = flattenGear(layout).length
  return layout
}

export function annotateInventory(layout: InventoryLayout, guides: EpicGuide[]): InventoryLayout {
  markGear(layout, epicNeedIndex(guides))
  return layout
}

/** Mark wiki links and epic needs, yielding so a large export does not freeze the UI. */
export async function annotateInventoryAsync(layout: InventoryLayout, guides: EpicGuide[]): Promise<InventoryLayout> {
  const index = epicNeedIndex(guides)
  let n = 0
  const mark = async (item: GearItem | null) => {
    if (!item) return
    item.wiki = wikiItemUrl(item.name)
    item.epic = matchesEpicNeed(item.name, index)
    n++
    if ((n & 2047) === 0) await new Promise<void>((resolve) => setImmediate(resolve))
  }
  for (const slot of layout.worn) {
    await mark(slot.item)
    for (const socket of slot.sockets) await mark(socket)
  }
  for (const box of [...layout.bags, ...layout.bank, ...layout.other]) {
    await mark(box.container)
    for (const item of box.items) {
      await mark(item)
      for (const socket of item.sockets) await mark(socket)
    }
  }
  return layout
}

function markGear(layout: InventoryLayout, index: ReturnType<typeof epicNeedIndex>) {
  const mark = (item: GearItem | null) => {
    if (!item) return
    item.wiki = wikiItemUrl(item.name)
    item.epic = matchesEpicNeed(item.name, index)
  }
  for (const slot of layout.worn) {
    mark(slot.item)
    for (const socket of slot.sockets) mark(socket)
  }
  for (const box of [...layout.bags, ...layout.bank, ...layout.other]) {
    mark(box.container)
    for (const item of box.items) {
      mark(item)
      for (const socket of item.sockets) mark(socket)
    }
  }
}

export function flattenGear(layout: InventoryLayout): GearItem[] {
  const out: GearItem[] = []
  for (const slot of layout.worn) {
    if (slot.item) out.push(slot.item)
    out.push(...slot.sockets)
  }
  for (const box of [...layout.bags, ...layout.bank, ...layout.other]) {
    if (box.container) out.push(box.container)
    for (const item of box.items) {
      out.push(item)
      out.push(...item.sockets)
    }
  }
  return out
}

function parseTree(text: string): Node[] {
  const roots: Node[] = []
  const latest = new Map<string, Node>()
  for (const line of text.split(/\r?\n/)) pushTreeLine(roots, latest, line)
  return roots
}

async function parseTreeAsync(text: string): Promise<Node[]> {
  const roots: Node[] = []
  const latest = new Map<string, Node>()
  const lines = text.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    pushTreeLine(roots, latest, lines[i])
    if ((i & 2047) === 2047) await new Promise<void>((resolve) => setImmediate(resolve))
  }
  return roots
}

function pushTreeLine(roots: Node[], latest: Map<string, Node>, line: string) {
  if (!line.trim()) return
  const parts = line.split("\t")
  if (parts.length < 3) return
  const location = parts[0].trim()
  const name = (parts[1] || "").trim()
  const idRaw = (parts[2] || "").trim()
  if (!location || /^location$/i.test(location) || /^keyring$/i.test(location)) return
  if (/^name$/i.test(name) || /^id$/i.test(idRaw)) return
    const countRaw = parts.length >= 4 ? (parts[3] || "").trim() : ""
    const emptyName = !name || /^empty$/i.test(name)
    const count = countRaw === "" ? (emptyName ? 0 : 1) : Number(countRaw)
    const idNum = Number(idRaw)
    const node: Node = {
      location,
      name: name || "Empty",
      id: Number.isFinite(idNum) && idNum > 0 ? idNum : null,
      count: Number.isFinite(count) ? count : 0,
      empty: emptyName || !Number.isFinite(count) || count <= 0,
      children: []
    }
    const slot = location.match(/^(.*)-Slot(\d+)$/i)
    if (slot && slot[1]) {
      if (!latest.has(slot[1]) && isParentLocation(slot[1])) {
        const parent: Node = { location: slot[1], name: "Empty", id: null, count: 0, empty: true, children: [] }
        roots.push(parent)
        latest.set(slot[1], parent)
      }
      if (latest.has(slot[1])) {
        latest.get(slot[1])!.children.push(node)
        latest.set(location, node)
        return
      }
    }
    const ornament = location.match(/^Equipment-(.+)$/i)
    if (ornament) {
      const parentName = ornament[1].trim().toLowerCase()
      let parent: Node | null = null
      for (let i = roots.length - 1; i >= 0; i--) {
        const root = roots[i]
        if (root.location.toLowerCase() === "equipment" && root.name.trim().toLowerCase() === parentName) {
          parent = root
          break
        }
      }
      if (parent) {
        parent.children.push(node)
        latest.set(location, node)
        return
      }
    }
    roots.push(node)
    latest.set(location, node)
}

function isParentLocation(location: string): boolean {
  if (wornKey(location)) return true
  return /^(?:bank\d+|sharedbank\d*|general\s*\d+|hoard\s*\d+)$/i.test(location)
}

function wornKey(location: string): string | null {
  const key = location.trim().toLowerCase()
  const table: Record<string, string> = {
    charm: "Charm",
    ear: "Ear",
    head: "Head",
    face: "Face",
    neck: "Neck",
    shoulders: "Shoulders",
    arms: "Arms",
    back: "Back",
    wrist: "Wrist",
    range: "Range",
    hands: "Hands",
    primary: "Primary",
    secondary: "Secondary",
    finger: "Fingers",
    fingers: "Fingers",
    chest: "Chest",
    legs: "Legs",
    feet: "Feet",
    waist: "Waist",
    "power source": "Power Source",
    ammo: "Ammo",
    "any slot": "Any Slot"
  }
  return table[key] || null
}

function layoutWorn(roots: Node[]): WornSlotView[] {
  const byLabel = new Map<string, Node[]>()
  for (const node of roots) {
    const label = wornKey(node.location)
    if (!label) continue
    const list = byLabel.get(label)
    if (list) list.push(node)
    else byLabel.set(label, [node])
  }
  const slots: WornSlotView[] = []
  const seen = new Map<string, number>()
  const take = (label: string) => {
    const list = byLabel.get(label)
    if (!list?.length) return null
    return list.shift() || null
  }
  for (const plan of WORN_PLAN) {
    const node = take(plan.label)
    const n = (seen.get(plan.label) || 0) + 1
    seen.set(plan.label, n)
    if (!node) {
      slots.push({ key: `${plan.label}#${n}`, label: plan.label, area: plan.area, empty: true, item: null, sockets: [] })
      continue
    }
    slots.push(wornSlot(node, plan.label, plan.area, n))
  }
  for (const [label, list] of byLabel) {
    for (const node of list) {
      const n = (seen.get(label) || 0) + 1
      seen.set(label, n)
      slots.push(wornSlot(node, label, "", n))
    }
  }
  return slots
}

function wornSlot(node: Node, label: string, area: string, n: number): WornSlotView {
  const whereLabel = `Worn · ${label}`
  return {
    key: `${label}#${n}`,
    label,
    area,
    empty: node.empty,
    item: node.empty ? null : gear(node, "worn", whereLabel),
    sockets: socketsOf(node, "worn", whereLabel)
  }
}

function layoutBags(roots: Node[], used: Set<Node>): ContainerView[] {
  const bags: ContainerView[] = []
  for (let n = 1; n <= 12; n++) {
    const label = `General ${n}`
    const node = roots.find((root) => !used.has(root) && root.location.toLowerCase() === label.toLowerCase())
    if (node) used.add(node)
    bags.push(containerFrom(node || null, label, "Bags", "bag", `Bag · ${label}`))
  }
  return bags
}

function layoutBank(roots: Node[], used: Set<Node>): ContainerView[] {
  const cards: ContainerView[] = []
  const take = (location: string, group: string, label = location) => {
    const node = roots.find((root) => !used.has(root) && root.location.toLowerCase() === location.toLowerCase())
    if (node) used.add(node)
    cards.push(containerFrom(node || null, label, group, "bank", `Bank · ${label}`))
  }
  for (let n = 1; n <= 16; n++) take(`Bank${n}`, "Bank", prettyPlace(`Bank${n}`))
  const extras = roots
    .filter((root) => !used.has(root) && /^bank\d+$/i.test(root.location))
    .sort((a, b) => Number(a.location.replace(/\D/g, "")) - Number(b.location.replace(/\D/g, "")))
  for (const node of extras) {
    used.add(node)
    const card = containerFrom(node, prettyPlace(node.location), "Bank", "bank", `Bank · ${prettyPlace(node.location)}`)
    if (!card.empty) cards.push(card)
  }
  const shared = roots
    .filter((root) => !used.has(root) && /^sharedbank\d*$/i.test(root.location))
    .sort((a, b) => a.location.localeCompare(b.location, undefined, { numeric: true }))
  for (const node of shared) {
    used.add(node)
    const card = containerFrom(node, prettyPlace(node.location), "Shared bank", "bank", `Bank · ${prettyPlace(node.location)}`)
    if (!card.empty) cards.push(card)
  }
  return cards
}

function layoutOther(roots: Node[], used: Set<Node>): ContainerView[] {
  const groups: ContainerView[] = []
  const takeMany = (label: string, group: string, match: (node: Node) => boolean) => {
    const nodes = roots.filter((root) => !used.has(root) && match(root))
    for (const node of nodes) used.add(node)
    const items = nodes.flatMap((node) => itemsOf(node, "other", `Other · ${group === "Personal" ? node.location.replace(/-/g, " ") : label}`))
    if (!items.length) return
    groups.push({
      key: label,
      label,
      group,
      where: "other",
      empty: false,
      container: null,
      items
    })
  }
  takeMany("Equipment", "Equipment", (node) => node.location.toLowerCase() === "equipment")
  takeMany("Personal", "Personal", (node) => /^personal(?:-depot\d+)?$/i.test(node.location))
  takeMany("Augmentation", "Augmentation", (node) => node.location.toLowerCase() === "augmentation")
  const hoards = roots
    .filter((root) => !used.has(root) && /^hoard\s*\d+$/i.test(root.location))
    .sort((a, b) => Number(a.location.replace(/\D/g, "")) - Number(b.location.replace(/\D/g, "")))
  for (const node of hoards) {
    used.add(node)
    const card = containerFrom(node, node.location, "Hoard", "other", `Other · ${node.location}`)
    if (!card.empty) groups.push(card)
  }
  takeMany("Activated", "Activated", (node) => node.location.toLowerCase() === "activated")
  takeMany("Held", "Held", (node) => node.location.toLowerCase() === "held")
  const rest = roots.filter((root) => !used.has(root))
  if (rest.length) {
    for (const node of rest) used.add(node)
    groups.push({
      key: "Other",
      label: "Other",
      group: "Other",
      where: "other",
      empty: false,
      container: null,
      items: rest.flatMap((node) => itemsOf(node, "other", `Other · ${node.location}`))
    })
  }
  return groups.filter((group) => group.container || group.items.length)
}

function containerFrom(node: Node | null, label: string, group: string, where: ContainerView["where"], whereLabel: string): ContainerView {
  if (!node) {
    return { key: label, label, group, where, empty: true, container: null, items: [] }
  }
  const items = node.children.flatMap((child) => itemsOf(child, where, whereLabel))
  const container = node.empty ? null : gear(node, where, whereLabel)
  return {
    key: label,
    label,
    group,
    where,
    empty: !container && items.length === 0,
    container,
    items
  }
}

function itemsOf(node: Node, where: GearItem["where"], whereLabel: string): BagItem[] {
  const sockets = socketsOf(node, where, whereLabel)
  if (node.empty && !sockets.length) return []
  if (node.empty) return sockets.map((socket) => ({ ...socket, sockets: [] }))
  return [{ ...gear(node, where, whereLabel), sockets }]
}

function socketsOf(node: Node, where: GearItem["where"], whereLabel: string): GearSocket[] {
  const out: GearSocket[] = []
  for (const child of node.children) {
    const nested = socketsOf(child, where, whereLabel)
    if (!child.empty) {
      const slot = slotName(child.location)
      out.push({ ...gear(child, where, `${whereLabel} · ${slot}`), slot })
    }
    out.push(...nested)
  }
  return out
}

function gear(node: Node, where: GearItem["where"], whereLabel: string): GearItem {
  return {
    name: node.name,
    count: node.count > 0 ? node.count : 1,
    id: node.id,
    epic: false,
    wiki: wikiItemUrl(node.name),
    where,
    whereLabel
  }
}

function prettyPlace(location: string): string {
  const bank = location.match(/^bank(\d+)$/i)
  if (bank) return `Bank ${bank[1]}`
  const shared = location.match(/^sharedbank(\d*)$/i)
  if (shared) return `Shared bank${shared[1] ? ` ${shared[1]}` : ""}`
  return location
}

function slotName(location: string): string {
  const match = location.match(/-Slot(\d+)$/i)
  return match ? `Slot${match[1]}` : location
}
