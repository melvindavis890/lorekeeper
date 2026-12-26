import type { Detail } from "./fold"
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

export interface SnapshotWire {
  wire: 1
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
}

export interface WireSendOpts {
  includeCatalog: boolean
  catalog?: Partial<SnapshotCatalog>
  includeTells: boolean
  includeLoot: boolean
  detail: DetailNeed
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
  return { catalog: null, catalogRev: "", tells: null, loot: null, zoneDetail: null, meter: null, tellsRev: "", lootRev: "" }
}

/** Rebuild a full snapshot from a live wire. Catalog may arrive on this message or an earlier one. */
export function decodeSnapshotWire(
  payload: unknown,
  held: Partial<WireHold> = {}
): { snap: Snapshot | null; hold: WireHold } {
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
        lootRev: prev.lootRev
      }
    }
  }
  // A few sections alone cannot make a page, so nothing shows until a full snapshot has arrived.
  const catalog = prev.catalog && payload.catalog ? { ...prev.catalog, ...payload.catalog } : prev.catalog
  if (!catalog) return { snap: null, hold: { ...prev, catalogRev: payload.catalogRev } }
  const tells = payload.live.tells ?? prev.tells
  const loot = payload.live.loot ?? prev.loot
  if (!tells || !loot) return { snap: null, hold: { ...prev, catalog, catalogRev: payload.catalogRev } }
  const zoneDetail = payload.detail === "zone" ? payload.live.zoneDetail : holdLines(payload.live.zoneDetail, prev.zoneDetail, payload.zoneStart)
  const meter = payload.detail === "fight" ? payload.live.meter : holdLines(payload.live.meter, prev.meter, payload.meterStart)
  const live = { ...payload.live, tells, loot, zoneDetail, meter } as SnapshotLive
  return {
    snap: mergeSnapshot(catalog, live),
    hold: {
      catalog,
      catalogRev: payload.catalogRev,
      tells,
      loot,
      zoneDetail,
      meter,
      tellsRev: payload.tellsRev,
      lootRev: payload.lootRev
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

  next(snap: Snapshot, source: FeedSource, detail: DetailNeed, force = false): Snapshot | SnapshotWire {
    const commanded = source.takeFullMain()
    const full = force || commanded || !this.sections.size
    const catalog = full || source.catalogStamp !== this.stamp ? this.changed(snap) : undefined
    const payload = encodeSnapshotWire(snap, source.catalogStamp, full, {
      catalog,
      includeTells: source.tellsRevision !== this.tells,
      includeLoot: source.lootRevision !== this.loot,
      detail,
      tellsRev: source.tellsRevision,
      lootRev: source.lootRevision
    })
    this.stamp = source.catalogStamp
    this.tells = source.tellsRevision
    this.loot = source.lootRevision
    return payload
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
