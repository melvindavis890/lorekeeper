import type { LootRow } from "./fold"

export type LootGroupBy = "flat" | "session" | "zone" | "zone-session"
export type LootTimeframe = "session" | "today" | "7d" | "30d" | "all"

const DAY_MS = 24 * 60 * 60 * 1000

export interface LootGroup {
  key: string
  zone: string
  sessionId: number | null
  sessionStart: number
  rows: LootRow[]
  entries: number
  items: number
}

export interface LootViewResult {
  entries: number
  items: number
  groups: LootGroup[]
}

export interface LootViewOptions {
  now?: number
  /** Open play session. When omitted, the latest session in the rows is used. */
  currentSessionId?: number | null
}

export function lootGroupShowsZone(groupBy: LootGroupBy): boolean {
  return groupBy === "flat" || groupBy === "session"
}

export function lootZoneLabel(zone: string): string {
  const name = zone.trim()
  return name || "Unknown zone"
}

/** Local date and time. A drop from another year includes that year. */
export function formatLootTime(t: number, now = Date.now()): string {
  if (!t) return ""
  const when = new Date(t)
  const options: Intl.DateTimeFormatOptions = {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit"
  }
  if (when.getFullYear() !== new Date(now).getFullYear()) options.year = "numeric"
  return when.toLocaleString(undefined, options)
}

export function formatSessionStart(t: number): string {
  if (!t) return "Unknown time"
  return new Date(t).toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit"
  })
}

export function buildLootView(
  rows: LootRow[],
  groupBy: LootGroupBy,
  timeframe: LootTimeframe,
  options: LootViewOptions = {}
): LootViewResult {
  const filtered = filterLootRows(rows, timeframe, options.now ?? Date.now(), options.currentSessionId)
  let items = 0
  for (const row of filtered) items += row.count
  return { entries: filtered.length, items, groups: groupLootRows(filtered, groupBy) }
}

function filterLootRows(
  rows: LootRow[],
  timeframe: LootTimeframe,
  now: number,
  currentSessionId?: number | null
): LootRow[] {
  if (timeframe === "all") return rows.slice()
  if (timeframe === "session") {
    const id = currentSessionId ?? inferCurrentSessionId(rows)
    if (id == null) return []
    return rows.filter((row) => row.sessionId === id)
  }
  const cutoff = timeframe === "today" ? startOfLocalDay(now) : now - (timeframe === "7d" ? 7 : 30) * DAY_MS
  return rows.filter((row) => row.t >= cutoff)
}

function inferCurrentSessionId(rows: LootRow[]): number | null {
  let best: LootRow | null = null
  for (const row of rows) {
    if (
      !best ||
      row.sessionStart > best.sessionStart ||
      (row.sessionStart === best.sessionStart && row.sessionId > best.sessionId)
    ) {
      best = row
    }
  }
  return best ? best.sessionId : null
}

function startOfLocalDay(now: number): number {
  const day = new Date(now)
  day.setHours(0, 0, 0, 0)
  return day.getTime()
}

function groupLootRows(rows: LootRow[], groupBy: LootGroupBy): LootGroup[] {
  if (!rows.length) return []
  if (groupBy === "flat") {
    return [{
      key: "flat",
      zone: "",
      sessionId: null,
      sessionStart: 0,
      rows,
      entries: rows.length,
      items: rows.reduce((sum, row) => sum + row.count, 0)
    }]
  }
  const map = new Map<string, LootGroup>()
  for (const row of rows) {
    const zone = row.zone || ""
    const key = groupBy === "session"
      ? `session:${row.sessionId}`
      : groupBy === "zone"
        ? `zone:${zone}`
        : `both:${zone}:${row.sessionId}`
    let group = map.get(key)
    if (!group) {
      group = {
        key,
        zone: groupBy === "session" ? "" : zone,
        sessionId: groupBy === "zone" ? null : row.sessionId,
        sessionStart: groupBy === "zone" ? 0 : row.sessionStart,
        rows: [],
        entries: 0,
        items: 0
      }
      map.set(key, group)
    }
    group.rows.push(row)
    group.entries++
    group.items += row.count
    if (groupBy !== "zone" && row.sessionStart > 0 && (group.sessionStart === 0 || row.sessionStart < group.sessionStart)) {
      group.sessionStart = row.sessionStart
    }
  }
  const groups = [...map.values()]
  if (groupBy === "zone") {
    groups.sort((a, b) => latest(b.rows) - latest(a.rows) || a.zone.localeCompare(b.zone))
  } else {
    groups.sort((a, b) => b.sessionStart - a.sessionStart || (b.sessionId ?? 0) - (a.sessionId ?? 0) || a.zone.localeCompare(b.zone))
  }
  return groups
}

function latest(rows: LootRow[]): number {
  let max = 0
  for (const row of rows) if (row.t > max) max = row.t
  return max
}
