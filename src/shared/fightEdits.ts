import type { FightSummary } from "./fold"

/** Fights you deleted or combined. Saved per character under each fight's key, so a restart keeps them. */
export interface FightEdits {
  hidden: string[]
  merged: { n: number; keys: string[] }[]
  /** Keys above that were saved by 1.1.11 or older and have not been matched to today's fights yet. See oldFights.ts. */
  old?: string[]
}

/** One row in the fight list: a fight, or several combined. */
export interface FightRow extends FightSummary {
  /** Ids of the fights behind this row. */
  parts: number[]
}

/** Combined rows sit far above any real fight id. */
export const MERGED_ID = 1_000_000_000
const HIDDEN_CAP = 4000
const MERGED_CAP = 300
const KEY = /^\d+\|/

/** `start|opener` from 1.2.0 and older, or `start|opener|seq` after same-second keys. */
export function legacyFightKey(key: string): string {
  const parts = key.split("|")
  if (parts.length >= 3 && /^\d+$/.test(parts[parts.length - 1] ?? "")) return parts.slice(0, -1).join("|")
  return key
}

function editHits(fight: FightSummary, keys: Set<string>): boolean {
  return keys.has(fight.key) || keys.has(legacyFightKey(fight.key))
}

/** Point saved `start|opener` keys at today's unique keys. A colliding old key covers every fight that shared it. */
export function migrateFightKeys(edits: FightEdits, fights: readonly FightSummary[]): FightEdits {
  const current = new Set(fights.map((fight) => fight.key))
  const byLegacy = new Map<string, string[]>()
  for (const fight of fights) {
    const legacy = legacyFightKey(fight.key)
    const list = byLegacy.get(legacy)
    if (list) list.push(fight.key)
    else byLegacy.set(legacy, [fight.key])
  }
  const move = (keys: readonly string[]) => [...new Set(keys.flatMap((key) => {
    if (current.has(key)) return [key]
    return byLegacy.get(key) ?? byLegacy.get(legacyFightKey(key)) ?? [key]
  }))]
  const hidden = move(edits.hidden)
  const merged = edits.merged.map((group) => ({ n: group.n, keys: move(group.keys) }))
  const same = hidden.length === edits.hidden.length && hidden.every((key, i) => key === edits.hidden[i])
    && merged.length === edits.merged.length && merged.every((group, i) => group.keys.length === edits.merged[i].keys.length && group.keys.every((key, j) => key === edits.merged[i].keys[j]))
  if (same) return edits
  return readFightEdits({ ...edits, hidden, merged, old: edits.old })
}

/** Point a Compare or Bows pick at today's unique fight key. A colliding old key takes the first fight that shared it. */
export function migrateFightPick(pick: string | null, fights: readonly { key: string }[]): string | null {
  if (!pick || !pick.startsWith("fight:")) return pick
  const key = pick.slice("fight:".length)
  if (fights.some((fight) => fight.key === key)) return pick
  const hit = fights.find((fight) => legacyFightKey(fight.key) === key || legacyFightKey(fight.key) === legacyFightKey(key))
  return hit ? `fight:${hit.key}` : pick
}

export function readFightEdits(value: unknown): FightEdits {
  const raw = value && typeof value === "object" ? value as Partial<FightEdits> : {}
  const keys = (list: unknown) => Array.isArray(list) ? [...new Set(list.filter((key): key is string => typeof key === "string" && KEY.test(key)))] : []
  const taken = new Set<string>()
  const used = new Set<number>()
  const merged: FightEdits["merged"] = []
  for (const row of Array.isArray(raw.merged) ? raw.merged : []) {
    if (!row || !Number.isInteger(row.n) || row.n < 1 || used.has(row.n)) continue
    const mine = keys(row.keys).filter((key) => !taken.has(key))
    if (mine.length < 2) continue
    used.add(row.n)
    for (const key of mine) taken.add(key)
    merged.push({ n: row.n, keys: mine })
  }
  const edits: FightEdits = { hidden: keys(raw.hidden).slice(-HIDDEN_CAP), merged: merged.slice(-MERGED_CAP) }
  const live = new Set([...edits.hidden, ...edits.merged.flatMap((group) => group.keys)])
  const old = keys(raw.old).filter((key) => live.has(key))
  return old.length ? { ...edits, old } : edits
}

/** The list you see: deleted fights gone, combined fights in the place of their newest part. */
export function applyFightEdits(fights: readonly FightSummary[], edits: FightEdits): FightRow[] {
  if (!edits.hidden.length && !edits.merged.length) return fights.map(single)
  const hidden = new Set(edits.hidden)
  const groupOf = new Map<string, number>()
  for (const group of edits.merged) for (const key of group.keys) {
    groupOf.set(key, group.n)
    groupOf.set(legacyFightKey(key), group.n)
  }
  const members = new Map<number, FightSummary[]>()
  for (const fight of fights) {
    const n = groupOf.get(fight.key) ?? groupOf.get(legacyFightKey(fight.key))
    if (n === undefined || editHits(fight, hidden)) continue
    const list = members.get(n)
    if (list) list.push(fight)
    else members.set(n, [fight])
  }
  const rows: FightRow[] = []
  for (const fight of fights) {
    if (editHits(fight, hidden)) continue
    const n = groupOf.get(fight.key) ?? groupOf.get(legacyFightKey(fight.key))
    const list = n === undefined ? undefined : members.get(n)
    if (n === undefined || !list || list.length < 2) rows.push(single(fight))
    else if (list[list.length - 1] === fight) rows.push(combine(n, list))
  }
  return rows
}

export function hiddenFights(fights: readonly FightSummary[], edits: FightEdits): FightSummary[] {
  const hidden = new Set(edits.hidden)
  return hidden.size ? fights.filter((fight) => editHits(fight, hidden)) : []
}

export function mergeFights(edits: FightEdits, rows: readonly FightRow[], fights: readonly FightSummary[]): FightEdits {
  const keys = keysOf(rows, fights)
  if (keys.length < 2) return edits
  const picked = new Set(keys)
  const n = edits.merged.reduce((max, group) => Math.max(max, group.n), 0) + 1
  return readFightEdits({
    ...edits,
    merged: [...edits.merged.filter((group) => !group.keys.some((key) => picked.has(key))), { n, keys }]
  })
}

export function splitFight(edits: FightEdits, id: number): FightEdits {
  return readFightEdits({ ...edits, merged: edits.merged.filter((group) => MERGED_ID + group.n !== id) })
}

export function deleteFights(edits: FightEdits, rows: readonly FightRow[], fights: readonly FightSummary[]): FightEdits {
  return readFightEdits({ ...edits, hidden: [...edits.hidden, ...keysOf(rows, fights)] })
}

export function restoreFights(edits: FightEdits): FightEdits {
  return readFightEdits({ ...edits, hidden: [] })
}

function keysOf(rows: readonly FightRow[], fights: readonly FightSummary[]): string[] {
  const ids = new Set(rows.flatMap((row) => row.parts))
  return fights.filter((fight) => ids.has(fight.id)).map((fight) => fight.key)
}

function single(fight: FightSummary): FightRow {
  return { ...fight, parts: [fight.id] }
}

function combine(n: number, fights: FightSummary[]): FightRow {
  const top = fights.reduce((best, fight) => (fight.damage > best.damage ? fight : best))
  const sum = (field: "duration" | "damage" | "healing" | "incoming" | "kills" | "arrows") => fights.reduce((total, fight) => total + fight[field], 0)
  const duration = sum("duration")
  const damage = sum("damage")
  const zones = new Set(fights.map((fight) => fight.zone))
  return {
    ...top,
    id: MERGED_ID + n,
    key: `merge:${n}`,
    label: `${top.named || top.label} + ${fights.length - 1} more`,
    named: null,
    namedNote: null,
    zone: zones.size === 1 ? top.zone : `${zones.size} zones`,
    start: Math.min(...fights.map((fight) => fight.start)),
    end: Math.max(...fights.map((fight) => fight.end)),
    duration,
    damage,
    dps: duration > 0 ? damage / (duration / 1000) : 0,
    healing: sum("healing"),
    incoming: sum("incoming"),
    kills: sum("kills"),
    arrows: sum("arrows"),
    parts: fights.map((fight) => fight.id)
  }
}

/** Fights split where the log went quiet for `gapMs`. Newest session first. */
export function playSessions(rows: readonly FightRow[], gapMs: number): { start: number; end: number; rows: FightRow[] }[] {
  const out: { start: number; end: number; rows: FightRow[] }[] = []
  for (const row of [...rows].sort((a, b) => a.start - b.start)) {
    const last = out[out.length - 1]
    if (last && row.start - last.end < gapMs) {
      last.rows.push(row)
      last.end = Math.max(last.end, row.end)
    } else out.push({ start: row.start, end: row.end, rows: [row] })
  }
  return out.reverse()
}
