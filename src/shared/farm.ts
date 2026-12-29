import { PLAY_GAP_MS } from "./fold"
import type { LogEvent } from "./parse"
import { aaGained, currencyKey, currencyKind, currencyLabel } from "./progression"
import { keepInstance, preferZone, zoneLabel, type ZoneHit } from "./zones"

/** A gap longer than this between log events is AFK time, not farming time. */
export const FARM_AFK_GAP_MS = 5 * 60 * 1000
/** Rates wait for a minute of active time, so one early kill does not read as 60 an hour. */
export const FARM_MIN_ACTIVE_MS = 60 * 1000
export const FARM_UNKNOWN_ZONE = "Unknown zone"

export type FarmState = "waiting" | "running" | "paused"

export interface FarmTotals {
  kills: number
  /** Percent of a level, summed over kill and quest XP lines. */
  xpPct: number
  aa: number
  motes: number
  fragments: number
  /** Coin looted from corpses, in copper. */
  copper: number
  /** Loot lines of every kind, motes and fragments included. */
  drops: number
  activeMs: number
}

/** Per hour of active time. Null until there is enough active time to say. */
export interface FarmRates {
  kills: number | null
  xpPct: number | null
  aa: number | null
  motes: number | null
  fragments: number | null
  platinum: number | null
}

export interface FarmItem {
  key: string
  name: string
  kind: "item" | "mote" | "fragment"
  count: number
  /** Loot lines. A stack of 3 is one drop of count 3. */
  drops: number
  perHour: number | null
  /** Count over your kills. Null before the first kill. */
  perKill: number | null
}

export interface FarmZoneRow extends FarmTotals {
  zone: string
  rates: FarmRates
}

export interface FarmView {
  state: FarmState
  /** Log time the meter started counting from. Zero while waiting. */
  startedAt: number
  /** Log time it was paused at. Zero unless paused. */
  pausedAt: number
  /** Newest log time the meter has seen. */
  lastT: number
  afkMs: number
  afkGapMs: number
  zone: string
  totals: FarmTotals
  rates: FarmRates
  zones: FarmZoneRow[]
  /** Drops other than motes and fragments, most first. */
  items: FarmItem[]
  /** Motes and fragments, most first. */
  currency: FarmItem[]
}

export interface FarmCredit {
  /** The death line credits you or your pet with the kill. */
  kill: boolean
  /** The /who line is about you, so its zone is where you are. */
  self?: boolean
}

interface ItemTally {
  name: string
  kind: FarmItem["kind"]
  count: number
  drops: number
}

function emptyTotals(): FarmTotals {
  return { kills: 0, xpPct: 0, aa: 0, motes: 0, fragments: 0, copper: 0, drops: 0, activeMs: 0 }
}

function addTotals(into: FarmTotals, from: FarmTotals) {
  for (const key of Object.keys(into) as (keyof FarmTotals)[]) into[key] += from[key]
}

export function farmRates(totals: FarmTotals): FarmRates {
  const hours = totals.activeMs / 3_600_000
  const rate = (n: number) => (totals.activeMs >= FARM_MIN_ACTIVE_MS ? n / hours : null)
  return {
    kills: rate(totals.kills),
    xpPct: rate(totals.xpPct),
    aa: rate(totals.aa),
    motes: rate(totals.motes),
    fragments: rate(totals.fragments),
    platinum: rate(totals.copper / 1000)
  }
}

/**
 * Farming rates for the play session you are in, from log times alone.
 * A new play session (a login line or a 30 minute gap) starts the meter over.
 * Pause stops counting until resume. Reset starts over from the newest log line.
 */
export class FarmMeter {
  private state: FarmState = "waiting"
  private startedAt = 0
  private pausedAt = 0
  private lastT = 0
  private lastActive = 0
  private afkMs = 0
  private zone = FARM_UNKNOWN_ZONE
  private place: ZoneHit | null = null
  private totals = emptyTotals()
  private zones = new Map<string, FarmTotals>()
  private items = new Map<string, ItemTally>()
  private revision = 0
  /** The zone of the first line counted. */
  private firstZone = FARM_UNKNOWN_ZONE
  /** A login, a break, or a reset began this count, so older lines are not part of it. */
  private startedOver = false
  private readonly afkGapMs: number

  constructor(opts: { afkGapMs?: number } = {}) {
    this.afkGapMs = opts.afkGapMs ?? FARM_AFK_GAP_MS
  }

  get version(): number {
    return this.revision
  }

  note(ev: LogEvent, credit: FarmCredit = { kill: false }) {
    const zoneBefore = this.zone
    if (ev.kind === "zone") {
      this.place = ev.zone
      this.zone = zoneLabel(ev.zone) || FARM_UNKNOWN_ZONE
    }
    else if (ev.kind === "who" && credit.self) {
      const hit = preferZone(ev.zone, ev.shortName)
      if (hit) {
        this.place = keepInstance(this.place, hit)
        this.zone = zoneLabel(this.place) || this.zone
      }
    }
    // A paused meter still follows the zone, and the cached farm view keys off this version.
    if (this.state === "paused" && this.zone !== zoneBefore) this.revision++
    const t = ev.t
    if (!t) return
    const gap = this.lastT ? t - this.lastT : 0
    if (t > this.lastT) this.lastT = t
    if (ev.kind === "login" || gap >= PLAY_GAP_MS) this.startOver(t, this.state === "paused")
    if (this.state === "paused") return
    if (this.state === "waiting") this.begin(t)
    if (t < this.startedAt) return
    this.tick(t)
    this.count(ev, credit)
  }

  pause() {
    if (this.state !== "running") return
    this.state = "paused"
    this.pausedAt = this.lastT
    this.revision++
  }

  resume() {
    if (this.state !== "paused") return
    // The paused stretch is neither farming nor AFK.
    this.state = this.startedAt ? "running" : "waiting"
    this.pausedAt = 0
    this.lastActive = 0
    this.revision++
  }

  /** Start over from the newest log line. A paused meter stays paused. */
  reset() {
    this.startOver(this.lastT, this.state === "paused")
  }

  /**
   * Add the meter of the lines just before this one's first line. Only the end of a long log is read
   * at first, and the rest is counted on its own and added here. The result is the same as one read.
   */
  absorb(older: FarmMeter) {
    this.revision++
    const place = older.zone
    const unplaced = this.zones.get(FARM_UNKNOWN_ZONE)
    if (unplaced && place !== FARM_UNKNOWN_ZONE) {
      this.zones.delete(FARM_UNKNOWN_ZONE)
      addTotals(this.zoneTotals(place), unplaced)
    }
    if (this.zone === FARM_UNKNOWN_ZONE) this.zone = place
    if (this.startedOver || older.state === "waiting") return
    if (this.state === "waiting") {
      this.state = older.state
      this.lastT = older.lastT
      this.lastActive = older.lastActive
    } else {
      const gap = this.startedAt - older.lastActive
      if (gap < 0 || gap >= PLAY_GAP_MS) return
      if (gap <= this.afkGapMs) {
        this.totals.activeMs += gap
        this.zoneTotals(this.firstZone === FARM_UNKNOWN_ZONE ? place : this.firstZone).activeMs += gap
      } else {
        this.afkMs += gap
      }
    }
    this.startedAt = older.startedAt
    this.afkMs += older.afkMs
    addTotals(this.totals, older.totals)
    for (const [zone, row] of older.zones) addTotals(this.zoneTotals(zone), row)
    for (const [key, row] of older.items) {
      const item = this.items.get(key)
      this.items.set(key, { ...row, count: row.count + (item?.count ?? 0), drops: row.drops + (item?.drops ?? 0) })
    }
  }

  view(): FarmView {
    const items = [...this.items.entries()].map(([key, row]) => this.itemRow(key, row))
    const order = (a: FarmItem, b: FarmItem) => b.count - a.count || b.drops - a.drops || a.name.localeCompare(b.name)
    return {
      state: this.state,
      startedAt: this.startedAt,
      pausedAt: this.pausedAt,
      lastT: this.lastT,
      afkMs: this.afkMs,
      afkGapMs: this.afkGapMs,
      zone: this.zone,
      totals: { ...this.totals },
      rates: farmRates(this.totals),
      zones: [...this.zones.entries()]
        .filter(([, row]) => row.activeMs > 0 || row.kills > 0 || row.drops > 0 || row.xpPct > 0 || row.aa > 0 || row.copper > 0)
        .map(([zone, row]) => ({ zone, ...row, rates: farmRates(row) }))
        .sort((a, b) => b.activeMs - a.activeMs || a.zone.localeCompare(b.zone)),
      items: items.filter((row) => row.kind === "item").sort(order),
      currency: items.filter((row) => row.kind !== "item").sort(order)
    }
  }

  private startOver(t: number, paused: boolean) {
    this.totals = emptyTotals()
    this.zones = new Map()
    this.items = new Map()
    this.afkMs = 0
    // Time from the start point to the next line counts, the same as between any two lines.
    this.lastActive = t
    this.startedAt = t
    this.pausedAt = paused ? t : 0
    this.state = paused ? "paused" : t ? "running" : "waiting"
    this.startedOver = true
    this.revision++
  }

  private begin(t: number) {
    this.state = "running"
    this.startedAt = t
    this.firstZone = this.zone
    this.revision++
  }

  private tick(t: number) {
    if (this.lastActive && t > this.lastActive) {
      const gap = t - this.lastActive
      if (gap <= this.afkGapMs) {
        this.totals.activeMs += gap
        this.zoneTotals().activeMs += gap
      } else {
        this.afkMs += gap
      }
    }
    if (t > this.lastActive) this.lastActive = t
    this.revision++
  }

  private count(ev: LogEvent, credit: FarmCredit) {
    const zone = this.zoneTotals()
    const add = (fn: (row: FarmTotals) => void) => {
      fn(this.totals)
      fn(zone)
    }
    if (ev.kind === "death" && credit.kill) add((row) => { row.kills++ })
    else if (ev.kind === "xp" && !ev.lost && !ev.reward && ev.pct) add((row) => { row.xpPct += ev.pct ?? 0 })
    else if (ev.kind === "aa") {
      const gained = aaGained(ev.text)
      if (gained > 0) add((row) => { row.aa += gained })
    } else if (ev.kind === "coin" && ev.copper > 0) add((row) => { row.copper += ev.copper })
    else if (ev.kind === "loot" && ev.count > 0) {
      const kind = currencyKind(ev.item)
      add((row) => {
        row.drops++
        if (kind === "mote") row.motes += ev.count
        else if (kind === "fragment") row.fragments += ev.count
      })
      const key = currencyKey(ev.item)
      let item = this.items.get(key)
      if (!item) {
        item = { name: currencyLabel(ev.item), kind: kind ?? "item", count: 0, drops: 0 }
        this.items.set(key, item)
      }
      item.count += ev.count
      item.drops++
    }
  }

  private zoneTotals(zone = this.zone): FarmTotals {
    let row = this.zones.get(zone)
    if (!row) {
      row = emptyTotals()
      this.zones.set(zone, row)
    }
    return row
  }

  private itemRow(key: string, row: ItemTally): FarmItem {
    const { activeMs, kills } = this.totals
    return {
      key,
      name: row.name,
      kind: row.kind,
      count: row.count,
      drops: row.drops,
      perHour: activeMs >= FARM_MIN_ACTIVE_MS ? row.count / (activeMs / 3_600_000) : null,
      perKill: kills > 0 ? row.count / kills : null
    }
  }
}

export function emptyFarmView(): FarmView {
  return new FarmMeter().view()
}
