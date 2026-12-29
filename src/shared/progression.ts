import { activeAaTemplates, parseAaText } from "./aa"
import { classesCover, slotFits } from "./exaltations"
import { PLAY_GAP_MS, type LootRow } from "./fold"
import { placeLabel, type InventoryItem } from "./inventory"
import { wikiItemUrl, type InventoryLayout } from "./inventoryLayout"
import type { LogEvent } from "./parse"
import { normalizeItemName } from "./text"
import { keepInstance, preferZone, zoneLabel, type ZoneHit } from "./zones"

/** Gaps longer than this are not active play. This is not an experience formula. */
export const ACTIVE_GAP_MS = 120_000

export const TRADESKILLS = [
  "Alchemy",
  "Baking",
  "Blacksmithing",
  "Brewing",
  "Fishing",
  "Fletching",
  "Jewelry Making",
  "Make Poison",
  "Pottery",
  "Research",
  "Tailoring",
  "Tinkering"
] as const

export const PROGRESS_NOTE =
  "XP events are solo, party, and raid experience lines. Reward experience is not counted. Active time is gaps of 2 minutes or less between log lines. No experience formula is applied. Tradeskill caps are not in the bundled wiki data. Equip slots are shown only when the exaltation catalog lists the item."

const UNKNOWN = "Unknown zone"
const FRESH_CAP = 30
const BAGGED_CAP = 40
const RECENT_CAP = 40

const TRADE_KEY = new Map<string, string>(TRADESKILLS.map((name) => [name.toLowerCase(), name]))

const MONTHS: Record<string, string> = {
  Jan: "01", Feb: "02", Mar: "03", Apr: "04", May: "05", Jun: "06",
  Jul: "07", Aug: "08", Sep: "09", Oct: "10", Nov: "11", Dec: "12"
}

export interface ProgressSummary {
  xpEvents: number
  xpPct: number
  xpLosses: number
  aa: number
  levelUps: number
  levelDowns: number
  activeMs: number
}

export interface ProgressRow extends ProgressSummary {
  key: string
  label: string
}

export type ProgressSortKey = "label" | "xp" | "pct" | "aa" | "levels" | "losses" | "active"

export interface MoteZoneCount {
  zone: string
  count: number
}

export interface MoteRow {
  name: string
  kind: "mote" | "fragment"
  worn: number
  bags: number
  bank: number
  owned: number
  session: number
  today: number
  total: number
  zones: MoteZoneCount[]
}

export interface SkillGain {
  name: string
  t: number
  stamp: string
  zone: string
  level: number
}

export interface SkillRow {
  name: string
  highest: number | null
  session: number
  today: number
  recent: SkillGain[]
}

export interface GearSlotRow {
  label: string
  area: string
  empty: boolean
  name: string | null
  count: number
  wiki: string | null
  slots: string[]
}

export interface GearPick {
  name: string
  count: number
  where: string
  slots: string[]
  wiki: string | null
  zone: string
  t: number
  inSession: boolean
  openSlot: boolean
}

export interface GearBoard {
  slots: GearSlotRow[]
  bagged: GearPick[]
  fresh: GearPick[]
  note: string
}

export interface ProgressionSnapshot {
  stamp: string
  revision: number
  sessionStart: number
  today: ProgressSummary
  session: ProgressSummary
  all: ProgressSummary
  days: ProgressRow[]
  zones: ProgressRow[]
  motes: MoteRow[]
  skills: SkillRow[]
  gear: GearBoard
  activeGapMs: number
  note: string
}

export interface EquipOption {
  classes: string[]
  slots: string[]
}

export interface EquipHint {
  url: string | null
  options: EquipOption[]
}

export interface OwnedCurrency {
  name: string
  worn: number
  bags: number
  bank: number
}

export interface ProgressViewInput {
  today: string
  inventory: InventoryItem[]
  gear: InventoryLayout | null
  loot: LootRow[]
  classes: string[]
  hints: Map<string, EquipHint>
  inventoryPrompt: string | null
  /** Bumped on every inventory load or gear rebuild. Identity checks cover swaps the counter has not seen yet. */
  inventoryRevision: number
}

interface Tally {
  xpEvents: number
  xpPct: number
  xpLosses: number
  aa: number
  levelUps: number
  levelDowns: number
  activeMs: number
  motes: Map<string, number>
}

/** Calendar day from an EverQuest log stamp, which is already local time. */
export function logDay(stamp: string): string {
  const match = stamp.match(/^[A-Za-z]{3} ([A-Za-z]{3})\s+(\d{1,2}) \d{2}:\d{2}:\d{2} (\d{4})$/)
  if (!match) return ""
  const month = MONTHS[match[1]]
  if (!month) return ""
  return `${match[3]}-${month}-${match[2].padStart(2, "0")}`
}

/** Local calendar day for the machine clock. `today` on the progress view uses this. */
export function localDay(ms: number): string {
  const date = new Date(ms)
  if (Number.isNaN(date.getTime())) return ""
  const month = String(date.getMonth() + 1).padStart(2, "0")
  const day = String(date.getDate()).padStart(2, "0")
  return `${date.getFullYear()}-${month}-${day}`
}

export function canonicalTradeskill(name: string): string | null {
  return TRADE_KEY.get(name.trim().toLowerCase()) ?? null
}

/** Merge key for a mote or fragment. Strips the leading article and the same punctuation as item lookup. */
export function currencyKey(name: string): string {
  return normalizeItemName(name)
}

/** Display name: the inventory spelling, without a leading "a" or "an". */
export function currencyLabel(name: string): string {
  return name.trim().replace(/^(?:a|an)\s+/i, "").trim()
}

/**
 * Progression motes and fragments only. The normalized name has to start with
 * "mote(s) of" or "fragment(s) of", so a quest item such as "Torn Fragment of Parchment" is not counted.
 */
export function currencyKind(name: string): "mote" | "fragment" | null {
  const key = currencyKey(name)
  if (/^motes? of /.test(key)) return "mote"
  if (/^fragments? of /.test(key)) return "fragment"
  return null
}

export function holdingPlace(location: string): "worn" | "bags" | "bank" | null {
  const place = placeLabel(location)
  if (place.startsWith("Worn") || place.startsWith("Augment")) return "worn"
  if (place.startsWith("In bags")) return "bags"
  if (place.startsWith("In bank") || place.startsWith("Shared bank")) return "bank"
  return null
}

export function ownedCurrencies(items: InventoryItem[]): Map<string, OwnedCurrency> {
  const map = new Map<string, OwnedCurrency>()
  for (const item of items) {
    if (!currencyKind(item.name) || item.count <= 0) continue
    const place = holdingPlace(item.location)
    if (!place) continue
    const key = currencyKey(item.name)
    const row = map.get(key) || { name: currencyLabel(item.name), worn: 0, bags: 0, bank: 0 }
    row[place] += item.count
    map.set(key, row)
  }
  return map
}

export function looseAaGain(body: string): number {
  const text = body.trim()
  const plural = text.match(/^You have gained (\d+) ability points?(?:\(s\))?!?\s+You now have (\d+) ability points?(?:\(s\))?\.$/i)
  if (plural) return Number(plural[1])
  const single = text.match(/^You have gained an ability point!?\s+You now have (\d+) ability points?(?:\(s\))?\.$/i)
  if (single) return 1
  return 0
}

export function perHour(count: number, activeMs: number): number | null {
  if (activeMs < 1000 || count < 0) return null
  return (count * 3_600_000) / activeMs
}

export function sortProgressRows(rows: ProgressRow[], key: ProgressSortKey, dir: 1 | -1): ProgressRow[] {
  const value = (row: ProgressRow): number | string => {
    if (key === "label") return row.label
    if (key === "xp") return row.xpEvents
    if (key === "pct") return row.xpPct
    if (key === "aa") return row.aa
    if (key === "levels") return row.levelUps
    if (key === "losses") return row.xpLosses
    return row.activeMs
  }
  return [...rows].sort((a, b) => {
    const left = value(a)
    const right = value(b)
    const cmp = typeof left === "string" ? left.localeCompare(String(right)) : left - Number(right)
    if (cmp) return cmp * dir
    return a.label.localeCompare(b.label)
  })
}

/** Empty when nothing has skill-ups yet. The grid always lists every tradeskill once one has. */
export function tradeskillBoard(skills: SkillRow[], query: string): { state: "empty" | "filtered" | "list"; rows: SkillRow[] } {
  if (!skills.some((row) => row.highest != null)) return { state: "empty", rows: [] }
  const rows = skills.filter((row) => matchesQuery(row.name, query))
  if (!rows.length) return { state: "filtered", rows: [] }
  return { state: "list", rows }
}

export function matchesQuery(text: string, query: string): boolean {
  const needle = query.trim().toLowerCase()
  return !needle || text.toLowerCase().includes(needle)
}

export function buildEquipIndex(effects: { sources?: { item?: string; classes?: string[]; slots?: string[]; url?: string; removed?: boolean }[] }[]): Map<string, EquipHint> {
  const map = new Map<string, EquipHint>()
  for (const effect of effects) {
    for (const source of effect.sources || []) {
      if (!source || source.removed || !source.item || !source.slots?.length) continue
      const key = normalizeItemName(source.item)
      if (!key) continue
      let hint = map.get(key)
      if (!hint) {
        hint = { url: source.url || null, options: [] }
        map.set(key, hint)
      }
      hint.options.push({ classes: [...(source.classes || [])], slots: [...source.slots] })
      if (!hint.url && source.url) hint.url = source.url
    }
  }
  return map
}

export function slotsFor(hint: EquipHint, classes: string[]): string[] {
  const known = classes.map((name) => name.trim()).filter(Boolean)
  const slots: string[] = []
  for (const option of hint.options) {
    if (known.length && !classesCover(option.classes, known)) continue
    for (const slot of option.slots) {
      if (slot && !slots.some((have) => have.toLowerCase() === slot.toLowerCase())) slots.push(slot)
    }
  }
  return slots
}

export function emptyProgression(): ProgressionSnapshot {
  return {
    stamp: "",
    revision: 0,
    sessionStart: 0,
    today: blankSummary(),
    session: blankSummary(),
    all: blankSummary(),
    days: [],
    zones: [],
    motes: [],
    skills: [],
    gear: { slots: [], bagged: [], fresh: [], note: "" },
    activeGapMs: ACTIVE_GAP_MS,
    note: ""
  }
}

export class ProgressionBook {
  private revision = 0
  private all = new Map<string, Tally>()
  private session = new Map<string, Tally>()
  private leading = new Map<string, Tally>()
  private sessionLeading = blankTally()
  private seenZone = false
  private zone = ""
  private place: ZoneHit | null = null
  private firstZone = ""
  private lastZone = ""
  private lastT = 0
  private lastDay = ""
  private firstT = 0
  private sessionStart = 0
  /** A break or a login inside this pass began another session, so older lines are not part of it. */
  private rolled = false
  private saw = false
  private startedLogin = false
  private flushed = false
  private skills = new Map<string, number>()
  private skillDay = new Map<string, number>()
  private skillSession = new Map<string, number>()
  private recentSkills: SkillGain[] = []
  private moteLabels = new Map<string, string>()
  private cached: ProgressionSnapshot | null = null
  private cacheKey = ""
  private gearBoard: GearBoard | null = null
  private gearKey = ""
  private gearObject: InventoryLayout | null | undefined = undefined
  private inventoryObject: InventoryItem[] | undefined = undefined
  private lootObject: LootRow[] | undefined = undefined

  constructor(private character = "You") {}

  get firstStampT(): number {
    return this.firstT
  }

  get lastStampT(): number {
    return this.lastT
  }

  get openedWithLogin(): boolean {
    return this.startedLogin
  }

  get endZone(): string {
    return this.zone
  }

  /** Same 30 minute silence the fight session uses, unless this pass opened on a login line. */
  continuousWith(older: ProgressionBook): boolean {
    if (this.rolled) return false
    const liveFirst = this.firstT
    const olderLast = older.lastT
    return olderLast > 0 && liveFirst > 0 && liveFirst >= olderLast && liveFirst - olderLast < PLAY_GAP_MS && !this.startedLogin
  }

  /** A timestamped line that is not its own progression event. It still counts toward active time. */
  touch(t: number, stamp: string) {
    this.clock(t, stamp)
  }

  note(ev: LogEvent) {
    if (ev.kind === "login") {
      const first = !this.saw
      this.clock(ev.t, ev.stamp)
      if (first) this.startedLogin = true
      else if (this.sessionStart !== ev.t) this.rollSession(ev.t)
      return
    }
    if (ev.kind === "zone") {
      this.place = ev.zone
      this.setZone(zoneLabel(ev.zone))
    }
    else if (ev.kind === "who" && this.isYou(ev.name)) {
      const hit = preferZone(ev.zone, ev.shortName)
      if (hit) {
        this.place = keepInstance(this.place, hit)
        this.setZone(zoneLabel(this.place))
      }
    }
    this.clock(ev.t, ev.stamp)
    this.record(ev)
  }

  /**
   * Lines from before the first zone stay in Unknown zone.
   * A pass that opened on a login line is the exception: those lines belong to the first zone entered after login.
   */
  sealLeading() {
    if (this.flushed) return
    const zone = this.startedLogin && this.firstZone ? this.firstZone : UNKNOWN
    this.flushLeading(zone)
    this.dirty()
  }

  absorb(older: ProgressionBook, continuous: boolean) {
    older.sealLeading()
    const backfill = this.startedLogin && this.firstZone
      ? this.firstZone
      : !this.startedLogin && older.zone
        ? older.zone
        : UNKNOWN
    this.flushLeading(backfill)
    for (const [key, row] of older.all) addInto(this.take(this.all, key), row)
    for (const [name, level] of older.skills) this.skills.set(name, Math.max(this.skills.get(name) || 0, level))
    for (const [key, count] of older.skillDay) this.skillDay.set(key, (this.skillDay.get(key) || 0) + count)
    this.recentSkills = [...older.recentSkills, ...this.recentSkills].sort((a, b) => a.t - b.t).slice(-RECENT_CAP)
    for (const [key, label] of older.moteLabels) this.rememberLabel(key, label)
    if (continuous) {
      for (const [zone, row] of older.session) addInto(this.take(this.session, zone), row)
      for (const [name, count] of older.skillSession) this.skillSession.set(name, (this.skillSession.get(name) || 0) + count)
      if (older.sessionStart && (!this.sessionStart || older.sessionStart < this.sessionStart)) this.sessionStart = older.sessionStart
    }
    if (!this.seenZone && older.zone && !this.startedLogin) {
      this.zone = older.zone
      this.place = older.place
      this.seenZone = true
      if (!this.firstZone) this.firstZone = older.zone
      this.lastZone = older.zone
    }
    if (older.firstT && (!this.firstT || older.firstT < this.firstT)) this.firstT = older.firstT
    this.dirty()
  }

  view(input: ProgressViewInput): ProgressionSnapshot {
    const activeSeconds = this.displayedActiveSeconds()
    const last = input.loot.length ? input.loot[input.loot.length - 1] : undefined
    const key = [
      this.revision,
      activeSeconds,
      input.today,
      this.sessionStart,
      input.classes.join("\u0001"),
      input.hints.size,
      input.inventoryRevision,
      input.loot.length,
      last?.t ?? 0,
      last?.item ?? "",
      last?.count ?? 0,
      input.inventoryPrompt || ""
    ].join("\u0002")
    if (
      this.cached &&
      this.cacheKey === key &&
      this.gearObject === input.gear &&
      this.inventoryObject === input.inventory &&
      this.lootObject === input.loot
    ) return this.cached
    const gear = this.cachedGear(input, last)
    this.cacheKey = key
    this.gearObject = input.gear
    this.inventoryObject = input.inventory
    this.lootObject = input.loot
    this.cached = this.build(input, key, gear)
    return this.cached
  }

  private cachedGear(input: ProgressViewInput, last: LootRow | undefined): GearBoard {
    const key = [
      input.inventoryRevision,
      input.classes.join("\u0001"),
      input.hints.size,
      input.loot.length,
      last?.t ?? 0,
      last?.item ?? "",
      last?.count ?? 0,
      this.sessionStart,
      input.inventoryPrompt || ""
    ].join("\u0002")
    if (
      this.gearBoard &&
      this.gearKey === key &&
      this.gearObject === input.gear &&
      this.inventoryObject === input.inventory &&
      this.lootObject === input.loot
    ) return this.gearBoard
    this.gearBoard = buildGearBoard({
      gear: input.gear,
      loot: input.loot,
      classes: input.classes,
      hints: input.hints,
      sessionStart: this.sessionStart,
      inventoryPrompt: input.inventoryPrompt
    })
    this.gearKey = key
    this.gearObject = input.gear
    this.inventoryObject = input.inventory
    this.lootObject = input.loot
    return this.gearBoard
  }

  private displayedActiveSeconds(): number {
    let ms = 0
    for (const row of this.all.values()) ms += row.activeMs
    for (const row of this.leading.values()) ms += row.activeMs
    return Math.round(ms / 1000)
  }

  private build(input: ProgressViewInput, stamp: string, gear: GearBoard): ProgressionSnapshot {
    const days = new Map<string, Tally>()
    const zones = new Map<string, Tally>()
    const drops = new Map<string, Drop>()
    const addAll = (day: string, zone: string, row: Tally) => {
      addInto(takeMap(days, day), row)
      addInto(takeMap(zones, zone), row)
      addDrops(drops, row, day, zone, input.today, false)
    }
    for (const [key, row] of this.all) {
      const [day, zone] = splitKey(key)
      addAll(day, zone, row)
    }
    for (const [day, row] of this.leading) addAll(day, UNKNOWN, row)
    for (const [zone, row] of this.session) addDrops(drops, row, "", zone, input.today, true)
    if (busy(this.sessionLeading)) addDrops(drops, this.sessionLeading, "", UNKNOWN, input.today, true)

    const owned = ownedCurrencies(input.inventory)
    const names = new Set<string>([...owned.keys(), ...drops.keys()])
    const motes: MoteRow[] = [...names].sort((a, b) => a.localeCompare(b)).map((key) => {
      const hold = owned.get(key) || { name: this.moteLabels.get(key) || key, worn: 0, bags: 0, bank: 0 }
      const drop = drops.get(key) || { total: 0, session: 0, today: 0, zones: new Map() }
      const kind = currencyKind(hold.name) || "mote"
      return {
        name: hold.name,
        kind,
        worn: hold.worn,
        bags: hold.bags,
        bank: hold.bank,
        owned: hold.worn + hold.bags + hold.bank,
        session: drop.session,
        today: drop.today,
        total: drop.total,
        zones: [...drop.zones.entries()]
          .map(([zone, count]) => ({ zone, count }))
          .sort((a, b) => b.count - a.count || a.zone.localeCompare(b.zone))
      }
    })

    return {
      stamp,
      revision: this.revision,
      sessionStart: this.sessionStart,
      today: summaryOf(days.get(input.today)),
      session: summaryOf(sumMap(this.session, busy(this.sessionLeading) ? this.sessionLeading : null)),
      all: summaryOf(sumMap(days, null)),
      days: [...days.entries()].map(([label, row]) => rowOf(label, row)),
      zones: [...zones.entries()].map(([label, row]) => rowOf(label, row)),
      motes,
      skills: tradeskillRows(this.skills, this.skillSession, this.skillDay, this.recentSkills, input.today),
      gear,
      activeGapMs: ACTIVE_GAP_MS,
      note: PROGRESS_NOTE
    }
  }

  private clock(t: number, stamp: string) {
    if (!t || t < 0) return
    const day = logDay(stamp) || this.lastDay
    if (!this.saw) {
      this.saw = true
      this.firstT = t
      this.sessionStart = t
      this.lastT = t
      this.lastDay = day
      this.lastZone = this.seenZone ? this.zone : ""
      return
    }
    if (t < this.lastT) return
    const gap = t - this.lastT
    if (gap >= PLAY_GAP_MS) this.rollSession(t)
    else if (gap > 0 && gap <= ACTIVE_GAP_MS && this.lastDay) {
      const nextDay = day || this.lastDay
      if (nextDay !== this.lastDay) this.splitActive(this.lastDay, nextDay, this.lastZone, gap, stamp)
      else this.addActive(this.lastDay, this.lastZone, gap)
    }
    this.lastT = t
    if (day) this.lastDay = day
    this.lastZone = this.seenZone ? this.zone : ""
  }

  private record(ev: LogEvent) {
    if (ev.kind === "xp") {
      if (ev.lost) this.edit((row) => { row.xpLosses += 1 })
      else if (!ev.reward) {
        this.edit((row) => {
          row.xpEvents += 1
          if (ev.pct) row.xpPct += ev.pct
        })
      }
      return
    }
    if (ev.kind === "aa") {
      const gained = aaGained(ev.text)
      if (gained > 0) this.edit((row) => { row.aa += gained })
      return
    }
    if (ev.kind === "level") {
      this.edit((row) => { row.levelUps += 1 })
      return
    }
    if (ev.kind === "level-down") {
      this.edit((row) => { row.levelDowns += 1 })
      return
    }
    if (ev.kind === "skill") {
      const name = canonicalTradeskill(ev.skill)
      if (!name || !this.lastDay) return
      this.skills.set(name, Math.max(this.skills.get(name) || 0, ev.level))
      const dayKey = `${name}\t${this.lastDay}`
      this.skillDay.set(dayKey, (this.skillDay.get(dayKey) || 0) + 1)
      this.skillSession.set(name, (this.skillSession.get(name) || 0) + 1)
      this.recentSkills.push({
        name,
        level: ev.level,
        t: ev.t,
        stamp: ev.stamp,
        zone: this.seenZone ? this.zone : ""
      })
      if (this.recentSkills.length > RECENT_CAP) this.recentSkills.shift()
      this.dirty()
      return
    }
    if (ev.kind === "loot" && currencyKind(ev.item) && ev.count > 0) {
      const key = currencyKey(ev.item)
      this.rememberLabel(key, currencyLabel(ev.item))
      this.edit((row) => row.motes.set(key, (row.motes.get(key) || 0) + ev.count))
    }
  }

  private rememberLabel(key: string, label: string) {
    const prev = this.moteLabels.get(key)
    if (!prev || prev === key) this.moteLabels.set(key, label)
  }

  private splitActive(beforeDay: string, afterDay: string, zone: string, gap: number, stamp: string) {
    const after = timeOfDayMs(stamp)
    if (after == null || after > gap) {
      this.addActive(beforeDay, zone, gap)
      return
    }
    const before = gap - after
    if (before > 0) this.addActive(beforeDay, zone, before)
    if (after > 0) this.addActive(afterDay, zone, after)
  }

  private edit(fn: (row: Tally) => void) {
    if (!this.lastDay) return
    if (!this.seenZone || !this.zone) {
      fn(this.take(this.leading, this.lastDay))
      fn(this.sessionLeading)
    } else {
      fn(this.take(this.all, `${this.lastDay}\t${this.zone}`))
      fn(this.take(this.session, this.zone))
    }
    this.dirty()
  }

  private addActive(day: string, zone: string, ms: number) {
    if (!day || ms <= 0) return
    if (!zone) {
      this.take(this.leading, day).activeMs += ms
      this.sessionLeading.activeMs += ms
    } else {
      this.take(this.all, `${day}\t${zone}`).activeMs += ms
      this.take(this.session, zone).activeMs += ms
    }
  }

  private setZone(label: string) {
    if (!label) return
    if (!this.firstZone) this.firstZone = label
    this.seenZone = true
    this.zone = label
  }

  private rollSession(t: number) {
    this.session.clear()
    this.sessionLeading = blankTally()
    this.skillSession.clear()
    this.sessionStart = t
    this.rolled = true
    this.dirty()
  }

  private flushLeading(zone: string) {
    if (this.flushed) return
    this.flushed = true
    const label = zone || UNKNOWN
    for (const [day, row] of this.leading) addInto(this.take(this.all, `${day}\t${label}`), row)
    this.leading.clear()
    if (busy(this.sessionLeading)) {
      addInto(this.take(this.session, label), this.sessionLeading)
      this.sessionLeading = blankTally()
    }
    for (const gain of this.recentSkills) if (!gain.zone) gain.zone = label
  }

  private take(map: Map<string, Tally>, key: string): Tally {
    return takeMap(map, key)
  }

  private isYou(name: string): boolean {
    const value = name.toLowerCase()
    return value === "you" || value === "your" || value === this.character.toLowerCase()
  }

  private dirty() {
    this.revision += 1
    this.cached = null
  }
}

export function buildGearBoard(input: {
  gear: InventoryLayout | null
  loot: LootRow[]
  classes: string[]
  hints: Map<string, EquipHint>
  sessionStart: number
  inventoryPrompt: string | null
}): GearBoard {
  const slots: GearSlotRow[] = []
  const emptyLabels: string[] = []
  if (input.gear) {
    for (const slot of input.gear.worn) {
      const name = slot.item?.name || null
      const hint = name ? input.hints.get(normalizeItemName(name)) : undefined
      const known = hint ? slotsFor(hint, input.classes) : []
      const empty = !slot.item
      slots.push({
        label: slot.label,
        area: slot.area,
        empty,
        name,
        count: slot.item?.count || 0,
        wiki: slot.item?.wiki || (name ? wikiItemUrl(name) : null),
        slots: known
      })
      if (empty) emptyLabels.push(slot.label)
    }
  }
  const bagged = new Map<string, GearPick>()
  if (input.gear) {
    for (const box of [...input.gear.bags, ...input.gear.bank]) {
      for (const item of box.items) rememberPick(bagged, item.name, item.count, item.whereLabel, item.wiki, "", 0, false, input, emptyLabels)
    }
  }
  const fresh = new Map<string, GearPick>()
  for (let i = input.loot.length - 1; i >= 0; i--) {
    const row = input.loot[i]
    if (row.disposition === "sold" || row.disposition === "collections") continue
    if (fresh.size >= FRESH_CAP && !fresh.has(row.item.trim())) continue
    const inSession = input.sessionStart > 0 && row.t >= input.sessionStart
    rememberPick(fresh, row.item, row.count, "Loot", null, row.zone || "", row.t, inSession, input, emptyLabels)
  }
  let note = ""
  if (!input.gear) note = input.inventoryPrompt || "Run /outputfile inventory to show worn slots, bags, and the bank."
  else if (input.hints.size === 0) note = "The exaltation catalog did not load, so looted and bagged items are not marked with equip slots."
  return {
    slots,
    bagged: [...bagged.values()].slice(0, BAGGED_CAP),
    fresh: [...fresh.values()].sort((a, b) => b.t - a.t).slice(0, FRESH_CAP),
    note
  }
}

function rememberPick(
  map: Map<string, GearPick>,
  name: string,
  count: number,
  where: string,
  wiki: string | null,
  zone: string,
  t: number,
  inSession: boolean,
  input: { classes: string[]; hints: Map<string, EquipHint> },
  emptyLabels: string[]
) {
  const trimmed = name.trim()
  if (!trimmed || currencyKind(trimmed) || /\((?:Exaltation|Ornamentation)\)/i.test(trimmed)) return
  const hint = input.hints.get(normalizeItemName(trimmed))
  if (!hint) return
  const slots = slotsFor(hint, input.classes)
  if (!slots.length) return
  const prev = map.get(trimmed)
  if (prev) {
    prev.count += count
    if (t > prev.t) {
      prev.t = t
      prev.zone = zone
      prev.where = where
      prev.inSession = inSession
    }
    return
  }
  map.set(trimmed, {
    name: trimmed,
    count,
    where,
    slots,
    wiki: hint.url || wiki || wikiItemUrl(trimmed),
    zone,
    t,
    inSession,
    openSlot: emptyLabels.some((label) => slotFits(slots, label))
  })
}

function tradeskillRows(
  highest: Map<string, number>,
  session: Map<string, number>,
  byDay: Map<string, number>,
  recent: SkillGain[],
  today: string
): SkillRow[] {
  return TRADESKILLS.map((name) => ({
    name,
    highest: highest.has(name) ? highest.get(name) || 0 : null,
    session: session.get(name) || 0,
    today: byDay.get(`${name}\t${today}`) || 0,
    recent: recent.filter((gain) => gain.name === name).slice(-3).reverse()
  }))
}

export function aaGained(text: string): number {
  const parsed = parseAaText(text, activeAaTemplates())
  if (parsed) return Math.max(0, parsed.gained)
  return looseAaGain(text)
}

function blankTally(): Tally {
  return { xpEvents: 0, xpPct: 0, xpLosses: 0, aa: 0, levelUps: 0, levelDowns: 0, activeMs: 0, motes: new Map() }
}

function blankSummary(): ProgressSummary {
  return { xpEvents: 0, xpPct: 0, xpLosses: 0, aa: 0, levelUps: 0, levelDowns: 0, activeMs: 0 }
}

function summaryOf(row: Tally | undefined): ProgressSummary {
  if (!row) return blankSummary()
  return {
    xpEvents: row.xpEvents,
    xpPct: row.xpPct,
    xpLosses: row.xpLosses,
    aa: row.aa,
    levelUps: row.levelUps,
    levelDowns: row.levelDowns,
    activeMs: row.activeMs
  }
}

function rowOf(label: string, row: Tally): ProgressRow {
  return { key: label, label, ...summaryOf(row) }
}

function addDrops(drops: Map<string, Drop>, row: Tally, day: string, zone: string, today: string, session: boolean) {
  for (const [name, count] of row.motes) {
    const drop = drops.get(name) || { total: 0, session: 0, today: 0, zones: new Map() }
    if (session) drop.session += count
    else {
      drop.total += count
      if (day === today) drop.today += count
      drop.zones.set(zone, (drop.zones.get(zone) || 0) + count)
    }
    drops.set(name, drop)
  }
}

function addInto(dest: Tally, src: Tally) {
  dest.xpEvents += src.xpEvents
  dest.xpPct += src.xpPct
  dest.xpLosses += src.xpLosses
  dest.aa += src.aa
  dest.levelUps += src.levelUps
  dest.levelDowns += src.levelDowns
  dest.activeMs += src.activeMs
  for (const [name, count] of src.motes) dest.motes.set(name, (dest.motes.get(name) || 0) + count)
}

function takeMap(map: Map<string, Tally>, key: string): Tally {
  let row = map.get(key)
  if (!row) {
    row = blankTally()
    map.set(key, row)
  }
  return row
}

function sumMap(map: Map<string, Tally>, extra: Tally | null): Tally {
  const total = blankTally()
  for (const row of map.values()) addInto(total, row)
  if (extra) addInto(total, extra)
  return total
}

function busy(row: Tally): boolean {
  return row.xpEvents > 0 || row.xpPct > 0 || row.xpLosses > 0 || row.aa > 0 || row.levelUps > 0 || row.levelDowns > 0 || row.activeMs > 0 || row.motes.size > 0
}

function splitKey(key: string): [string, string] {
  const index = key.indexOf("\t")
  if (index < 0) return [key, UNKNOWN]
  return [key.slice(0, index), key.slice(index + 1) || UNKNOWN]
}

interface Drop {
  total: number
  session: number
  today: number
  zones: Map<string, number>
}

function timeOfDayMs(stamp: string): number | null {
  const match = stamp.match(/(\d{2}):(\d{2}):(\d{2})/)
  if (!match) return null
  return ((Number(match[1]) * 60 + Number(match[2])) * 60 + Number(match[3])) * 1000
}
