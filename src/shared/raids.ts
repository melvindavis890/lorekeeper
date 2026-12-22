import { normalizeItemName } from "./text"
import { lookupZone, registerZoneNames, zonesEquivalent } from "./zones"

export interface ZoneMark {
  t: number
  base: string
  tier: number | null
  difficulty: string | null
  scope: "Solo" | "Group" | null
}

export interface RaidMention {
  t: number
  victim: string
}

export interface RaidKillHit {
  victim: string
  zoneBase: string | null
  tier: number | null
  difficulty: string | null
  scope: "Solo" | "Group" | null
  count: number
  first: number
  last: number
}

export interface RaidTarget {
  id: string
  name: string
  zone: string
  era: "Classic" | "Rulers of Kunark"
  logName: string
  logVerified: boolean
  triggered: boolean
  wikiUrl: string
  level: string
  /** Zone short name from Zone short names, when that page lists one. */
  zoneShortName: string | null
  /** Name in /who, when the wiki zone page gives one. It can differ from the short name. */
  zoneWhoName: string | null
  wikiDisplayName: string | null
  /** Log line counts from the research file. The board does not read this. */
  logEvidence: unknown
  role: "boss" | "mini"
}

export interface RaidRow {
  id: string
  name: string
  zone: string
  era: string
  kills: number
  first: string
  last: string
  tierBadge: string | null
  logVerified: boolean
  triggered: boolean
  shared: boolean
  ambiguous: boolean
  wikiUrl: string
  level: string
  logName: string
  role: "boss" | "mini"
}

export interface RaidZoneGroup {
  zone: string
  targets: RaidRow[]
}

export interface RaidEraGroup {
  era: string
  zones: RaidZoneGroup[]
}

export interface RaidBoard {
  credit: string
  note: string
  defeated: number
  total: number
  miniDefeated: number
  miniTotal: number
  groups: RaidEraGroup[]
}

const DIFFICULTY_RANK: Record<string, number> = {
  Awakened: 1,
  Adaptive: 2,
  Fused: 3,
  Refined: 4
}

const DIFFICULTY_NAME = ["", "Awakened", "Adaptive", "Fused", "Refined"]

let raidKeys = new Set<string>()
/** Every damage line asks, so answers are kept by the name as logged. */
const raidSeen = new Map<string, boolean>()

export function raidKey(name: string): string {
  return normalizeItemName(name)
}

export function configureRaidNames(names: Iterable<string>) {
  raidKeys = new Set([...names].map((name) => raidKey(name)))
  raidSeen.clear()
}

export function knownRaidName(name: string): boolean {
  let known = raidSeen.get(name)
  if (known === undefined) {
    known = raidKeys.has(raidKey(name))
    if (raidSeen.size > 5000) raidSeen.clear()
    raidSeen.set(name, known)
  }
  return known
}

export function eraForZone(zone: string): "Classic" | "Rulers of Kunark" {
  const known = lookupZone(zone)
  return known?.kunark ? "Rulers of Kunark" : "Classic"
}

export function tierRank(tier: number | null, difficulty: string | null): number {
  if (difficulty && DIFFICULTY_RANK[difficulty] != null) return DIFFICULTY_RANK[difficulty]
  if (tier != null && tier >= 1 && tier <= 4) return tier
  return 0
}

export function tierBadge(rank: number, difficulty: string | null): string {
  if (rank <= 0) return "D0"
  const name = difficulty && DIFFICULTY_RANK[difficulty] === rank ? difficulty : DIFFICULTY_NAME[rank] || ""
  return name ? `D${rank} ${name}` : `D${rank}`
}

function textOrNull(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null
}

export function zonesMatch(targetZone: string, zoneBase: string | null): boolean {
  if (!zoneBase) return false
  return zonesEquivalent(targetZone, zoneBase)
}

/** How many different slain log names have at least one kill. Shared names count once. */
export function slainNameCount(rows: { logName: string; kills: number }[]): number {
  const names = new Set<string>()
  for (const row of rows) if (row.kills > 0) names.add(raidKey(row.logName))
  return names.size
}

export function formatKillDate(t: number): string {
  if (!t) return ""
  const date = new Date(t)
  if (Number.isNaN(date.getTime())) return ""
  const month = String(date.getUTCMonth() + 1).padStart(2, "0")
  const day = String(date.getUTCDate()).padStart(2, "0")
  return `${date.getUTCFullYear()}-${month}-${day}`
}

/** Attach each slain line to the last "You have entered" zone at or before it. */
export function hitsFromTimeline(zones: ZoneMark[], mentions: RaidMention[]): RaidKillHit[] {
  const orderedZones = [...zones].sort((a, b) => a.t - b.t)
  const ordered = [...mentions].sort((a, b) => a.t - b.t)
  let index = 0
  let current: ZoneMark | null = null
  const map = new Map<string, RaidKillHit>()
  const seen = new Set<string>()
  for (const mention of ordered) {
    const once = `${raidKey(mention.victim)}|${mention.t}`
    if (seen.has(once)) continue
    seen.add(once)
    while (index < orderedZones.length && orderedZones[index].t <= mention.t) {
      current = orderedZones[index]
      index++
    }
    const key = [raidKey(mention.victim), current?.base || "", current?.tier ?? "", current?.difficulty || "", current?.scope || ""].join("|")
    const found = map.get(key)
    if (found) {
      found.count += 1
      if (mention.t < found.first) found.first = mention.t
      if (mention.t > found.last) found.last = mention.t
      continue
    }
    map.set(key, {
      victim: mention.victim,
      zoneBase: current?.base ?? null,
      tier: current?.tier ?? null,
      difficulty: current?.difficulty ?? null,
      scope: current?.scope ?? null,
      count: 1,
      first: mention.t,
      last: mention.t
    })
  }
  return [...map.values()]
}

export function raidTargetsFromJson(json: unknown): { targets: RaidTarget[]; credit: string; note: string } {
  const file = json as {
    meta?: { license?: string; instance_rules?: { zone_name_suffix_in_log?: { note?: string } } }
    raid_targets?: {
      name?: string
      wiki_page?: string
      zone?: string
      wiki_url?: string
      log_name?: string
      log_name_status?: string
      notes?: string[]
      level_on_wiki?: string
      zone_short_name?: string | null
      zone_short_name_source?: string
      zone_who_name?: string | null
      wiki_display_name?: string
      log_evidence?: unknown
      raid_role?: string
    }[]
  }
  const targets: RaidTarget[] = []
  for (const row of file.raid_targets || []) {
    if (!row || !row.log_name || !row.name || !row.zone) continue
    const notes = Array.isArray(row.notes) ? row.notes.join(" ") : ""
    const page = row.wiki_page || row.name
    const source = typeof row.zone_short_name_source === "string" ? row.zone_short_name_source : ""
    const token = textOrNull(row.zone_short_name)
    const fromWho = /name in \/who/i.test(source)
    const zoneWhoName = textOrNull(row.zone_who_name) || (fromWho ? token : null)
    const zoneShortName = fromWho ? null : token
    registerZoneNames(row.zone, zoneShortName, zoneWhoName)
    targets.push({
      id: page,
      name: row.name,
      zone: row.zone,
      era: eraForZone(row.zone),
      logName: row.log_name,
      logVerified: /^verified\b/i.test(row.log_name_status || ""),
      triggered: /triggered/i.test(page) || /triggered/i.test(notes),
      wikiUrl: row.wiki_url || "",
      level: row.level_on_wiki || "",
      zoneShortName,
      zoneWhoName,
      wikiDisplayName: typeof row.wiki_display_name === "string" ? row.wiki_display_name : null,
      logEvidence: row.log_evidence ?? null,
      role: row.raid_role === "raid mini-boss" ? "mini" : "boss"
    })
  }
  return {
    targets,
    credit: file.meta?.license || "",
    note: file.meta?.instance_rules?.zone_name_suffix_in_log?.note || ""
  }
}

export function raidBoard(targets: RaidTarget[], hits: RaidKillHit[], credit: string, note: string): RaidBoard {
  const byName = new Map<string, RaidTarget[]>()
  for (const target of targets) {
    const key = raidKey(target.logName)
    const list = byName.get(key) || []
    list.push(target)
    byName.set(key, list)
  }
  const progress = new Map<string, { kills: number; first: number; last: number; rank: number; difficulty: string | null; ambiguous: boolean }>()
  for (const hit of hits) {
    const matches = byName.get(raidKey(hit.victim)) || []
    if (!matches.length) continue
    const zoned = hit.zoneBase ? matches.filter((target) => zonesMatch(target.zone, hit.zoneBase)) : []
    const chosen = zoned.length ? zoned : matches
    const ambiguous = zoned.length === 0
    for (const target of chosen) {
      const row = progress.get(target.id) || { kills: 0, first: hit.first, last: hit.last, rank: -1, difficulty: null, ambiguous: false }
      row.kills += hit.count
      if (hit.first < row.first) row.first = hit.first
      if (hit.last > row.last) row.last = hit.last
      const rank = tierRank(hit.tier, hit.difficulty)
      if (rank > row.rank) {
        row.rank = rank
        row.difficulty = hit.difficulty
      }
      if (ambiguous) row.ambiguous = true
      progress.set(target.id, row)
    }
  }
  const rows: RaidRow[] = targets.map((target) => {
    const row = progress.get(target.id)
    const kills = row?.kills || 0
    return {
      id: target.id,
      name: target.name,
      zone: target.zone,
      era: target.era,
      kills,
      first: row ? formatKillDate(row.first) : "",
      last: row ? formatKillDate(row.last) : "",
      tierBadge: kills > 0 && row ? tierBadge(Math.max(0, row.rank), row.difficulty) : null,
      logVerified: target.logVerified,
      triggered: target.triggered,
      shared: (byName.get(raidKey(target.logName)) || []).length > 1,
      ambiguous: Boolean(row?.ambiguous),
      wikiUrl: target.wikiUrl,
      level: target.level,
      logName: target.logName,
      role: target.role
    }
  })
  const eraOrder = ["Classic", "Rulers of Kunark"]
  const groups: RaidEraGroup[] = []
  for (const era of eraOrder) {
    const inEra = rows.filter((row) => row.era === era)
    if (!inEra.length) continue
    const zoneNames = [...new Set(inEra.map((row) => row.zone))].sort((a, b) => a.localeCompare(b))
    groups.push({
      era,
      zones: zoneNames.map((zone) => ({
        zone,
        targets: inEra.filter((row) => row.zone === zone).sort((a, b) => {
          if (a.role !== b.role) return a.role === "mini" ? 1 : -1
          return a.name.localeCompare(b.name) || a.id.localeCompare(b.id)
        })
      }))
    })
  }
  const bosses = rows.filter((row) => row.role !== "mini")
  const minis = rows.filter((row) => row.role === "mini")
  return {
    credit,
    note,
    defeated: slainNameCount(bosses),
    total: bosses.length,
    miniDefeated: slainNameCount(minis),
    miniTotal: minis.length,
    groups
  }
}
