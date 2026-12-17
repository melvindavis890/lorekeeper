import { raidKey, tierRank, zonesMatch, type RaidKillHit, type RaidTarget } from "./raids"

/** Tuesday 7:00 in the player's local time. Day 0 is Sunday. */
export const DEFAULT_WEEKLY_RESET = { day: 2, hour: 7, minute: 0 }

export interface WeeklyReset {
  day: number
  hour: number
  minute: number
}

export interface RaidMark {
  tier: number
  /** True locks the tier. False clears a log kill for this week. */
  done: boolean
  at: number
}

export interface TierLock {
  tier: number
  label: string
  status: "open" | "locked"
  kills: number
  /** manual when a mark from this week decided it. log when a kill did. */
  source: "log" | "manual" | "none"
}

const TIER_LABEL = ["", "D1 Awakened", "D2 Adaptive", "D3 Fused", "D4 Refined"]

export function sanitizeReset(input: Partial<WeeklyReset> | null | undefined): WeeklyReset {
  const day = clampInt(input?.day, 0, 6, DEFAULT_WEEKLY_RESET.day)
  const hour = clampInt(input?.hour, 0, 23, DEFAULT_WEEKLY_RESET.hour)
  const minute = clampInt(input?.minute, 0, 59, DEFAULT_WEEKLY_RESET.minute)
  return { day, hour, minute }
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.round(n)))
}

/**
 * The latest local reset at or before `now`.
 * Uses the machine timezone so Tuesday 7:00 means 7:00 where the player is.
 */
export function lastWeeklyReset(now: number, reset: WeeklyReset = DEFAULT_WEEKLY_RESET): number {
  const cfg = sanitizeReset(reset)
  const when = new Date(now)
  if (Number.isNaN(when.getTime())) return now
  const candidate = new Date(when)
  candidate.setHours(cfg.hour, cfg.minute, 0, 0)
  const delta = (candidate.getDay() - cfg.day + 7) % 7
  candidate.setDate(candidate.getDate() - delta)
  if (candidate.getTime() > now) candidate.setDate(candidate.getDate() - 7)
  return candidate.getTime()
}

export function nextWeeklyReset(now: number, reset: WeeklyReset = DEFAULT_WEEKLY_RESET): number {
  const last = lastWeeklyReset(now, reset)
  const next = new Date(last)
  next.setDate(next.getDate() + 7)
  return next.getTime()
}

export function tierLabel(tier: number): string {
  return TIER_LABEL[tier] || `D${tier}`
}

function latestMark(marks: RaidMark[], tier: number, resetAt: number): RaidMark | null {
  let found: RaidMark | null = null
  for (const mark of marks) {
    if (mark.tier !== tier || mark.at < resetAt) continue
    if (!found || mark.at >= found.at) found = mark
  }
  return found
}

/** One target, one tier, since the weekly reset. A later manual mark wins over the log. */
export function tierStatus(
  kills: { t: number }[],
  marks: RaidMark[],
  tier: number,
  resetAt: number
): TierLock {
  const weekKills = kills.filter((kill) => kill.t >= resetAt)
  const mark = latestMark(marks, tier, resetAt)
  if (mark) {
    return { tier, label: tierLabel(tier), status: mark.done ? "locked" : "open", kills: weekKills.length, source: "manual" }
  }
  return {
    tier,
    label: tierLabel(tier),
    status: weekKills.length ? "locked" : "open",
    kills: weekKills.length,
    source: weekKills.length ? "log" : "none"
  }
}

export interface TargetWeek {
  id: string
  tiers: TierLock[]
  locked: boolean
}

/**
 * Per-tier lock for every raid target.
 * A slain line counts when its zone matches, same as the raid board.
 * A line with no zone still counts, and is marked ambiguous by the board.
 */
export function weeklyLockouts(
  targets: RaidTarget[],
  hits: RaidKillHit[],
  marksById: Record<string, RaidMark[]>,
  now: number,
  reset: WeeklyReset = DEFAULT_WEEKLY_RESET
): { resetAt: number; nextAt: number; byId: Record<string, TargetWeek> } {
  const resetAt = lastWeeklyReset(now, reset)
  const byName = new Map<string, RaidTarget[]>()
  for (const target of targets) {
    const key = raidKey(target.logName)
    const list = byName.get(key) || []
    list.push(target)
    byName.set(key, list)
  }
  const kills = new Map<string, Map<number, number[]>>()
  const note = (id: string, tier: number, t: number) => {
    if (tier < 1 || tier > 4) return
    let rows = kills.get(id)
    if (!rows) {
      rows = new Map()
      kills.set(id, rows)
    }
    const list = rows.get(tier) || []
    list.push(t)
    rows.set(tier, list)
  }
  for (const hit of hits) {
    const matches = byName.get(raidKey(hit.victim)) || []
    if (!matches.length) continue
    const zoned = hit.zoneBase ? matches.filter((target) => zonesMatch(target.zone, hit.zoneBase)) : []
    const chosen = zoned.length ? zoned : matches
    const tier = tierRank(hit.tier, hit.difficulty)
    for (const target of chosen) note(target.id, tier, hit.last)
  }
  const byId: Record<string, TargetWeek> = {}
  for (const target of targets) {
    const tiers: TierLock[] = []
    for (let tier = 1; tier <= 4; tier++) {
      const times = kills.get(target.id)?.get(tier) || []
      tiers.push(tierStatus(times.map((t) => ({ t })), marksById[target.id] || [], tier, resetAt))
    }
    byId[target.id] = { id: target.id, tiers, locked: tiers.some((row) => row.status === "locked") }
  }
  return { resetAt, nextAt: nextWeeklyReset(now, reset), byId }
}

export function readMarks(value: unknown): Record<string, RaidMark[]> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {}
  const out: Record<string, RaidMark[]> = {}
  for (const [id, rows] of Object.entries(value as Record<string, unknown>)) {
    if (!Array.isArray(rows)) continue
    const marks: RaidMark[] = []
    for (const row of rows) {
      if (!row || typeof row !== "object") continue
      const mark = row as Partial<RaidMark>
      const tier = clampInt(mark.tier, 1, 4, 0)
      const at = typeof mark.at === "number" && Number.isFinite(mark.at) ? mark.at : 0
      if (!tier || !at) continue
      marks.push({ tier, done: mark.done !== false, at })
    }
    if (marks.length) out[id] = marks
  }
  return out
}
