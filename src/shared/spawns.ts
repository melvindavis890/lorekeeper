import { looksLikePlayerName, parseInstanceName, possessivePetOwner, type LogEvent } from "./parse"
import { currencyKind } from "./progression"
import { knownRaidName } from "./raids"
import { canonicalZoneName, describeZone, zoneLabel, type ZoneHit } from "./zones"
import { classifyInstance, emptyMachineState, nextInstanceState, type InstanceEffect, type MachineState } from "./instanceState"

/**
 * Respawn countdowns from death lines.
 *
 * The log says when a mob dies and never says when one spawns. A mob with a
 * name of its own is back when a later line names it alive, so the shortest gap
 * from death to that line is the most its respawn can be. A common name can be
 * several mobs, so its gaps only count when they keep repeating.
 */

export interface RespawnMob {
  name: string
  zones: string[]
  seconds: number | null
  variance: number
  /** Only spawns when triggered, or once per raid instance. */
  never: boolean
  /** The wiki gives it a page under its own name, whatever the capitals. */
  named: boolean
  /** Wording on the wiki page. */
  wiki: string
  placeholders: string[]
  /** Log-measured or otherwise not a wiki clock. The timer shows with ~. */
  estimate: boolean
}

export interface RespawnCatalog {
  /** Times by `zoneTimerKey`. */
  zones: Map<string, { seconds: number; wiki: string }>
  /** Rows by mob name. The same name can be in more than one zone. */
  mobs: Map<string, RespawnMob[]>
  /** Named mobs by the name of a placeholder. */
  holders: Map<string, RespawnMob[]>
}

export type SpawnSource = "you" | "log" | "wiki" | "zone" | "none"

export interface SpawnTime {
  seconds: number | null
  variance: number
  source: SpawnSource
  /** Respawns measured in your own logs. */
  seen: number
  /** A single clean gap shorter than the catalog, shown as an upper bound. */
  estimate?: boolean
}

export interface SpawnTimer {
  id: string
  mob: string
  /** Zone with its instance and difficulty, so two instances stay apart. */
  place: string
  zone: string
  diedAt: number
}

export interface SpawnTimerView extends SpawnTimer {
  /** You are in this zone now. */
  here: boolean
  seconds: number | null
  variance: number
  source: SpawnSource
  seen: number
  wiki: string
  estimate?: boolean
  /** Seconds until it can be up. Zero or less once it can. Null with no known time. */
  remaining: number | null
  /** Seconds until the end of the window, for a time with variance. */
  latest: number | null
  state: "waiting" | "soon" | "window" | "due" | "unknown"
  placeholderFor: string[]
  /** Dungeon Crawl mode is muting this instance's respawn rows. */
  paused: boolean
}

export interface SpawnKill {
  mob: string
  zone: string
  t: number
  /** Zone label at the kill, so Track can ignore old-instance and crawl kills. */
  place?: string
}

export interface SpawnLearned {
  key: string
  mob: string
  zone: string
  seconds: number | null
  source: SpawnSource
  seen: number
  /** Your own time in seconds, when you set one. */
  set: number | null
}

export interface CrawlView {
  on: boolean
  /** On, but waiting to bind to the next instanced zone. */
  armed: boolean
  /** Bound, but you are outside that crawl's place. */
  paused: boolean
  /** True while inside the crawl and respawn alerts and new timers stay off. */
  muted: boolean
  place: string
  zone: string
  activatedAt: number
  /** True when this crawl was started from a create or join line. */
  auto: boolean
  /** An instance is open, but it is not yet a confirmed crawl. */
  pending: boolean
  pendingZone: string
  /** Log timestamp when the current crawl or pending instance began. 0 when neither is open. */
  startedAt: number
  /** Milliseconds since `startedAt`, filled while a crawl or pending instance is open. */
  elapsedMs: number
  /** Newest crawl first. Capped when saved. */
  records: CrawlRecord[]
  /** A non-plane raid instance is open. This is a mute only, never a crawl record. */
  raidInstance: boolean
  /** True while inside that raid instance and respawn timers are paused. */
  raidMuted: boolean
  raidZone: string
}

export type CrawlOutcome = "open" | "completed" | "abandoned"

export interface CrawlRecord {
  id: string
  zone: string
  place: string
  start: number
  /** 0 while the crawl is still open. */
  end: number
  durationMs: number
  outcome: CrawlOutcome
  motes: number
  fragments: number
  auto: boolean
  tier: number | null
  difficulty: string | null
}

export interface SpawnView {
  timers: SpawnTimerView[]
  /** Untracked mobs you killed in this zone, newest first. */
  recent: SpawnKill[]
  learned: SpawnLearned[]
  zone: string
  zoneSeconds: number | null
  warnSec: number
  hereOnly: boolean
  crawl: CrawlView
}

export interface SpawnBook {
  /** Measured gaps per zone and mob, oldest first. `t` is the death, so a log read twice adds nothing. */
  gaps: Record<string, { mob: string; zone: string; gaps: { t: number; sec: number }[] }>
  /** Respawn times you typed. */
  set: Record<string, { mob: string; zone: string; sec: number }>
  /** Mobs you chose to track, or to leave out. */
  track: Record<string, boolean>
  warnSec: number
  hereOnly: boolean
}

export interface CrawlWindow {
  place: string
  zone: string
  /** Log timestamp when this crawl bound. */
  start: number
  /** Log timestamp when it ended. 0 while the crawl is still open. */
  end: number
}

export interface CrawlSaved {
  hold: CrawlHold
  windows: CrawlWindow[]
  records: CrawlRecord[]
  /** After a manual off, skip auto-start until the next new instance. */
  suppressAuto: boolean
  suppressZone: string
  pending?: PendingInstance | null
  invite?: PendingInvite | null
  raid?: RaidHold | null
  suppressRaid?: boolean
  /** Log time of the last crawl, raid, record, or loot line already applied. */
  countedThrough?: number
  /** How many timestamped lines at `countedThrough` were already applied. */
  countedSeq?: number
  /** Log time when a manual off started suppressing auto-detect. */
  suppressAt?: number
  /** Finished raid stays, so a replayed raid kill does not start a timer. */
  raidWindows?: CrawlWindow[]
}

export interface RaidHold {
  on: boolean
  zone: string
  place: string
  startT: number
  activatedAt: number
  /** Instance number from the create line. Raid creates have none. */
  createId: number | null
  /** True after the zone-in that entered this raid instance. */
  entered: boolean
}

export interface PendingInstance {
  zone: string
  t: number
  place: string
  confirmed: boolean
  tier: number | null
  difficulty: string | null
}

export interface PendingInvite {
  zone: string
  t: number
  suffix: "group" | "solo" | null
  tier: number | null
  difficulty: string | null
  instance: string
}

export interface SpawnSaved {
  timers: SpawnTimer[]
  /** Timers you dismissed. Reading the log again does not bring them back. */
  cleared: string[]
  crawl?: CrawlSaved
}

export interface SpawnNotice {
  mob: string
  zone: string
  seconds: number
  placeholderFor: string[]
}

export const SPAWN_WARN_DEFAULT = 60
export const SPAWN_WARN_MIN = 5
export const SPAWN_WARN_MAX = 1800
/** Dungeon Crawl mode lasts this long from activation, including trips out of the instance. */
export const CRAWL_MS = 3 * 60 * 60 * 1000
const GAP_CAP = 20
const MOB_CAP = 800
const TIMER_CAP = 80
const COMMON_CAP = 6
/** This many of one placeholder down at once is trash all over the zone, not a camp. */
const TRASH_COUNT = 3
const CLEARED_CAP = 200
const CRAWL_WINDOW_CAP = 12
const CRAWL_WINDOW_KEEP_MS = 7 * 24 * 60 * 60 * 1000
/** Saved crawl history. Oldest rows drop first. */
export const CRAWL_RECORD_CAP = 200
/** Reward Chest loot can trail the completion line by a few seconds. */
const CRAWL_CHEST_TAIL_MS = 2 * 60 * 1000
/** A qualifying invite confirms a crawl when the matching add line follows within this window. */
const CRAWL_INVITE_MS = 5 * 60 * 1000
/** Lines about a mob can trail its death. */
const TRAIL_MS = 20_000
const MIN_GAP_SEC = 45
const MAX_GAP_SEC = 9 * 86400
/** Half of this is too soon for one mob to be back, when no time is known. */
const GUESS_SEC = 600
const UNKNOWN_KEEP_MS = 60 * 60 * 1000
const MAX_SET_SEC = 30 * 86400

const keyCache = new Map<string, string>()

/** Asked for every combat line, so the answers are kept. */
function mobKey(name: string): string {
  const have = keyCache.get(name)
  if (have !== undefined) return have
  const key = name.trim().toLowerCase().replace(/[`’]/g, "'").replace(/\s+/g, " ")
  if (keyCache.size > 5000) keyCache.clear()
  keyCache.set(name, key)
  return key
}

/** One key for the wiki's and the log's spellings of a zone. */
export function spawnZoneKey(name: string): string {
  return plainZoneKey(canonicalZoneName(name))
}

const FIRIONA_VIE = /^\s*(?:the\s+)?firiona vie\b/i

/**
 * The key for a zone's own respawn time. Firiona Vie and Tomar's Terrorfields
 * are one place on the map and share their mobs, but the wiki times each.
 */
function zoneTimerKey(name: string): string {
  return FIRIONA_VIE.test(name) ? "firionavie" : spawnZoneKey(name)
}

/** The name to keep a kill under. The zone table calls Firiona Vie by its new name. */
function spawnZone(zone: ZoneHit): string {
  return FIRIONA_VIE.test(zone.raw) ? "Firiona Vie" : zone.base
}

function plainZoneKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/^the\s+/, "")
    .replace(/\b(north|south|east|west)ern\b/g, "$1")
    .replace(/\bplains of\b/g, "")
    .replace(/[^a-z0-9]+/g, "")
}

/**
 * A mob with a name of its own. Two of it are not up at once.
 * The log starts every sentence with a capital, so "Orc pawn" is still a common name.
 */
export function properName(name: string): boolean {
  const words = name.trim().split(/\s+/)
  return !/^an?$/i.test(words[0]) && words.every((word, i) => /^[^a-z]/.test(word) || (i > 0 && /^(?:of|the|and|de|von)$/.test(word)))
}

export function spawnKey(zone: string, mob: string): string {
  return `${spawnZoneKey(zone)}|${mobKey(mob)}`
}

export function respawnCatalog(json: unknown): RespawnCatalog {
  const out: RespawnCatalog = { zones: new Map(), mobs: new Map(), holders: new Map() }
  const raw = json && typeof json === "object" ? json as { zones?: unknown; mobs?: unknown } : {}
  const put = (map: Map<string, RespawnMob[]>, key: string, row: RespawnMob) => {
    const have = map.get(key)
    if (!have) map.set(key, [row])
    else if (!have.includes(row)) have.push(row)
  }
  for (const row of Array.isArray(raw.zones) ? raw.zones : []) {
    if (typeof row?.zone === "string" && row.seconds > 0) out.zones.set(zoneTimerKey(row.zone), { seconds: row.seconds, wiki: String(row.wiki || "") })
  }
  for (const row of Array.isArray(raw.mobs) ? raw.mobs : []) {
    if (typeof row?.name !== "string" || !Array.isArray(row.zones)) continue
    const mob: RespawnMob = {
      name: row.name,
      zones: row.zones.map((zone: string) => spawnZoneKey(zone)),
      seconds: row.seconds > 0 ? row.seconds : null,
      variance: row.variance > 0 ? row.variance : 0,
      never: row.never === true,
      named: row.named === true,
      wiki: String(row.wiki || ""),
      placeholders: Array.isArray(row.placeholders) ? row.placeholders : [],
      estimate: row.estimate === true
    }
    put(out.mobs, mobKey(mob.name), mob)
    for (const name of mob.placeholders) put(out.holders, mobKey(name), mob)
  }
  return out
}

export function emptySpawnBook(): SpawnBook {
  return { gaps: {}, set: {}, track: {}, warnSec: SPAWN_WARN_DEFAULT, hereOnly: true }
}

export function readSpawnBook(value: unknown): SpawnBook {
  const raw = object(value)
  const out = emptySpawnBook()
  for (const [key, row] of Object.entries(object(raw.gaps)).slice(-MOB_CAP)) {
    const { mob, zone, gaps } = object(row)
    if (typeof mob !== "string" || typeof zone !== "string" || !Array.isArray(gaps)) continue
    const good = gaps.filter((gap) => Number.isFinite(gap?.t) && gap.sec >= MIN_GAP_SEC && gap.sec <= MAX_GAP_SEC).map((gap) => ({ t: Number(gap.t), sec: Number(gap.sec) }))
    if (good.length) out.gaps[key] = { mob, zone, gaps: good.slice(-GAP_CAP) }
  }
  for (const [key, row] of Object.entries(object(raw.set)).slice(-MOB_CAP)) {
    const { mob, zone, sec } = object(row)
    if (typeof mob === "string" && typeof zone === "string" && typeof sec === "number" && sec >= 1 && sec <= MAX_SET_SEC) out.set[key] = { mob, zone, sec }
  }
  for (const [key, on] of Object.entries(object(raw.track)).slice(-MOB_CAP)) if (typeof on === "boolean") out.track[key] = on
  out.warnSec = clampSpawnWarn(raw.warnSec)
  out.hereOnly = raw.hereOnly !== false
  return out
}

export function clampSpawnWarn(value: unknown): number {
  const n = Number(value)
  if (value == null || !Number.isFinite(n)) return SPAWN_WARN_DEFAULT
  return Math.max(SPAWN_WARN_MIN, Math.min(SPAWN_WARN_MAX, Math.round(n)))
}

export function readSpawnSaved(value: unknown): SpawnSaved {
  const raw = object(value)
  const timers = (Array.isArray(raw.timers) ? raw.timers : []).filter((row): row is SpawnTimer =>
    Boolean(row) && ["id", "mob", "place", "zone"].every((field) => typeof row[field] === "string") && Number.isFinite(row.diedAt))
  return {
    timers: timers.slice(-TIMER_CAP).map(({ id, mob, place, zone, diedAt }) => ({ id, mob, place, zone, diedAt })),
    cleared: (Array.isArray(raw.cleared) ? raw.cleared : []).filter((id): id is string => typeof id === "string").slice(-CLEARED_CAP),
    crawl: readCrawlSaved(raw.crawl)
  }
}

function readCrawlRecord(value: unknown): CrawlRecord | null {
  const raw = object(value)
  if (typeof raw.zone !== "string" || !Number.isFinite(raw.start)) return null
  const start = Number(raw.start)
  const end = Number.isFinite(raw.end) ? Number(raw.end) : 0
  const outcome: CrawlOutcome = raw.outcome === "completed" || raw.outcome === "abandoned" || raw.outcome === "open"
    ? raw.outcome
    : end ? "abandoned" : "open"
  const place = typeof raw.place === "string" ? raw.place : ""
  return {
    id: typeof raw.id === "string" && raw.id ? raw.id : crawlRecordId(start, raw.zone),
    zone: raw.zone,
    place,
    start,
    end,
    durationMs: Number.isFinite(raw.durationMs) ? Number(raw.durationMs) : Math.max(0, (end || start) - start),
    outcome,
    motes: Number.isFinite(raw.motes) ? Math.max(0, Number(raw.motes)) : 0,
    fragments: Number.isFinite(raw.fragments) ? Math.max(0, Number(raw.fragments)) : 0,
    auto: raw.auto === true,
    tier: Number.isFinite(raw.tier) ? Number(raw.tier) : null,
    difficulty: typeof raw.difficulty === "string" ? raw.difficulty : null
  }
}

function crawlRecordId(start: number, zone: string): string {
  return `${start}|${spawnZoneKey(zone)}`
}

function readCrawlHold(value: unknown): CrawlHold {
  const raw = object(value)
  return {
    on: raw.on === true,
    armed: raw.armed === true,
    place: typeof raw.place === "string" ? raw.place : "",
    zone: typeof raw.zone === "string" ? raw.zone : "",
    activatedAt: Number.isFinite(raw.activatedAt) ? Number(raw.activatedAt) : 0,
    startT: Number.isFinite(raw.startT) ? Number(raw.startT) : 0,
    restored: raw.restored === true,
    auto: raw.auto === true,
    noSuffix: raw.noSuffix === true
  }
}

export function readCrawlSaved(value: unknown): CrawlSaved {
  const raw = object(value)
  const windows = (Array.isArray(raw.windows) ? raw.windows : []).flatMap((row) => {
    const win = object(row)
    if (typeof win.place !== "string" || typeof win.zone !== "string" || !Number.isFinite(win.start)) return []
    return [{ place: win.place, zone: win.zone, start: Number(win.start), end: Number.isFinite(win.end) ? Number(win.end) : 0 }]
  }).slice(-CRAWL_WINDOW_CAP)
  const records = (Array.isArray(raw.records) ? raw.records : []).flatMap((row) => {
    const rec = readCrawlRecord(row)
    return rec ? [rec] : []
  }).slice(-CRAWL_RECORD_CAP)
  return {
    hold: readCrawlHold(raw.hold),
    windows,
    records,
    suppressAuto: raw.suppressAuto === true,
    suppressZone: typeof raw.suppressZone === "string" ? raw.suppressZone : "",
    pending: readPendingInstance(raw.pending),
    invite: readPendingInvite(raw.invite),
    raid: readRaidHold(raw.raid),
    suppressRaid: raw.suppressRaid === true,
    countedThrough: Number.isFinite(raw.countedThrough) ? Number(raw.countedThrough) : 0,
    countedSeq: Number.isFinite(raw.countedSeq) ? Math.max(0, Number(raw.countedSeq)) : 0,
    suppressAt: Number.isFinite(raw.suppressAt) ? Number(raw.suppressAt) : 0,
    raidWindows: (Array.isArray(raw.raidWindows) ? raw.raidWindows : []).flatMap((row) => {
      const win = object(row)
      if (typeof win.place !== "string" || typeof win.zone !== "string" || !Number.isFinite(win.start)) return []
      return [{ place: win.place, zone: win.zone, start: Number(win.start), end: Number.isFinite(win.end) ? Number(win.end) : 0 }]
    }).slice(-CRAWL_WINDOW_CAP)
  }
}

function readRaidHold(value: unknown): RaidHold | null {
  const raw = object(value)
  if (raw.on !== true || typeof raw.zone !== "string") return null
  return {
    on: true,
    zone: raw.zone,
    place: typeof raw.place === "string" ? raw.place : "",
    startT: Number.isFinite(raw.startT) ? Number(raw.startT) : 0,
    activatedAt: Number.isFinite(raw.activatedAt) ? Number(raw.activatedAt) : 0,
    createId: Number.isFinite(raw.createId) ? Number(raw.createId) : null,
    entered: raw.entered === true || (typeof raw.place === "string" && raw.place.length > 0)
  }
}

function readPendingInstance(value: unknown): PendingInstance | null {
  const raw = object(value)
  if (typeof raw.zone !== "string" || !Number.isFinite(raw.t)) return null
  return {
    zone: raw.zone,
    t: Number(raw.t),
    place: typeof raw.place === "string" ? raw.place : "",
    confirmed: raw.confirmed === true,
    tier: Number.isFinite(raw.tier) ? Number(raw.tier) : null,
    difficulty: typeof raw.difficulty === "string" ? raw.difficulty : null
  }
}

function readPendingInvite(value: unknown): PendingInvite | null {
  const raw = object(value)
  if (typeof raw.zone !== "string" || !Number.isFinite(raw.t)) return null
  const suffix = raw.suffix === "group" || raw.suffix === "solo" ? raw.suffix : null
  return {
    zone: raw.zone,
    t: Number(raw.t),
    suffix,
    tier: Number.isFinite(raw.tier) ? Number(raw.tier) : null,
    difficulty: typeof raw.difficulty === "string" ? raw.difficulty : null,
    instance: typeof raw.instance === "string" ? raw.instance : raw.zone
  }
}

/** "6:40", "1:30:00", "22m", "3h 30m", or plain minutes. Null when it is not a time. */
export function parseSpawnTime(text: string): number | null {
  const s = text.trim().toLowerCase()
  const clock = /^(\d{1,4}):([0-5]?\d)(?::([0-5]?\d))?$/.exec(s)
  let sec = 0
  if (clock) sec = clock[3] !== undefined ? Number(clock[1]) * 3600 + Number(clock[2]) * 60 + Number(clock[3]) : Number(clock[1]) * 60 + Number(clock[2])
  else if (/^\d+(?:\.\d+)?$/.test(s)) sec = Number(s) * 60
  else if (/^(?:\d+(?:\.\d+)?\s*[dhms][a-z]*[\s,]*)+$/.test(s)) {
    const unit = { d: 86400, h: 3600, m: 60, s: 1 }
    for (const hit of s.matchAll(/(\d+(?:\.\d+)?)\s*([dhms])/g)) sec += Number(hit[1]) * unit[hit[2] as keyof typeof unit]
  } else return null
  sec = Math.round(sec)
  return sec >= 1 && sec <= MAX_SET_SEC ? sec : null
}

/**
 * What your own gaps say, or null when they say too little.
 * `bound` marks a single sighting: it is at most this long.
 */
export function learnedSeconds(gaps: readonly { sec: number }[], unique: boolean): { seconds: number; count: number; bound: boolean } | null {
  const sorted = gaps.map((gap) => gap.sec).sort((a, b) => a - b)
  if (!sorted.length) return null
  if (unique) {
    // Two short gaps that agree. One alone may be a second mob of that name.
    const pair = sorted.findIndex((sec, i) => i + 1 < sorted.length && sorted[i + 1] <= sec * 1.15 + 5)
    if (pair >= 0) return { seconds: sorted[pair], count: sorted.length, bound: false }
    return { seconds: sorted[sorted.length > 1 ? 1 : 0], count: sorted.length, bound: true }
  }
  // Half of the newest gaps, and at least three, within 7% of each other.
  const recent = gaps.slice(-8).map((gap) => gap.sec).sort((a, b) => a - b)
  const need = Math.max(3, Math.ceil(recent.length / 2))
  for (let i = 0; i + need <= recent.length; i++) {
    if (recent[i + need - 1] <= recent[i] * 1.07 + 5) return { seconds: recent[i], count: sorted.length, bound: false }
  }
  return null
}

export interface SpawnContext {
  zone: ZoneHit | null
  /** The death line credits you, your pet, or your group. */
  credited: boolean
  /** Active character from the log name. Instance lines for anyone else are ignored. */
  character?: string
  /**
   * Live tail after Lorekeeper is following the log. Historical replay leaves this
   * false so an old crawl completion cannot shut a mode the player just turned on.
   */
  live?: boolean
}

export interface CrawlHold {
  on: boolean
  armed: boolean
  place: string
  zone: string
  activatedAt: number
  /** Log timestamp when this crawl was turned on or bound. */
  startT: number
  /** True when this hold was restored from disk after a restart. */
  restored: boolean
  /** True when create/join turned this crawl on. */
  auto: boolean
  /** True when the confirming zone-in had no Solo or Group suffix. */
  noSuffix: boolean
}

const CRAWL_OFF: CrawlHold = { on: false, armed: false, place: "", zone: "", activatedAt: 0, startT: 0, restored: false, auto: false, noSuffix: false }

export { classifyInstance, type InstanceClass } from "./instanceState"

export function crawlFromInstanceName(instance: string): boolean {
  return classifyInstance({ zoneIn: instance }) === "crawl"
}

export function crawlFromZone(zone: ZoneHit): boolean {
  return classifyInstance({
    zoneIn: zone.raw,
    suffix: zone.scope === "Group" ? "group" : zone.scope === "Solo" ? "solo" : null,
    tier: zone.tier,
    difficulty: zone.difficulty,
    zone: zone.base
  }) === "crawl"
}

/**
 * UNVERIFIED, small sample: a raid create has no instance number.
 * `Player Name creating instance Veeshan's Peak.` starts raid mute.
 * A numbered create does not, including a numbered plane create.
 */
export function raidFromCreate(id: number | null): boolean {
  return classifyInstance({ created: true, createId: id }) === "raid"
}

export function crawlDifficultyLabel(tier: number | null, difficulty: string | null): string {
  if (tier == null && !difficulty) return ""
  return [tier == null ? "" : `D${tier}`, difficulty || ""].filter(Boolean).join(" ")
}

/** Instanced labels look like `Karnor's Castle · 4 · Refined`. Open world is the bare zone name. */
export function instancedPlace(place: string): boolean {
  return place.includes(" · ")
}

export function placeZoneName(place: string): string {
  return place.split(" · ")[0] || place
}

function zoneIsInstanced(zone: ZoneHit | null): boolean {
  return Boolean(zone && (zone.scope || zone.difficulty || zone.tier))
}

/** Instance-style zone-in: a Solo/Group suffix, or a tier from 0 to 4 with a known difficulty. */
function instanceStyleZone(zone: ZoneHit | null): boolean {
  if (!zone) return false
  if (zone.scope) return true
  return zone.tier != null && zone.tier >= 0 && zone.tier <= 4 && Boolean(zone.difficulty)
}

function crawlStateLine(ev: LogEvent): boolean {
  if (ev.kind === "zone" || ev.kind === "instance-invite" || ev.kind === "instance-create" || ev.kind === "instance-add" || ev.kind === "instance-remove") return true
  if (ev.kind === "raid-instance" || ev.kind === "crawl-complete") return true
  if (ev.kind === "xp" && ev.reward === "the Dungeon Crawl") return true
  return ev.kind === "loot" && ev.from === "Reward Chest"
}

function sameSpawnZone(a: string, b: string): boolean {
  return spawnZoneKey(a) === spawnZoneKey(b)
}

function characterKnown(character: string | undefined): boolean {
  const name = (character || "").trim()
  return Boolean(name) && !/^you$/i.test(name)
}

function isActiveCharacter(name: string, character: string | undefined): boolean {
  if (!characterKnown(character)) return false
  return name.trim().toLowerCase() === character!.trim().toLowerCase()
}

/** Crawl kill-list only. Never skip a tracked mob or one the wiki already lists. */
function skipCrawlKillList(name: string, character: string, catalog: RespawnCatalog, tracked: boolean | null): boolean {
  if (tracked === true) return false
  const trimmed = name.trim()
  const key = trimmed.toLowerCase().replace(/[`’]/g, "'").replace(/\s+/g, " ")
  if (catalog.mobs.has(key)) return false
  if (!trimmed || /^you$/i.test(trimmed)) return true
  if (character && trimmed.toLowerCase() === character.trim().toLowerCase()) return true
  if (possessivePetOwner(trimmed) || /(?:^|[\s'`])pet$/i.test(trimmed)) return true
  return looksLikePlayerName(trimmed)
}

/** Keep an instanced stay when /who or another non-zone line only names the base zone. */
function keepInstanceZone(current: ZoneHit | null, next: ZoneHit | null): ZoneHit | null {
  if (!next) return current
  if (!current) return next
  if (zoneIsInstanced(current) && sameSpawnZone(current.base, next.base) && !zoneIsInstanced(next)) return current
  return next
}

interface LastDeath {
  t: number
  visit: number
}

/** One log's kills. The book of learned times is shared by every character. */
export class SpawnTracker {
  private timers: SpawnTimer[]
  private cleared: string[]
  private last = new Map<string, LastDeath>()
  /** First line that names a mob alive, before any death of it in this part of the log. */
  private met = new Map<string, number>()
  private kills: SpawnKill[] = []
  private warned = new Set<string>()
  /** Deaths read before the log named a zone. */
  private homeless: { event: LogEvent & { kind: "death" }; credited: boolean }[] = []
  /** Goes up on every zone line, to tell one stay in an instance from the next. */
  private visit = 0
  /** Names seen to be more than one mob. */
  private many = new Set<string>()
  /** Placeholder names that turned out to be trash here. Tracking one yourself still works. */
  private trash = new Set<string>()
  zone: ZoneHit | null = null
  private place = ""
  private character = ""
  private crawl: CrawlHold = { ...CRAWL_OFF }
  private crawlWindows: CrawlWindow[] = []
  private raidWindows: CrawlWindow[] = []
  private crawlRecords: CrawlRecord[] = []
  private suppressAuto = false
  private suppressZone = ""
  /** Create/add seen before a crawl is confirmed. Not recorded unless it becomes a crawl. */
  private pendingInstance: PendingInstance | null = null
  private pendingInvite: PendingInvite | null = null
  private raid: RaidHold | null = null
  private suppressRaid = false
  private suppressAt = 0
  /** Last log timestamp seen, used as the crawl window clock. */
  private lastT = 0
  private countedThrough = 0
  private countedSeq = 0
  private replaying = false
  private replaySeq = 0
  /** True while the host is reading the log, so crawl expiry uses log time. */
  private logReplay = false
  private recordsView: CrawlRecord[] | null = null
  private recordsRev = 0
  private lastCrawlComplete = 0
  private chestWait: { t: number; item: string; count: number }[] = []
  /** Log time of the last real zone line. */
  private lastZoneT = 0
  private machine: MachineState = emptyMachineState()
  /** Latest create/add/remove per zone, so older history cannot revive cleared instance timers. */
  private instanceCut = new Map<string, { zone: string; t: number }>()

  constructor(private catalog: RespawnCatalog, private book: SpawnBook, saved: SpawnSaved = { timers: [], cleared: [] }) {
    this.timers = [...saved.timers]
    this.cleared = [...saved.cleared]
    this.importCrawlSaved(saved.crawl, true)
  }

  setCatalog(catalog: RespawnCatalog) {
    this.catalog = catalog
  }

  saved(): SpawnSaved {
    return {
      timers: this.timers.slice(-TIMER_CAP).map((timer) => ({ ...timer })),
      cleared: this.cleared.slice(-CLEARED_CAP),
      crawl: this.exportCrawlSaved()
    }
  }

  crawlRecordsView(): CrawlRecord[] {
    if (!this.recordsView) this.recordsView = this.crawlRecords.map((row) => ({ ...row })).reverse()
    return this.recordsView
  }

  crawlRecordsRevision(): number {
    return this.recordsRev
  }

  /** Host sets this while the log is being read, so a snapshot cannot expire a crawl on the PC clock. */
  setLogReplay(on: boolean) {
    this.logReplay = on
  }

  note(ev: LogEvent, ctx: SpawnContext) {
    if (!ev.t) return
    if (ctx.character) this.character = ctx.character
    if (ev.t > this.lastT) this.lastT = ev.t
    const counted = crawlStateLine(ev)
    const skipCounted = counted && this.skipCounted(ev.t)
    this.expireCrawl(ev.t)
    if (ev.kind === "login") this.visit++
    if (ev.kind === "zone") {
      this.visit++
      this.lastZoneT = ev.t
      this.applyZone(ctx.zone)
    } else {
      this.applyZone(keepInstanceZone(this.zone, ctx.zone))
    }
    if (skipCounted) {
      if ((ev.kind === "instance-create" || ev.kind === "instance-add" || ev.kind === "instance-remove") && isActiveCharacter(ev.name, ctx.character)) {
        this.clearInstanceTimers(ev.zone, ev.t)
      }
      if (ev.kind === "death") {
        if (/^you$/i.test(ev.victim)) return
        if (this.zone) this.died(ev, this.zone, ctx.credited)
        else if (this.homeless.length < 400) this.homeless.push({ event: ev, credited: ctx.credited })
      } else if (ev.kind === "damage" || ev.kind === "miss" || ev.kind === "resist") {
        this.alive(ev.source, ev.t)
        this.alive(ev.target, ev.t)
      } else if (ev.kind === "cast") this.alive(ev.source, ev.t)
      return
    }
    if (this.applyMachineEvent(ev, ctx, true)) {
      this.markCounted(ev.t)
      return
    }
    if (ev.kind === "loot") {
      this.onCrawlLoot(ev)
      if (counted) this.markCounted(ev.t)
      return
    }
    if (counted) this.markCounted(ev.t)
    if (ev.kind === "death") {
      if (/^you$/i.test(ev.victim)) return
      if (this.zone) this.died(ev, this.zone, ctx.credited)
      else if (this.homeless.length < 400) this.homeless.push({ event: ev, credited: ctx.credited })
      return
    }
    if (ev.kind === "damage" || ev.kind === "miss" || ev.kind === "resist") {
      this.alive(ev.source, ev.t)
      this.alive(ev.target, ev.t)
    } else if (ev.kind === "cast") this.alive(ev.source, ev.t)
  }

  /** Turn Dungeon Crawl mode on or off. Arm it in a base zone so the next instance binds. */
  setCrawl(on: boolean, now: number, zone: ZoneHit | null = this.zone, bind = true) {
    if (bind && zone) this.applyZone(keepInstanceZone(this.zone, zone) ?? zone)
    this.pullMachine()
    const result = nextInstanceState(this.machine, { kind: "manual", t: this.lastT || now, on, now, bind })
    const closingPlace = this.crawl.place
    if (result.effects.length) this.applyEffects(result.effects, closingPlace)
    this.pushMachine(result.state)
    if (bind && this.crawl.on) this.syncCrawlPlace(true)
  }

  exportCrawl(): CrawlHold {
    return { ...this.crawl }
  }

  exportCrawlSaved(): CrawlSaved {
    return {
      hold: { ...this.crawl },
      windows: this.crawlWindows.map((row) => ({ ...row })),
      records: this.crawlRecords.map((row) => ({ ...row })),
      suppressAuto: this.suppressAuto,
      suppressZone: this.suppressZone,
      pending: this.pendingInstance ? { ...this.pendingInstance } : null,
      invite: this.pendingInvite ? { ...this.pendingInvite } : null,
      raid: this.raid ? { ...this.raid } : null,
      suppressRaid: this.suppressRaid,
      countedThrough: this.countedThrough,
      countedSeq: this.countedSeq,
      suppressAt: this.suppressAt,
      raidWindows: this.raidWindows.map((row) => ({ ...row }))
    }
  }

  importCrawl(hold: CrawlHold | null | undefined) {
    this.crawl = hold?.on ? { ...CRAWL_OFF, ...hold } : { ...CRAWL_OFF }
    if (this.crawl.on && !this.crawl.armed && this.crawl.place) this.openCrawlWindow()
  }

  importCrawlSaved(saved: CrawlSaved | null | undefined, fromDisk = false) {
    const next = readCrawlSaved(saved)
    this.crawlWindows = next.windows
    this.raidWindows = next.raidWindows ?? []
    this.crawlRecords = next.records
    this.suppressAuto = next.suppressAuto
    this.suppressZone = next.suppressZone
    this.pendingInstance = next.pending ?? null
    this.pendingInvite = next.invite ?? null
    this.raid = next.raid ?? null
    this.suppressRaid = next.suppressRaid === true
    this.countedThrough = next.countedThrough ?? 0
    this.countedSeq = next.countedSeq ?? 0
    this.suppressAt = next.suppressAt ?? 0
    this.replaying = this.countedThrough > 0
    this.replaySeq = 0
    this.recordsView = null
    this.crawl = next.hold.on ? { ...next.hold, restored: fromDisk || next.hold.restored } : { ...CRAWL_OFF }
    if (this.crawl.on && !this.crawl.armed && this.crawl.place) this.openCrawlWindow()
    this.pullMachine()
  }

  /** After a replay or history fill, bind an armed crawl to the zone you are in now. */
  reconcileCrawl(zone: ZoneHit | null) {
    if (zone) this.applyZone(keepInstanceZone(this.zone, zone) ?? zone)
    this.pullMachine()
    this.machine.zone = this.zone ? spawnZone(this.zone) : this.machine.zone
    this.machine.place = this.place
    this.pushMachine(this.machine)
    if (this.crawl.on && this.crawl.armed) this.syncCrawlPlace(true)
  }

  crawlView(now: number): CrawlView {
    this.expireCrawl(this.expiryNow(now))
    const muted = this.crawlMuted()
    const startedAt = this.crawl.on
      ? (this.crawl.startT || this.crawl.activatedAt)
      : this.pendingInstance && !this.pendingInstance.confirmed ? this.pendingInstance.t : 0
    return {
      on: this.crawl.on,
      armed: this.crawl.on && this.crawl.armed,
      paused: this.crawl.on && !this.crawl.armed && !muted,
      muted,
      place: this.crawl.place,
      zone: this.crawl.zone,
      activatedAt: this.crawl.activatedAt,
      auto: this.crawl.on && this.crawl.auto,
      pending: Boolean(this.pendingInstance && !this.pendingInstance.confirmed && !this.crawl.on),
      pendingZone: this.pendingInstance && !this.crawl.on ? this.pendingInstance.zone : "",
      startedAt,
      elapsedMs: startedAt ? Math.max(0, now - startedAt) : 0,
      records: this.crawlRecordsView(),
      raidInstance: this.raid?.on === true,
      raidMuted: this.raidMuted(),
      raidZone: this.raid?.zone || ""
    }
  }

  private crawlMuted(place = this.place): boolean {
    return this.crawl.on && !this.crawl.armed && Boolean(this.crawl.place) && place === this.crawl.place
  }

  private raidMuted(place = this.place): boolean {
    return Boolean(this.raid?.on && this.raid.entered && this.raid.place && place === this.raid.place)
  }

  private timersMuted(place = this.place): boolean {
    return this.crawlMuted(place) || this.raidMuted(place)
  }

  private syncRaidPlace() {
    if (!this.raid?.on || !this.raid.entered || !this.zone) return
    if (!sameSpawnZone(spawnZone(this.zone), this.raid.zone)) return
    if (this.raid.place && this.place !== this.raid.place && !zoneIsInstanced(this.zone)) return
    if (zoneIsInstanced(this.zone) || this.raid.place === this.place || !this.raid.place) this.raid.place = this.place
  }

  /** Bind raid mute on an instance-style zone-in. A bare zone-in never binds, and ends a raid already entered. */
  private noteRaidZone() {
    if (!this.raid?.on || !this.zone) return
    const here = spawnZone(this.zone)
    if (!sameSpawnZone(here, this.raid.zone)) return
    if (!instanceStyleZone(this.zone)) {
      if (this.raid.entered) this.endRaid(this.lastT)
      return
    }
    this.bindRaid(this.lastT)
  }

  private bindRaid(t: number) {
    if (!this.raid?.on || !this.zone) return
    if (!this.raid.entered) this.raid.activatedAt = t || this.raid.activatedAt
    this.raid.entered = true
    this.raid.place = this.place
    this.openRaidWindow()
  }

  private endRaid(t: number) {
    const zone = this.raid?.zone || ""
    for (const row of this.raidWindows) {
      if (row.end === 0 && (!zone || sameSpawnZone(row.zone, zone))) row.end = t || row.start
    }
    this.raid = null
  }

  /** The zone-in after a create or add decides crawl vs Normal. Raid mute ignores a Solo suffix. */
  private decideZoneIn(t: number) {
    if (!this.zone || this.raid?.on) return
    const pending = this.pendingInstance
    if (!pending || pending.confirmed) return
    if (!sameSpawnZone(pending.zone, spawnZone(this.zone))) return
    const kind = classifyInstance({
      zoneIn: this.zone.raw,
      suffix: this.zone.scope === "Group" ? "group" : this.zone.scope === "Solo" ? "solo" : null,
      tier: this.zone.tier,
      difficulty: this.zone.difficulty,
      zone: this.zone.base
    })
    if (kind === "normal") {
      this.dropPending()
      return
    }
    if (kind === "crawl") {
      pending.tier = this.zone.tier
      pending.difficulty = this.zone.difficulty
      this.confirmPending(t)
    }
  }

  private startRaidMute(t: number, zone: string, fromMessage = false, createId: number | null = null) {
    if (this.suppressRaid) return
    this.dropRaidCrawl(zone)
    const already = this.raid?.on && sameSpawnZone(this.raid.zone, zone) ? this.raid : null
    this.raid = {
      on: true,
      zone,
      place: already?.place || "",
      startT: already?.startT || t,
      activatedAt: already?.activatedAt || t,
      createId: already?.createId ?? createId,
      entered: already?.entered === true
    }
    if (fromMessage && this.zone && sameSpawnZone(spawnZone(this.zone), zone)) this.bindRaid(t)
    else if (!fromMessage && !already) {
      this.raid.entered = false
      this.raid.place = ""
    }
  }

  private dropRaidCrawl(zone: string) {
    const pendingZone = this.pendingInstance?.zone || ""
    const crawlZone = this.crawl.zone || pendingZone
    if (this.crawl.on && this.crawl.auto && (!crawlZone || sameSpawnZone(crawlZone, zone))) {
      this.crawlRecords = this.crawlRecords.filter((row) => !(row.end === 0 && sameSpawnZone(row.zone, zone)))
      this.recordsView = null
      this.recordsRev++
      if (this.crawl.place) this.closeCrawlWindow(this.crawl.place, this.lastT)
      this.crawl = { ...CRAWL_OFF }
    }
    if (this.pendingInstance && sameSpawnZone(this.pendingInstance.zone, zone)) this.dropPending()
  }

  private applyZone(zone: ZoneHit | null) {
    this.zone = zone
    this.place = zone ? zoneLabel(zone) : ""
  }

  private pullMachine() {
    this.machine.zone = this.zone ? spawnZone(this.zone) : ""
    this.machine.place = this.place
    this.machine.suffix = this.zone?.scope === "Group" ? "group" : this.zone?.scope === "Solo" ? "solo" : null
    this.machine.tier = this.zone?.tier ?? null
    this.machine.difficulty = this.zone?.difficulty ?? null
    this.machine.pendingZone = this.pendingInstance?.zone || ""
    this.machine.pendingT = this.pendingInstance?.t || 0
    this.machine.inviteZone = this.pendingInvite?.zone || ""
    this.machine.inviteT = this.pendingInvite?.t || 0
    this.machine.inviteSuffix = this.pendingInvite?.suffix ?? null
    this.machine.inviteTier = this.pendingInvite?.tier ?? null
    this.machine.inviteDifficulty = this.pendingInvite?.difficulty ?? null
    this.machine.crawlOn = this.crawl.on
    this.machine.crawlArmed = this.crawl.armed
    this.machine.crawlAuto = this.crawl.auto
    this.machine.crawlPlace = this.crawl.place
    this.machine.crawlZone = this.crawl.zone
    this.machine.crawlStartT = this.crawl.startT
    this.machine.crawlActivatedAt = this.crawl.activatedAt
    this.machine.raidOn = this.raid?.on === true
    this.machine.raidZone = this.raid?.zone || ""
    this.machine.raidPlace = this.raid?.place || ""
    this.machine.raidCreateT = this.raid?.startT || 0
    this.machine.raidEnteredAt = this.raid?.entered ? this.raid.activatedAt || this.raid.startT : 0
    this.machine.suppressAuto = this.suppressAuto
    this.machine.suppressRaid = this.suppressRaid
    this.machine.suppressZone = this.suppressZone
    this.machine.suppressAt = this.suppressAt
    this.machine.restored = this.crawl.restored
  }

  private pushMachine(state: MachineState) {
    this.machine = state
    this.suppressAuto = state.suppressAuto
    this.suppressRaid = state.suppressRaid
    this.suppressZone = state.suppressZone
    this.suppressAt = state.suppressAt
    this.pendingInstance = state.pendingZone ? { zone: state.pendingZone, t: state.pendingT, place: this.place, confirmed: false, tier: state.tier, difficulty: state.difficulty } : null
    this.pendingInvite = state.inviteZone ? { zone: state.inviteZone, t: state.inviteT, suffix: state.inviteSuffix, tier: state.inviteTier, difficulty: state.inviteDifficulty, instance: state.inviteZone } : null
    this.crawl = state.crawlOn ? {
      on: true,
      armed: state.crawlArmed,
      place: state.crawlPlace,
      zone: state.crawlZone,
      activatedAt: state.crawlActivatedAt,
      startT: state.crawlStartT,
      restored: this.crawl.restored,
      auto: state.crawlAuto,
      noSuffix: true
    } : { ...CRAWL_OFF }
    this.raid = state.raidOn ? {
      on: true,
      zone: state.raidZone,
      place: state.raidPlace,
      startT: state.raidCreateT,
      activatedAt: state.raidEnteredAt || state.raidCreateT,
      createId: null,
      entered: state.raidEnteredAt > 0
    } : null
  }

  private applyMachineEvent(ev: LogEvent, ctx: SpawnContext, effects: boolean): boolean {
    this.pullMachine()
    let event: Parameters<typeof nextInstanceState>[1] | null = null
    if (ev.kind === "zone" && ctx.zone) event = { kind: "zone", t: ev.t, zone: ctx.zone, live: ctx.live }
    else if (ev.kind === "instance-invite") event = { kind: "invite", t: ev.t, zone: ev.zone, suffix: ev.suffix, tier: ev.tier, difficulty: ev.difficulty }
    else if ((ev.kind === "instance-create" || ev.kind === "instance-add" || ev.kind === "instance-remove") && isActiveCharacter(ev.name, ctx.character)) {
      event = ev.kind === "instance-create"
        ? { kind: "create", t: ev.t, zone: ev.zone, id: ev.id }
        : { kind: ev.kind === "instance-add" ? "add" : "remove", t: ev.t, zone: ev.zone, suffix: ev.suffix, live: ctx.live }
    } else if (ev.kind === "raid-instance") event = { kind: "raid-message", t: ev.t }
    else if (ev.kind === "crawl-complete") {
      this.lastCrawlComplete = ev.t
      event = { kind: "complete", t: ev.t, live: ctx.live }
    }
    else if (ev.kind === "xp" && ev.reward === "the Dungeon Crawl") event = { kind: "crawl-xp", t: ev.t }
    if (!event) return false
    const closingPlace = this.crawl.place
    const result = nextInstanceState(this.machine, event, effects)
    if (effects) this.applyEffects(result.effects, closingPlace)
    else if (ev.kind === "instance-create" || ev.kind === "instance-add" || ev.kind === "instance-remove") this.clearInstanceTimers(ev.zone, ev.t)
    this.pushMachine(result.state)
    if (effects && ev.kind === "crawl-complete") {
      this.ensureCompletedRecord(ev.t)
      this.closeCrawlRecord(ev.t, "completed")
      this.flushChestWait()
    }
    if (effects && ev.kind === "raid-instance") {
      const zone = this.raid?.zone || ""
      this.crawlRecords = this.crawlRecords.filter((row) => !(sameSpawnZone(row.zone, zone) && (row.end === 0 || row.outcome === "abandoned" && row.end === ev.t)))
      this.touchRecords()
    }
    return true
  }

  private applyEffects(effects: InstanceEffect[], closingPlace = this.crawl.place) {
    for (const effect of effects) {
      if (effect.type === "clear-timers") this.clearInstanceTimers(effect.zone, effect.t)
      else if (effect.type === "open-crawl" || effect.type === "bind-crawl") {
        if (effect.type === "bind-crawl") {
          this.crawl.on = true
          this.crawl.place = effect.place
          this.crawl.zone = effect.zone
          this.crawl.armed = false
        }
        if (effect.type === "open-crawl") {
          this.crawl.on = true
          this.crawl.startT = effect.t
          this.crawl.zone = effect.zone
          this.crawl.auto = effect.auto
        }
        this.openCrawlWindow()
        this.openCrawlRecord(this.crawl.startT || effect.t, this.crawl.auto)
      } else if (effect.type === "close-crawl") {
        if (closingPlace) this.closeCrawlWindow(closingPlace, effect.t)
        this.closeCrawlRecord(effect.t, effect.outcome)
      } else if (effect.type === "open-raid-window") this.openRaidWindow()
      else if (effect.type === "close-raid-window") {
        for (const row of this.raidWindows) if (row.end === 0 && sameSpawnZone(row.zone, effect.zone)) row.end = effect.t || row.start
      }
    }
  }

  private expiryNow(now: number): number {
    if (this.logReplay && this.lastT) return this.lastT
    return now
  }

  private expireCrawl(now: number) {
    if (!now) return
    this.pullMachine()
    const result = nextInstanceState(this.machine, { kind: "expire", t: now })
    const closingPlace = this.crawl.place
    this.applyEffects(result.effects, closingPlace)
    this.pushMachine(result.state)
  }

  private skipCounted(t: number): boolean {
    if (!this.replaying || !this.countedThrough) return false
    if (t > this.countedThrough) {
      this.replaying = false
      return false
    }
    if (t < this.countedThrough) return true
    this.replaySeq++
    if (this.replaySeq <= this.countedSeq) return true
    this.replaying = false
    return false
  }

  private markCounted(t: number) {
    if (this.replaying) return
    if (t > this.countedThrough) {
      this.countedThrough = t
      this.countedSeq = 1
      return
    }
    if (t === this.countedThrough) this.countedSeq++
  }

  private endCrawl(endT: number, outcome: CrawlOutcome = "abandoned") {
    if (this.crawl.on && this.crawl.place) this.closeCrawlWindow(this.crawl.place, endT || this.lastT)
    this.closeCrawlRecord(endT || this.lastT, outcome)
    this.crawl = { ...CRAWL_OFF }
    this.dropPending()
    this.trimCrawlWindows(endT || this.lastT)
  }

  private dropPending() {
    this.pendingInstance = null
    this.pendingInvite = null
  }

  private openCrawlWindow() {
    if (!this.crawl.place) return
    if (this.crawlWindows.some((row) => row.end === 0 && row.place === this.crawl.place)) return
    this.crawlWindows.push({
      place: this.crawl.place,
      zone: this.crawl.zone,
      start: this.crawl.startT || this.lastT,
      end: 0
    })
    this.trimCrawlWindows(this.lastT)
  }

  private closeCrawlWindow(place: string, endT: number) {
    for (const row of this.crawlWindows) {
      if (row.end === 0 && row.place === place) row.end = endT || row.start
    }
  }

  private trimCrawlWindows(now: number) {
    this.crawlWindows = this.crawlWindows.filter((row) => row.end === 0 || !now || now - row.end < CRAWL_WINDOW_KEEP_MS).slice(-CRAWL_WINDOW_CAP)
  }

  private inCrawlWindow(place: string, t: number): boolean {
    if (this.crawlMuted(place)) return true
    return this.crawlWindows.some((row) => row.place === place && t >= row.start && (row.end === 0 || t <= row.end))
  }

  private openRaidWindow() {
    if (!this.raid?.place) return
    if (this.raidWindows.some((row) => row.end === 0 && row.place === this.raid?.place)) return
    this.raidWindows.push({
      place: this.raid.place,
      zone: this.raid.zone,
      start: this.raid.activatedAt || this.lastT,
      end: 0
    })
    this.raidWindows.sort((a, b) => a.start - b.start)
    this.raidWindows = this.raidWindows.slice(-CRAWL_WINDOW_CAP)
  }

  private closeRaidWindow(place: string, endT: number) {
    for (const row of this.raidWindows) {
      if (row.end === 0 && row.place === place) row.end = endT || row.start
    }
  }

  private inRaidWindow(place: string, t: number): boolean {
    if (this.raidMuted(place)) return true
    return this.raidWindows.some((row) => row.place === place && t >= row.start && (row.end === 0 || t <= row.end))
  }

  private syncCrawlPlace(live: boolean) {
    if (!this.crawl.on) return
    if (this.crawl.armed) {
      if (!live) return
      if (zoneIsInstanced(this.zone) && this.place) {
        this.crawl.armed = false
        this.crawl.place = this.place
        this.crawl.zone = this.zone ? spawnZone(this.zone) : placeZoneName(this.place)
        if (!this.crawl.startT) this.crawl.startT = this.lastT
        this.openCrawlWindow()
        this.openCrawlRecord(this.crawl.startT, this.crawl.auto)
      }
      return
    }
  }

  private crawlEventApplies(live: boolean, t: number): boolean {
    if (!this.crawl.on) return false
    if (live) return true
    return this.crawl.restored && (!this.crawl.startT || t >= this.crawl.startT)
  }

  private crawlCompleteApplies(live: boolean, t: number): boolean {
    if (!this.crawl.on) return false
    if (this.crawl.auto) return true
    return this.crawlEventApplies(live, t)
  }

  private onCrawlComplete(live: boolean, t: number) {
    if (this.crawl.on && !this.crawlCompleteApplies(live, t)) return
    this.lastCrawlComplete = t
    if (!this.crawl.on) this.confirmPending(t)
    this.ensureCompletedRecord(t)
    if (this.crawl.on) this.endCrawl(t, "completed")
    else this.closeCrawlRecord(t, "completed")
    this.dropPending()
    this.flushChestWait()
  }

  private onInstance(ev: Extract<LogEvent, { kind: "instance-create" | "instance-add" | "instance-remove" }>, ctx: SpawnContext) {
    if (!isActiveCharacter(ev.name, ctx.character)) return
    this.clearInstanceTimers(ev.zone, ev.t)
    const live = ctx.live === true
    if (ev.kind === "instance-remove") {
      if (this.raid?.on && sameSpawnZone(this.raid.zone, ev.zone) && ev.t >= (this.raid.startT || 0)) this.endRaid(ev.t)
      if (this.suppressAuto && this.suppressZone && sameSpawnZone(this.suppressZone, ev.zone)) {
        this.suppressAuto = false
        this.suppressRaid = false
        this.suppressZone = ""
        this.suppressAt = 0
      }
      if (this.suppressRaid && this.suppressZone && sameSpawnZone(this.suppressZone, ev.zone)) {
        this.suppressRaid = false
        this.suppressZone = ""
        this.suppressAt = 0
      }
      const zone = this.crawl.zone || this.pendingInstance?.zone || ""
      const removed = classifyInstance({ suffix: ev.suffix, zone: ev.zone })
      if (removed === "normal") {
        if (this.crawl.on && this.crawl.armed && !this.crawl.auto) return
        if (this.pendingInstance && !this.pendingInstance.confirmed && sameSpawnZone(this.pendingInstance.zone, ev.zone)) return
        if (this.crawl.on && this.crawl.noSuffix && zone && sameSpawnZone(zone, ev.zone)) return
        if (zone && sameSpawnZone(zone, ev.zone) && ev.t >= (this.crawl.startT || this.pendingInstance?.t || 0)) {
          this.crawlRecords = this.crawlRecords.filter((row) => !(row.end === 0 && sameSpawnZone(row.zone, ev.zone)))
          this.touchRecords()
          if (this.crawl.on && this.crawl.place) this.closeCrawlWindow(this.crawl.place, ev.t)
          this.crawl = { ...CRAWL_OFF }
          this.dropPending()
        }
        return
      }
      if (this.crawl.on && this.crawl.armed && !this.crawl.auto) return
      if (this.crawl.on && (this.crawl.auto || this.crawlEventApplies(live, ev.t)) && zone && sameSpawnZone(zone, ev.zone) && ev.t >= (this.crawl.startT || 0)) {
        this.endCrawl(ev.t, "abandoned")
        return
      }
      if (this.pendingInstance && !this.pendingInstance.confirmed && sameSpawnZone(this.pendingInstance.zone, ev.zone)) this.dropPending()
      return
    }
    if (ev.kind === "instance-add" && this.raid?.on && sameSpawnZone(this.raid.zone, ev.zone) && !this.raid.entered && ev.t - (this.raid.startT || 0) <= 2 * 60_000) return
    if (this.raid?.on) this.endRaid(ev.t)
    if (this.crawl.on && !this.crawl.armed) {
      const applies = this.crawl.auto || this.crawlEventApplies(live, ev.t)
      if (applies) this.endCrawl(ev.t, "abandoned")
    } else if (this.pendingInstance && !this.pendingInstance.confirmed) {
      this.dropPending()
    }
    if (ev.kind === "instance-create") {
      this.suppressAuto = false
      this.suppressZone = ""
      this.suppressRaid = false
      this.suppressAt = 0
      if (classifyInstance({ created: true, createId: ev.id, zone: ev.zone }) === "raid") {
        this.startRaidMute(ev.t, ev.zone, false, ev.id)
        return
      }
      if (classifyInstance({ zone: ev.zone, tier: 0, difficulty: "Normal" }) === "normal") return
      this.beginPending(ev.t, ev.zone, null, null)
      return
    }
    const invite = this.pendingInvite && sameSpawnZone(this.pendingInvite.zone, ev.zone) && ev.t - this.pendingInvite.t <= CRAWL_INVITE_MS
      ? this.pendingInvite
      : null
    this.pendingInvite = null
    if (this.suppressAuto && this.suppressZone && sameSpawnZone(this.suppressZone, ev.zone)) return
    this.suppressAuto = false
    this.suppressRaid = false
    this.suppressZone = ""
    this.suppressAt = 0
    // Invite is secondary. The next instance zone-in confirms or drops the pending crawl.
    this.beginPending(invite?.t ?? ev.t, ev.zone, invite?.tier ?? null, invite?.difficulty ?? null)
    if (invite && classifyInstance({ suffix: invite.suffix, tier: invite.tier, difficulty: invite.difficulty, zone: invite.zone, zoneIn: invite.instance }) === "normal") {
      this.dropPending()
    }
  }

  private beginPending(t: number, zone: string, tier: number | null, difficulty: string | null) {
    this.pendingInstance = { zone, t, place: this.place, confirmed: false, tier, difficulty }
  }

  private confirmPending(t: number, auto = true) {
    if (this.crawl.on || this.raid?.on) return
    const pending = this.pendingInstance
    if (!pending) return
    pending.confirmed = true
    this.crawl = {
      on: true,
      armed: true,
      place: "",
      zone: "",
      activatedAt: t || pending.t,
      startT: pending.t || t,
      restored: false,
      auto,
      noSuffix: Boolean(this.zone && !this.zone.scope)
    }
    if (this.zone && sameSpawnZone(spawnZone(this.zone), pending.zone)) this.syncCrawlPlace(true)
    this.openCrawlRecord(pending.t || t, auto)
  }

  private onCrawlLoot(ev: Extract<LogEvent, { kind: "loot" }>) {
    if (ev.from !== "Reward Chest") return
    const kind = currencyKind(ev.item)
    if (!kind) return
    const row = this.lootRecord(ev.t)
    if (!row) {
      if (this.chestWait.length < 20) this.chestWait.push({ t: ev.t, item: ev.item, count: ev.count })
      return
    }
    if (kind === "mote") row.motes += ev.count
    else row.fragments += ev.count
    this.touchRecords()
  }

  private flushChestWait() {
    const waiting = this.chestWait.splice(0)
    for (const row of waiting) {
      const kind = currencyKind(row.item)
      const record = this.lootRecord(row.t)
      if (!kind || !record) continue
      if (kind === "mote") record.motes += row.count
      else record.fragments += row.count
      this.touchRecords()
    }
  }

  private lootRecord(t: number): CrawlRecord | null {
    const open = this.crawlRecords.find((row) => row.end === 0)
    if (open) return open
    for (let i = this.crawlRecords.length - 1; i >= 0; i--) {
      const row = this.crawlRecords[i]
      if (row.outcome === "completed" && row.end && t >= row.end && t - row.end <= CRAWL_CHEST_TAIL_MS) return row
    }
    return null
  }

  private openCrawlRecord(start: number, auto: boolean) {
    const zone = this.crawl.zone || this.pendingInstance?.zone || (this.zone ? spawnZone(this.zone) : "")
    if (!zone || !start) return
    const id = crawlRecordId(start, zone)
    const open = this.crawlRecords.find((row) => row.end === 0)
    if (open) {
      if (open.id === id || sameSpawnZone(open.zone, zone)) {
        if (this.crawl.place && open.place !== this.crawl.place) {
          open.place = this.crawl.place
          this.touchRecords()
        }
        return
      }
      this.closeCrawlRecord(start, "abandoned")
    }
    if (this.crawlRecords.some((row) => row.id === id)) return
    if (this.raid?.on) return
    this.crawlRecords.push({
      id,
      zone,
      place: this.crawl.place || this.pendingInstance?.place || "",
      start,
      end: 0,
      durationMs: 0,
      outcome: "open",
      motes: 0,
      fragments: 0,
      auto,
      tier: this.pendingInstance?.tier ?? (this.zone?.tier ?? null),
      difficulty: this.pendingInstance?.difficulty ?? (this.zone?.difficulty ?? null)
    })
    this.trimCrawlRecords()
    this.touchRecords()
  }

  private closeCrawlRecord(endT: number, outcome: CrawlOutcome) {
    const open = this.crawlRecords.find((row) => row.end === 0)
    if (!open) return
    open.end = endT || open.start
    open.durationMs = Math.max(0, open.end - open.start)
    open.outcome = outcome === "open" ? "abandoned" : outcome
    if (this.crawl.place) open.place = this.crawl.place
    this.trimCrawlRecords()
    this.touchRecords()
  }

  private ensureCompletedRecord(t: number) {
    if (this.raid?.on) return
    if (this.crawlRecords.some((row) => row.end === 0)) return
    const zone = this.crawl.zone || this.pendingInstance?.zone || (this.zone ? spawnZone(this.zone) : "")
    if (!zone) return
    const cut = this.instanceCut.get(spawnZoneKey(zone))
    for (let i = this.crawlRecords.length - 1; i >= 0; i--) {
      const row = this.crawlRecords[i]
      if (row.outcome !== "abandoned" || !sameSpawnZone(row.zone, zone)) continue
      if (cut && cut.t > row.end) break
      row.end = 0
      row.durationMs = 0
      row.outcome = "open"
      this.touchRecords()
      return
    }
    const start = this.crawl.startT || this.pendingInstance?.t || t
    const id = crawlRecordId(start, zone)
    if (this.crawlRecords.some((row) => row.id === id || (row.outcome === "completed" && row.end === t && sameSpawnZone(row.zone, zone)))) return
    this.crawlRecords.push({
      id,
      zone,
      place: this.crawl.place || this.place || "",
      start,
      end: 0,
      durationMs: 0,
      outcome: "open",
      motes: 0,
      fragments: 0,
      auto: true,
      tier: this.pendingInstance?.tier ?? (this.zone?.tier ?? null),
      difficulty: this.pendingInstance?.difficulty ?? (this.zone?.difficulty ?? null)
    })
    this.touchRecords()
  }

  private touchRecords() {
    this.recordsView = null
    this.recordsRev++
  }

  private trimCrawlRecords() {
    if (this.crawlRecords.length > CRAWL_RECORD_CAP) {
      this.crawlRecords = this.crawlRecords.slice(-CRAWL_RECORD_CAP)
      this.touchRecords()
    }
  }

  private mergeCrawlRecords(older: CrawlRecord[]) {
    for (const row of older) {
      const same = this.crawlRecords.find((have) =>
        have.id === row.id
        || (have.start === row.start && sameSpawnZone(have.zone, row.zone))
        || (sameSpawnZone(have.zone, row.zone) && have.start <= (row.end || Number.POSITIVE_INFINITY) && row.start <= (have.end || Number.POSITIVE_INFINITY) && (have.end === 0 || row.end === 0 || Math.abs(have.end - row.end) < 1000))
      )
      if (!same) {
        this.crawlRecords.push({ ...row })
        continue
      }
      if (row.start && (!same.start || row.start < same.start)) {
        same.start = row.start
        same.id = crawlRecordId(same.start, same.zone)
      }
      if (same.end === 0 && row.end) {
        same.end = row.end
        same.durationMs = row.durationMs
        same.outcome = row.outcome
      } else if (same.end && row.end === 0) {
        // Live already closed this crawl.
      } else if (row.end && same.end && row.outcome === "completed") {
        same.outcome = "completed"
        same.end = Math.max(same.end, row.end)
        same.durationMs = Math.max(0, same.end - same.start)
      }
      same.motes = Math.max(same.motes, row.motes)
      same.fragments = Math.max(same.fragments, row.fragments)
      if (!same.place && row.place) same.place = row.place
      if (same.tier == null && row.tier != null) same.tier = row.tier
      if (!same.difficulty && row.difficulty) same.difficulty = row.difficulty
    }
    this.crawlRecords.sort((a, b) => a.start - b.start)
    this.trimCrawlRecords()
    this.touchRecords()
  }

  /** Drop timers from earlier instances of this zone. Open-world rows for the same name stay. */
  private clearInstanceTimers(zone: string, t: number) {
    const key = spawnZoneKey(zone)
    const prev = this.instanceCut.get(key)
    if (!prev || t > prev.t) this.instanceCut.set(key, { zone, t })
    this.dropInstanceRows(zone, t)
    if (this.zone && sameSpawnZone(spawnZone(this.zone), zone)) this.visit++
  }

  private dropInstanceRows(zone: string, t: number) {
    const match = (place: string, timerZone: string, diedAt: number) =>
      instancedPlace(place) && (sameSpawnZone(timerZone, zone) || sameSpawnZone(placeZoneName(place), zone)) && diedAt <= t
    this.timers = this.timers.filter((timer) => !match(timer.place, timer.zone, timer.diedAt))
    for (const key of [...this.last.keys()]) {
      const place = key.slice(0, key.lastIndexOf("|"))
      const death = this.last.get(key)
      if (death && match(place, placeZoneName(place), death.t)) this.last.delete(key)
    }
    for (const key of [...this.met.keys()]) {
      const place = key.slice(0, key.lastIndexOf("|"))
      const seen = this.met.get(key) ?? 0
      if (match(place, placeZoneName(place), seen)) this.met.delete(key)
    }
  }

  /** Take in an older part of the same log. */
  absorb(older: SpawnTracker) {
    const zone = older.zone
    if (!this.zone && zone) this.applyZone(zone)
    if (zone) for (const row of this.homeless.splice(0)) this.died(row.event, zone, row.credited)
    for (const [key, death] of older.last) if (!this.last.has(key) && !this.met.has(key)) this.last.set(key, { t: death.t, visit: -1 })
    for (const key of older.trash) this.trash.add(key)
    for (const timer of older.timers) {
      if (this.timers.some((row) => row.id === timer.id) || this.trash.has(spawnKey(timer.zone, timer.mob))) continue
      if (this.unique(timer.zone, timer.mob) && (this.met.get(`${timer.place}|${mobKey(timer.mob)}`) ?? 0) > timer.diedAt + TRAIL_MS) continue
      const newer = this.timers.some((row) => row.place === timer.place && mobKey(row.mob) === mobKey(timer.mob) && row.diedAt > timer.diedAt)
      if (newer && this.unique(timer.zone, timer.mob)) continue
      if (this.inCrawlWindow(timer.place, timer.diedAt) || this.inRaidWindow(timer.place, timer.diedAt)) continue
      this.timers.push(timer)
    }
    this.timers.sort((a, b) => a.diedAt - b.diedAt)
    this.kills = [...older.kills, ...this.kills].slice(-60)
    for (const [zoneKey, cut] of older.instanceCut) {
      const have = this.instanceCut.get(zoneKey)
      if (!have || cut.t > have.t) this.instanceCut.set(zoneKey, cut)
    }
    for (const cut of this.instanceCut.values()) this.dropInstanceRows(cut.zone, cut.t)
    this.mergeCrawlRecords(older.crawlRecords)
    if (!this.suppressAuto && older.suppressAuto) {
      this.suppressAuto = older.suppressAuto
      this.suppressZone = older.suppressZone
    }
    if (!this.pendingInstance && older.pendingInstance) this.pendingInstance = { ...older.pendingInstance }
    if (!this.pendingInvite && older.pendingInvite) this.pendingInvite = { ...older.pendingInvite }
    if (!this.suppressRaid && !this.raid?.on && older.raid?.on) {
      const cut = this.instanceCut.get(spawnZoneKey(older.raid.zone))
      if (!(cut && older.raid.startT && cut.t > older.raid.startT)) this.raid = { ...older.raid }
    }
    const adopted = this.raid?.on === true && older.raid?.on === true && this.raid.startT === older.raid.startT
    for (const row of older.raidWindows) {
      const copy = { ...row }
      if (!adopted && copy.end === 0) {
        const cut = this.instanceCut.get(spawnZoneKey(copy.zone))
        copy.end = cut?.t || copy.start
      }
      if (!this.raidWindows.some((have) => have.place === copy.place && have.start === copy.start)) this.raidWindows.push(copy)
    }
    this.raidWindows.sort((a, b) => a.start - b.start)
    this.raidWindows = this.raidWindows.slice(-CRAWL_WINDOW_CAP)
    this.syncRaidPlace()
    if (!this.crawl.on && older.crawl.on) {
      const zone = older.crawl.zone || older.pendingInstance?.zone || ""
      const cut = zone ? this.instanceCut.get(spawnZoneKey(zone)) : undefined
      const finished = this.crawlRecords.some((row) => row.end > 0 && sameSpawnZone(row.zone, zone) && row.start >= (older.crawl.startT || 0) - 1000)
      if (!finished && !(cut && older.crawl.startT && cut.t > older.crawl.startT)) {
        this.crawl = { ...older.crawl }
        this.crawlWindows = [...older.crawlWindows.map((row) => ({ ...row })), ...this.crawlWindows]
      }
    }
    if (this.zone && this.pendingInstance && this.lastZoneT >= this.pendingInstance.t) {
      this.applyMachineEvent({ kind: "zone", t: this.lastZoneT, raw: "", stamp: "", zone: this.zone }, { zone: this.zone, credited: false, live: true }, true)
    }
    if (this.crawl.on && this.lastCrawlComplete && this.lastCrawlComplete >= (this.crawl.startT || 0)) {
      this.endCrawl(this.lastCrawlComplete, "completed")
    }
    this.flushChestWait()
    if (!this.crawl.on) {
      for (const row of this.crawlRecords) {
        if (row.end === 0) {
          row.end = row.start
          row.durationMs = 0
          row.outcome = "abandoned"
        }
      }
      this.touchRecords()
    }
    this.syncCrawlPlace(true)
  }

  /** Two of it are not up at once: a proper name, or one the wiki lists as named. */
  private unique(zone: string, mob: string): boolean {
    return !this.many.has(mobKey(mob)) && (properName(mob) || Boolean(this.row(zone, mob)?.named))
  }

  /**
   * The wiki names some trash with no article, such as "froglok krup knight".
   * One that is up again long before it could respawn is another of the same kind.
   */
  private sawAnother(zone: string, mob: string, place: string, death: LastDeath, t: number): boolean {
    if (properName(mob)) return false
    const row = this.row(zone, mob)
    if (!row?.named) return false
    if (this.many.has(mobKey(mob))) return true
    const early = t > death.t && t - death.t < ((this.time(zone, mob).seconds ?? GUESS_SEC) * 1000) / 2
    if (!early || death.visit !== this.visit) return false
    this.many.add(mobKey(mob))
    if (row.seconds == null && !row.placeholders.length && this.book.track[spawnKey(zone, mob)] === undefined) {
      // Nothing on its page says it is a mob to camp.
      this.trash.add(spawnKey(zone, mob))
      this.timers = this.timers.filter((timer) => !(timer.place === place && mobKey(timer.mob) === mobKey(mob)))
    }
    return true
  }

  private died(ev: LogEvent & { kind: "death" }, zone: ZoneHit, credited: boolean) {
    const mob = ev.victim.trim().replace(/^An? (?=[a-z])/, (article) => article.toLowerCase())
    const base = spawnZone(zone)
    const place = zoneLabel(zone)
    const key = spawnKey(base, mob)
    const lastKey = `${place}|${mobKey(mob)}`
    if (this.inCrawlWindow(place, ev.t) || this.inRaidWindow(place, ev.t)) {
      const tracked = this.tracked(base, mob)
      if (this.timersMuted(place) && skipCrawlKillList(mob, this.character, this.catalog, tracked)) return
      if (tracked === null && !credited && !/^an?\s/i.test(mob)) return
      this.kills.push({ mob, zone: base, t: ev.t, place })
      if (this.kills.length > 60) this.kills.shift()
      return
    }
    const before = this.last.get(lastKey)
    if (before && properName(mob) && ev.t - before.t < TRAIL_MS && ev.t > before.t) this.many.add(mobKey(mob))
    // Killed without another line in between, so the death itself is the sighting.
    if (before && !this.sawAnother(base, mob, place, before, ev.t)) this.learn(key, mob, base, before, ev.t, zone)
    this.last.delete(lastKey)
    this.last.set(lastKey, { t: ev.t, visit: this.visit })
    if (this.last.size > 2000) this.last.delete(this.last.keys().next().value as string)

    const tracked = this.tracked(base, mob)
    if (tracked === null && !credited && !/^an?\s/i.test(mob)) return
    this.kills.push({ mob, zone: base, t: ev.t, place })
    if (this.kills.length > 60) this.kills.shift()
    if (!tracked) return
    const id = `${ev.t}|${mobKey(mob)}`
    if (this.cleared.includes(id)) return
    const unique = this.unique(base, mob)
    const same = this.timers.filter((row) => row.place === place && mobKey(row.mob) === mobKey(mob) && row.id !== id)
    const drop = new Set<string>()
    for (const row of same) {
      // A new death means an older one came back already.
      if (unique && row.diedAt <= ev.t) drop.add(row.id)
      else if (this.dueAt(row) <= ev.t) drop.add(row.id)
    }
    const kept = same.filter((row) => !drop.has(row.id))
    if (!unique && kept.length + 1 >= TRASH_COUNT && this.book.track[key] === undefined) {
      this.trash.add(key)
      this.timers = this.timers.filter((row) => !same.includes(row))
      return
    }
    for (const row of kept.slice(0, Math.max(0, kept.length - COMMON_CAP + 1))) drop.add(row.id)
    this.timers = this.timers.filter((row) => !drop.has(row.id) && row.id !== id)
    this.timers.push({ id, mob, place, zone: base, diedAt: ev.t })
    if (this.timers.length > TIMER_CAP) this.timers.shift()
  }

  /** A line names a mob that has its own name, after it died. */
  private alive(name: string, t: number) {
    if (!name || !this.zone || !this.place || /^you$/i.test(name) || !(properName(name) || this.listedNamed(name))) return
    const place = this.place
    const zone = spawnZone(this.zone)
    const lastKey = `${place}|${mobKey(name)}`
    const death = this.last.get(lastKey)
    if (!death) {
      if (this.met.has(lastKey)) return
      if (this.met.size < 3000) this.met.set(lastKey, t)
    } else {
      if (t - death.t < TRAIL_MS || this.sawAnother(zone, name, place, death, t) || !this.unique(zone, name)) return
      this.learn(spawnKey(zone, name), name, zone, death, t, this.zone)
      this.last.delete(lastKey)
      this.met.set(lastKey, t)
    }
    const old = (row: SpawnTimer) => row.place === place && mobKey(row.mob) === mobKey(name) && row.diedAt + TRAIL_MS < t
    if (this.timers.some(old) && this.unique(zone, name)) this.timers = this.timers.filter((row) => !old(row))
  }

  /** Named on the wiki in some zone. Cheap enough for every combat line. */
  private listedNamed(name: string): boolean {
    return this.catalog.mobs.get(mobKey(name))?.some((row) => row.named) ?? false
  }

  private learn(key: string, mob: string, zone: string, death: LastDeath, t: number, where: ZoneHit) {
    const sec = Math.round((t - death.t) / 1000)
    if (sec < MIN_GAP_SEC || sec > MAX_GAP_SEC) return
    // In an instance, a zone line, a login, or a new instance ends the gap.
    // Open-world zoning out and back is still a respawn sample, capped at 2× catalog time.
    if (zoneIsInstanced(where) && death.visit !== this.visit) return
    const known = this.listedSeconds(zone, mob)
    if (known != null && sec > known * 2) return
    if (this.tracked(zone, mob) !== true) return
    const row = this.book.gaps[key] ?? { mob, zone, gaps: [] }
    if (row.gaps.some((gap) => gap.t === death.t)) return
    row.gaps = [...row.gaps, { t: death.t, sec }].sort((a, b) => a.t - b.t).slice(-GAP_CAP)
    delete this.book.gaps[key]
    this.book.gaps[key] = row
    const keys = Object.keys(this.book.gaps)
    if (keys.length > MOB_CAP) delete this.book.gaps[keys[0]]
  }

  /** Null when nothing says to track it or not to. */
  private tracked(zone: string, mob: string): boolean | null {
    const chosen = this.book.track[spawnKey(zone, mob)]
    if (chosen !== undefined) return chosen
    if (this.trash.has(spawnKey(zone, mob))) return null
    const row = this.row(zone, mob)
    if (row?.never) return false
    if (row && (row.named || row.seconds != null || row.placeholders.length || properName(mob))) return true
    return this.holderFor(zone, mob).length ? true : null
  }

  private row(zone: string, mob: string): RespawnMob | null {
    const rows = this.catalog.mobs.get(mobKey(mob))
    if (!rows) return null
    const here = spawnZoneKey(zone)
    const exact = rows.find((row) => row.zones.includes(here))
    if (exact) return exact
    // The log and the wiki name some zones differently. A full name found once is enough.
    return rows.length === 1 && (properName(mob) || rows[0].named) && mob.trim().includes(" ") ? rows[0] : null
  }

  private holderFor(zone: string, mob: string): string[] {
    const here = spawnZoneKey(zone)
    return (this.catalog.holders.get(mobKey(mob)) || []).filter((row) => row.zones.includes(here)).map((row) => row.name)
  }

  private zoneTime(zone: string): { seconds: number; wiki: string } | null {
    const here = zoneTimerKey(zone)
    const exact = this.catalog.zones.get(here)
    if (exact) return exact
    let best = ""
    // "South Qeynos" takes the time of "Qeynos".
    for (const key of this.catalog.zones.keys()) if (key.length >= 5 && key.length > best.length && here.includes(key)) best = key
    return best ? this.catalog.zones.get(best) ?? null : null
  }

  /** Catalog, placeholder, or zone time, without anything learned from the log. */
  private listedSeconds(zone: string, mob: string): number | null {
    const row = this.row(zone, mob)
    if (row?.seconds) return row.seconds
    const named = this.holderFor(zone, mob).map((name) => this.row(zone, name)).find((found) => found?.seconds)
    if (named?.seconds) return named.seconds
    if (!knownRaidName(mob)) return this.zoneTime(zone)?.seconds ?? null
    return null
  }

  time(zone: string, mob: string): SpawnTime & { wiki: string } {
    const key = spawnKey(zone, mob)
    const row = this.row(zone, mob)
    const gaps = this.book.gaps[key]?.gaps || []
    const seen = gaps.length
    const set = this.book.set[key]
    if (set) return { seconds: set.sec, variance: 0, source: "you", seen, wiki: row?.wiki || "" }
    let seconds = row?.seconds ?? null
    let variance = row?.variance ?? 0
    let source: SpawnSource = "wiki"
    let wiki = row?.wiki || ""
    let estimate = row?.estimate === true
    if (seconds == null) {
      // A placeholder shares the spawn point of the mob it holds.
      const named = this.holderFor(zone, mob).map((name) => this.row(zone, name)).find((found) => found?.seconds)
      if (named?.seconds) {
        seconds = named.seconds
        variance = named.variance
        wiki = named.wiki
        estimate = named.estimate
      }
    }
    // A raid boss is never on the zone's trash timer.
    if (seconds == null && !knownRaidName(mob)) {
      const fallback = this.zoneTime(zone)
      if (fallback) {
        seconds = fallback.seconds
        variance = 0
        source = "zone"
        wiki = fallback.wiki
      }
    }
    const ceiling = seconds != null ? seconds * 2 : MAX_GAP_SEC
    const clean = gaps.filter((gap) => gap.sec <= ceiling)
    const learned = learnedSeconds(clean, this.unique(zone, mob))
    if (learned) {
      const mine = { seconds: learned.seconds, variance: 0, source: "log" as const, seen, wiki, estimate: learned.bound }
      if (seconds == null) return mine
      if (!learned.bound) {
        const faster = learned.seconds < (seconds - variance) * 0.95
        // With placeholders in the way, long gaps are several respawns.
        const slower = !row?.placeholders.length && learned.count >= 3 && learned.seconds > (seconds + variance) * 1.1 && steady(clean)
        if (faster || slower) return mine
      } else if (learned.seconds < seconds) {
        // One clean gap shorter than the catalog is an upper bound, never a longer timer.
        return mine
      }
    }
    return { seconds, variance, source: seconds == null ? "none" : source, seen, wiki, estimate }
  }

  private dueAt(timer: SpawnTimer): number {
    const time = this.time(timer.zone, timer.mob)
    return time.seconds == null ? Infinity : timer.diedAt + (time.seconds - time.variance) * 1000
  }

  /** Drops timers whose mob has long been back. Keeps the list to what you can act on. */
  private prune(now: number) {
    const keep = this.timers.filter((timer) => {
      const time = this.time(timer.zone, timer.mob)
      if (time.seconds == null) return now - timer.diedAt < UNKNOWN_KEEP_MS
      const late = timer.diedAt + (time.seconds + time.variance) * 1000
      return now < late + Math.max(5 * 60_000, Math.min(time.seconds * 1000, 60 * 60_000))
    })
    if (keep.length !== this.timers.length) this.timers = keep
  }

  /** Timers that just came inside the warning time. Each is given once. */
  due(now: number): SpawnNotice[] {
    this.expireCrawl(this.expiryNow(now))
    if (this.timersMuted()) return []
    const out: SpawnNotice[] = []
    const warnMs = this.book.warnSec * 1000
    for (const timer of this.timers) {
      const left = this.dueAt(timer) - now
      if (left > warnMs) {
        // A longer time was typed after the warning.
        this.warned.delete(timer.id)
        continue
      }
      if (left <= 0 || this.warned.has(timer.id) || (this.book.hereOnly && !this.isHere(timer))) continue
      this.warned.add(timer.id)
      out.push({ mob: timer.mob, zone: timer.zone, seconds: Math.ceil(left / 1000), placeholderFor: this.holderFor(timer.zone, timer.mob) })
    }
    if (this.warned.size > 400) this.warned = new Set([...this.warned].slice(-200))
    return out
  }

  private isHere(timer: SpawnTimer): boolean {
    return this.zone != null && this.place === timer.place
  }

  /** A countdown is close enough that the screen should tick. */
  ticking(now: number): boolean {
    return this.timers.some((timer) => Math.abs(this.dueAt(timer) - now) < 60 * 60_000)
  }

  clear(id: string) {
    if (!this.timers.some((row) => row.id === id)) return
    this.timers = this.timers.filter((row) => row.id !== id)
    this.cleared = [...this.cleared, id].slice(-CLEARED_CAP)
  }

  /** Start or stop tracking a mob. Starting picks up a kill that is already in the log. */
  track(zone: string, mob: string, on: boolean) {
    const key = spawnKey(zone, mob)
    delete this.book.track[key]
    this.book.track[key] = on
    if (!on) {
      this.timers = this.timers.filter((row) => spawnKey(row.zone, row.mob) !== key)
      return
    }
    const kill = [...this.kills].reverse().find((row) => spawnKey(row.zone, row.mob) === key && this.trackableKill(row))
    if (!kill || this.timers.some((row) => spawnKey(row.zone, row.mob) === key)) return
    const place = kill.place || (this.zone && spawnZoneKey(this.zone.base) === spawnZoneKey(zone) ? zoneLabel(this.zone) : zone)
    this.timers.push({ id: `${kill.t}|${mobKey(mob)}`, mob: kill.mob, place, zone: kill.zone, diedAt: kill.t })
  }

  private trackableKill(kill: SpawnKill): boolean {
    const place = kill.place || ""
    if (place && (this.inCrawlWindow(place, kill.t) || this.inRaidWindow(place, kill.t))) return false
    if (!instancedPlace(place)) return true
    const cut = this.instanceCut.get(spawnZoneKey(kill.zone))
    return !cut || kill.t > cut.t
  }

  setTime(zone: string, mob: string, sec: number | null) {
    const key = spawnKey(zone, mob)
    delete this.book.set[key]
    if (sec != null) this.book.set[key] = { mob, zone, sec }
  }

  forget(key: string) {
    delete this.book.gaps[key]
    delete this.book.set[key]
  }

  view(now: number): SpawnView {
    this.expireCrawl(this.expiryNow(now))
    this.prune(now)
    const muted = this.timersMuted()
    const timers = this.timers.map((timer): SpawnTimerView => {
      const time = this.time(timer.zone, timer.mob)
      const early = time.seconds == null ? null : timer.diedAt + (time.seconds - time.variance) * 1000
      const late = time.seconds == null ? null : timer.diedAt + (time.seconds + time.variance) * 1000
      const remaining = early == null ? null : Math.ceil((early - now) / 1000)
      const latest = late == null ? null : Math.ceil((late - now) / 1000)
      const state = remaining == null || latest == null ? "unknown" : remaining > this.book.warnSec ? "waiting" : remaining > 0 ? "soon" : latest > 0 ? "window" : "due"
      const paused = muted && (timer.place === this.crawl.place || timer.place === this.raid?.place)
      return { ...timer, here: this.isHere(timer), seconds: time.seconds, variance: time.variance, source: time.source, seen: time.seen, wiki: time.wiki, estimate: time.estimate, remaining, latest, state, placeholderFor: this.holderFor(timer.zone, timer.mob), paused }
    }).sort((a, b) => Number(b.here) - Number(a.here) || (a.remaining ?? Infinity) - (b.remaining ?? Infinity) || a.diedAt - b.diedAt)

    const zone = this.zone ? spawnZone(this.zone) : ""
    const recent: SpawnKill[] = []
    const names = new Set<string>()
    for (const kill of [...this.kills].reverse()) {
      const key = mobKey(kill.mob)
      if (names.has(key) || spawnZoneKey(kill.zone) !== spawnZoneKey(zone) || this.tracked(kill.zone, kill.mob)) continue
      names.add(key)
      recent.push(kill)
      if (recent.length === 8) break
    }
    const learned: SpawnLearned[] = []
    for (const key of new Set([...Object.keys(this.book.gaps), ...Object.keys(this.book.set)])) {
      const row = this.book.set[key] || this.book.gaps[key]
      const time = this.time(row.zone, row.mob)
      learned.push({ key, mob: row.mob, zone: row.zone, seconds: time.seconds, source: time.source, seen: time.seen, set: this.book.set[key]?.sec ?? null })
    }
    learned.sort((a, b) => a.zone.localeCompare(b.zone, "en") || a.mob.localeCompare(b.mob, "en"))
    return { timers, recent, learned, zone, zoneSeconds: zone ? this.zoneTime(zone)?.seconds ?? null : null, warnSec: this.book.warnSec, hereOnly: this.book.hereOnly, crawl: this.crawlView(now) }
  }
}

export function emptyCrawlView(): CrawlView {
  return { on: false, armed: false, paused: false, muted: false, place: "", zone: "", activatedAt: 0, auto: false, pending: false, pendingZone: "", startedAt: 0, elapsedMs: 0, records: [], raidInstance: false, raidMuted: false, raidZone: "" }
}

export function emptySpawnView(): SpawnView {
  return { timers: [], recent: [], learned: [], zone: "", zoneSeconds: null, warnSec: SPAWN_WARN_DEFAULT, hereOnly: true, crawl: emptyCrawlView() }
}

/** The three shortest gaps agree, so a slower respawn is not just you coming back late. */
function steady(gaps: readonly { sec: number }[]): boolean {
  const sorted = gaps.map((gap) => gap.sec).sort((a, b) => a - b)
  return sorted.length >= 3 && sorted[2] <= sorted[0] * 1.05 + 5
}

/** "22:00", "3:57:00", or "7d 0h" for the longest ones. */
export function formatSpawn(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  if (s >= 2 * 86400) return `${Math.floor(s / 86400)}d ${Math.floor((s % 86400) / 3600)}h`
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const rest = String(s % 60).padStart(2, "0")
  return h ? `${h}:${String(m).padStart(2, "0")}:${rest}` : `${m}:${rest}`
}

function object(value: unknown): Record<string, any> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, any> : {}
}
