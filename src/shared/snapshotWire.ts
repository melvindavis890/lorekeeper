import type { Detail, FightLine, TimelineMark } from "./fold"
import type { Snapshot } from "./view"

/** Catalog sections that barely change while a log is live. */
export const CATALOG_KEYS = [
  "logs",
  "followNewest",
  "history",
  "appVersion",
  "updateCheck",
  "minimizeToTray",
  "inventoryPath",
  "inventoryName",
  "inventoryWhen",
  "inventoryAgeHours",
  "inventoryStale",
  "inventoryCount",
  "inventoryPrompt",
  "gear",
  "spellbooks",
  "leveling",
  "epics",
  "patches",
  "kunarkGap",
  "disclaimer",
  "procTypes",
  "alertRules",
  "alertVolume",
  "speech",
  "alertBuffs",
  "alertDraft",
  "alertPreview",
  "setupPreview",
  "setShare",
  "setupShare",
  "alertShares",
  "overlayLook",
  "raids",
  "raidWeek",
  "kunarkKeys",
  "exaltations",
  "quests",
  "races",
  "sky",
  "charts",
  "overlayLocked",
  "overlayOpacity",
  "upgrades",
  "gearProcs",
  "crafting"
] as const

export type CatalogKey = (typeof CATALOG_KEYS)[number]
export type SnapshotCatalog = Pick<Snapshot, CatalogKey>
export type SnapshotLive = Omit<Snapshot, CatalogKey>

/** The combat log Breakdown is showing. Null on every other tab. */
export type DetailNeed = "fight" | "zone" | null

/** The proc-window scope Procs is showing. Null on every other tab. */
export type ProcNeed = "fight" | "zone" | "session" | null

/** New rows for a list the window already holds: forget `drop` from the front, then add `add`. */
export interface TailPatch<T> {
  /** Rows the window should hold before this patch. Any other count means it missed something. */
  held: number
  drop: number
  add: T[]
}

export interface LogPatch {
  /** logStart of the log these rows continue. */
  of: string
  lines: TailPatch<FightLine>
  marks: TailPatch<TimelineMark>
}

export interface SnapshotWire {
  wire: 1
  /** Follows a command, so the page repaints even when no catalog section changed. */
  commanded?: true
  catalogRev: string
  /** Only the sections that changed. A full snapshot carries the rest. */
  catalog?: Partial<SnapshotCatalog>
  live: Partial<SnapshotLive> & Omit<SnapshotLive, "tells" | "loot"> & {
    tells?: Snapshot["tells"]
    loot?: Snapshot["loot"]
  }
  tellsRev: string
  lootRev: string
  detail: DetailNeed
  /** logStart of each combat log, sent even when its lines are left out. */
  meterStart: string
  zoneStart: string
  /** Set when the log in `detail` only grew. Its own lines and marks are then left empty. */
  patch?: LogPatch
}

export interface WireHold {
  catalog: SnapshotCatalog | null
  catalogRev: string
  tells: Snapshot["tells"] | null
  loot: Snapshot["loot"] | null
  zoneDetail: Snapshot["zoneDetail"] | null
  meter: Snapshot["meter"] | null
  tellsRev: string
  lootRev: string
  /** Last live sections the window holds, so a tick can omit the ones that did not change. */
  live: Partial<SnapshotLive> | null
}

export interface WireSendOpts {
  includeCatalog: boolean
  catalog?: Partial<SnapshotCatalog>
  includeTells: boolean
  includeLoot: boolean
  detail: DetailNeed
  proc?: ProcNeed
  tellsRev: string
  lootRev: string
}

const CATALOG_SET = new Set<string>(CATALOG_KEYS)

export function isSnapshotWire(value: unknown): value is SnapshotWire {
  if (!value || typeof value !== "object") return false
  const row = value as SnapshotWire
  return row.wire === 1 && typeof row.catalogRev === "string" && !!row.live && typeof row.live === "object"
}

export function pickCatalog(snap: Snapshot): SnapshotCatalog {
  const catalog = {} as SnapshotCatalog
  for (const key of CATALOG_KEYS) {
    ;(catalog as Record<string, unknown>)[key] = snap[key]
  }
  return catalog
}

/** Combat log lines and timeline marks are megabytes on a long fight or zone visit. Summary numbers stay. */
export function leanDetail(detail: Detail): Detail {
  if (!detail.lines.length && !detail.marks.length) return detail
  return { ...detail, lines: [], marks: [] }
}

export function readDetailNeed(value: unknown): DetailNeed {
  return value === "fight" || value === "zone" ? value : null
}

export function readProcNeed(value: unknown): ProcNeed {
  return value === "fight" || value === "zone" || value === "session" ? value : null
}

const EMPTY_AFFINITY = { with: 0, without: 0 }

/** Keep only the proc-window scope the Procs tab is showing. Other tabs get an empty stub. */
export function leanProcWindow(window: Snapshot["procWindow"], need: ProcNeed): Snapshot["procWindow"] {
  const empty: Snapshot["procWindow"] = {
    zone: [],
    session: [],
    fight: null,
    zoneCombatMs: 0,
    sessionCombatMs: 0,
    fightCombatMs: 0,
    zoneAffinity: EMPTY_AFFINITY,
    sessionAffinity: EMPTY_AFFINITY,
    fightAffinity: EMPTY_AFFINITY,
    ready: false
  }
  if (!need || !window) return empty
  if (need === "zone") return { ...empty, ready: true, zone: window.zone, zoneCombatMs: window.zoneCombatMs, zoneAffinity: window.zoneAffinity }
  if (need === "session") return { ...empty, ready: true, session: window.session, sessionCombatMs: window.sessionCombatMs, sessionAffinity: window.sessionAffinity }
  return { ...empty, ready: true, fight: window.fight, fightCombatMs: window.fightCombatMs, fightAffinity: window.fightAffinity }
}

/** Names one combat log by its first line. Labels repeat: two fights with the same mob look alike. */
export function logStart(detail: Detail): string {
  const first = detail.lines[0]
  return first ? `${first.t}:${first.raw}` : ""
}

/** Keep the lines already here until the full ones arrive, but only when they are from the same log. */
function holdLines(next: Detail, held: Detail | null, start: string): Detail {
  if (!held || !start || logStart(held) !== start) return next
  return { ...next, lines: held.lines, marks: held.marks }
}

/** The rows added since `before`, or null when `next` is not `before` grown at the end and trimmed at the front. */
function tailPatch<T>(before: readonly T[], next: readonly T[]): TailPatch<T> | null {
  if (!before.length) return { held: 0, drop: 0, add: next.slice() }
  if (!next.length) return null
  const drop = before[0] === next[0] ? 0 : before.indexOf(next[0])
  const kept = before.length - drop
  if (drop < 0 || kept > next.length || next[kept - 1] !== before[before.length - 1]) return null
  return { held: before.length, drop, add: next.slice(kept) }
}

function applyPatch<T>(held: readonly T[], patch: TailPatch<T>): T[] | null {
  if (held.length !== patch.held) return null
  if (!patch.drop && !patch.add.length) return held as T[]
  return held.slice(patch.drop).concat(patch.add)
}

function patchLines(next: Detail, held: Detail | null, patch: LogPatch): Detail | null {
  if (!held || logStart(held) !== patch.of) return null
  const lines = applyPatch(held.lines, patch.lines)
  const marks = applyPatch(held.marks, patch.marks)
  return lines && marks ? { ...next, lines, marks } : null
}

export function pickLive(snap: Snapshot, opts?: Partial<WireSendOpts>): SnapshotLive {
  const live = {} as SnapshotLive
  for (const key of Object.keys(snap) as (keyof Snapshot)[]) {
    if (CATALOG_SET.has(key)) continue
    ;(live as Record<string, unknown>)[key] = snap[key]
  }
  if (opts?.includeTells === false) delete (live as { tells?: unknown }).tells
  if (opts?.includeLoot === false) delete (live as { loot?: unknown }).loot
  if (opts?.detail !== undefined) {
    if (opts.detail !== "zone") live.zoneDetail = leanDetail(snap.zoneDetail)
    if (opts.detail !== "fight") live.meter = leanDetail(snap.meter)
  }
  if (opts?.proc !== undefined) live.procWindow = leanProcWindow(snap.procWindow, opts.proc)
  return live
}

export function mergeSnapshot(catalog: SnapshotCatalog, live: SnapshotLive): Snapshot {
  return { ...catalog, ...live } as Snapshot
}

export function encodeSnapshotWire(snap: Snapshot, catalogRev: string, includeCatalog: boolean, opts?: Partial<WireSendOpts>): Snapshot | SnapshotWire {
  if (includeCatalog) return snap
  const send: WireSendOpts = {
    includeCatalog: false,
    catalog: opts?.catalog,
    includeTells: opts?.includeTells !== false,
    includeLoot: opts?.includeLoot !== false,
    detail: opts?.detail ?? null,
    proc: opts?.proc,
    tellsRev: opts?.tellsRev ?? "",
    lootRev: opts?.lootRev ?? ""
  }
  return {
    wire: 1,
    catalogRev,
    ...(send.catalog ? { catalog: send.catalog } : {}),
    live: pickLive(snap, send),
    tellsRev: send.tellsRev,
    lootRev: send.lootRev,
    detail: send.detail,
    meterStart: logStart(snap.meter),
    zoneStart: logStart(snap.zoneDetail)
  }
}

function emptyHold(): WireHold {
  return { catalog: null, catalogRev: "", tells: null, loot: null, zoneDetail: null, meter: null, tellsRev: "", lootRev: "", live: null }
}

/** Rebuild a full snapshot from a live wire. Catalog may arrive on this message or an earlier one. */
export function decodeSnapshotWire(
  payload: unknown,
  held: Partial<WireHold> = {}
): { snap: Snapshot | null; hold: WireHold; /** Rows went missing. Ask for a full snapshot. */ lost?: boolean } {
  const prev = { ...emptyHold(), ...held }
  if (!isSnapshotWire(payload)) {
    const snap = payload as Snapshot
    return {
      snap,
      hold: {
        catalog: pickCatalog(snap),
        catalogRev: prev.catalogRev,
        tells: snap.tells,
        loot: snap.loot,
        zoneDetail: snap.zoneDetail,
        meter: snap.meter,
        tellsRev: prev.tellsRev,
        lootRev: prev.lootRev,
        live: pickLive(snap)
      }
    }
  }
  // A few sections alone cannot make a page, so nothing shows until a full snapshot has arrived.
  const catalog = prev.catalog && payload.catalog ? { ...prev.catalog, ...payload.catalog } : prev.catalog
  if (!catalog) return { snap: null, hold: { ...prev, catalogRev: payload.catalogRev } }
  const tells = payload.live.tells ?? prev.tells
  const loot = payload.live.loot ?? prev.loot
  if (!tells || !loot) return { snap: null, hold: { ...prev, catalog, catalogRev: payload.catalogRev } }
  let lost = false
  const log = (need: DetailNeed, next: Detail, before: Detail | null, start: string): Detail => {
    if (payload.detail !== need) return holdLines(next, before, start)
    if (!payload.patch) return next
    const patched = patchLines(next, before, payload.patch)
    lost ||= !patched
    return patched ?? next
  }
  const heldLive = prev.live
  const zoneDetail = log("zone", payload.live.zoneDetail ?? heldLive?.zoneDetail ?? prev.zoneDetail!, prev.zoneDetail, payload.zoneStart)
  const meter = log("fight", payload.live.meter ?? heldLive?.meter ?? prev.meter!, prev.meter, payload.meterStart)
  if (!heldLive && (!payload.live.meter || !payload.live.zoneDetail)) return { snap: null, hold: { ...prev, catalog, catalogRev: payload.catalogRev } }
  const live = { ...(heldLive ?? {}), ...payload.live, tells, loot, zoneDetail, meter } as SnapshotLive
  return {
    snap: mergeSnapshot(catalog, live),
    ...(lost ? { lost } : {}),
    hold: {
      catalog,
      catalogRev: payload.catalogRev,
      tells,
      loot,
      zoneDetail,
      meter,
      tellsRev: payload.tellsRev,
      lootRev: payload.lootRev,
      live
    }
  }
}

export interface FeedSource {
  readonly catalogStamp: string
  readonly tellsRevision: string
  readonly lootRevision: string
  takeFullMain(): boolean
}

/** Remembers what the main window holds, so each send carries only what is new to it. */
export class SnapshotFeed {
  private stamp = ""
  private tells = ""
  private loot = ""
  /** Catalog sections as last sent. Text, because some sections are edited in place. */
  private sections = new Map<CatalogKey, string>()
  /** The combat logs the window holds, by the same rules decodeSnapshotWire follows. */
  private logs: { zone: Detail | null; fight: Detail | null } = { zone: null, fight: null }
  /** Live sections as last sent. */
  private live = new Map<string, string>()

  /** The window loaded again and holds nothing. The next send is a whole snapshot. */
  reset() {
    this.sections.clear()
    this.live.clear()
    this.logs = { zone: null, fight: null }
  }

  /** `force` follows a command or a window coming back. Every section is compared, whatever the stamp says. */
  next(snap: Snapshot, source: FeedSource, detail: DetailNeed, force = false, proc: ProcNeed = null): Snapshot | SnapshotWire {
    const commanded = source.takeFullMain() || force
    const first = !this.sections.size
    const catalog = commanded || first || source.catalogStamp !== this.stamp ? this.changed(snap) : undefined
    const payload = first
      ? { ...snap, zoneDetail: detail === "zone" ? snap.zoneDetail : leanDetail(snap.zoneDetail), meter: detail === "fight" ? snap.meter : leanDetail(snap.meter), procWindow: leanProcWindow(snap.procWindow, proc) }
      : encodeSnapshotWire(snap, source.catalogStamp, false, {
        catalog,
        includeTells: commanded || source.tellsRevision !== this.tells,
        includeLoot: commanded || source.lootRevision !== this.loot,
        detail,
        proc,
        tellsRev: source.tellsRevision,
        lootRev: source.lootRevision
      })
    if (isSnapshotWire(payload)) {
      if (commanded) payload.commanded = true
      this.patchLog(payload)
      payload.live = this.changedLive(payload.live, commanded)
    } else {
      this.rememberLive(pickLive(payload as Snapshot))
    }
    this.holdLog("zone", snap.zoneDetail, detail)
    this.holdLog("fight", snap.meter, detail)
    this.stamp = source.catalogStamp
    this.tells = source.tellsRevision
    this.loot = source.lootRevision
    return payload
  }

  /** A long zone log is megabytes. Send only the rows added since the window last got it. */
  private patchLog(payload: SnapshotWire) {
    if (!payload.detail) return
    const field = payload.detail === "zone" ? "zoneDetail" : "meter"
    const before = this.logs[payload.detail]
    const next = payload.live[field]
    const of = before ? logStart(before) : ""
    if (!before || !of) return
    const lines = tailPatch(before.lines, next.lines)
    const marks = tailPatch(before.marks, next.marks)
    if (!lines || !marks) return
    payload.patch = { of, lines, marks }
    payload.live[field] = leanDetail(next)
  }

  private holdLog(which: "zone" | "fight", next: Detail, detail: DetailNeed) {
    const held = this.logs[which]
    if (detail === which) this.logs[which] = next
    else if (held && logStart(held) !== logStart(next)) this.logs[which] = null
  }

  private rememberLive(live: SnapshotLive) {
    this.live.clear()
    for (const [key, value] of Object.entries(live)) this.live.set(key, JSON.stringify(value) ?? "")
  }

  /** A live tick carries only the sections whose text changed. */
  private changedLive(live: SnapshotWire["live"], commanded: boolean): SnapshotWire["live"] {
    if (commanded || !this.live.size) {
      this.rememberLive(live as SnapshotLive)
      return live
    }
    const out: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(live)) {
      const text = JSON.stringify(value) ?? ""
      if (this.live.get(key) === text) continue
      this.live.set(key, text)
      out[key] = value
    }
    return out as SnapshotWire["live"]
  }

  /** Looting moves the stamp through the quest and epic checks, but rarely changes what they show. */
  private changed(snap: Snapshot): Partial<SnapshotCatalog> | undefined {
    const out: Partial<SnapshotCatalog> = {}
    let any = false
    for (const key of CATALOG_KEYS) {
      const text = JSON.stringify(snap[key]) ?? ""
      if (this.sections.get(key) === text) continue
      this.sections.set(key, text)
      ;(out as Record<string, unknown>)[key] = snap[key]
      any = true
    }
    return any ? out : undefined
  }
}
