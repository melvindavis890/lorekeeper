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

export interface SnapshotWire {
  wire: 1
  catalogRev: string
  catalog?: SnapshotCatalog
  live: Partial<SnapshotLive> & Omit<SnapshotLive, "tells" | "loot" | "zoneDetail"> & {
    tells?: Snapshot["tells"]
    loot?: Snapshot["loot"]
    zoneDetail?: Snapshot["zoneDetail"]
  }
  tellsRev: number
  lootRev: string
  zoneFull: boolean
}

export interface WireHold {
  catalog: SnapshotCatalog | null
  catalogRev: string
  tells: Snapshot["tells"] | null
  loot: Snapshot["loot"] | null
  zoneDetail: Snapshot["zoneDetail"] | null
  tellsRev: number
  lootRev: string
}

export interface WireSendOpts {
  includeCatalog: boolean
  includeTells: boolean
  includeLoot: boolean
  zoneFull: boolean
  tellsRev: number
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

/** Zone lines and marks are only for Breakdown > Zone overall. Summary numbers stay. */
export function leanZoneDetail(detail: Detail): Detail {
  if (!detail.lines.length && !detail.marks.length) return detail
  return { ...detail, lines: [], marks: [] }
}

export function pickLive(snap: Snapshot, opts?: Partial<WireSendOpts>): SnapshotLive {
  const live = {} as SnapshotLive
  for (const key of Object.keys(snap) as (keyof Snapshot)[]) {
    if (CATALOG_SET.has(key)) continue
    ;(live as Record<string, unknown>)[key] = snap[key]
  }
  if (opts?.includeTells === false) delete (live as { tells?: unknown }).tells
  if (opts?.includeLoot === false) delete (live as { loot?: unknown }).loot
  if (opts?.zoneFull === false) live.zoneDetail = leanZoneDetail(snap.zoneDetail)
  return live
}

export function mergeSnapshot(catalog: SnapshotCatalog, live: SnapshotLive): Snapshot {
  return { ...catalog, ...live } as Snapshot
}

export function encodeSnapshotWire(snap: Snapshot, catalogRev: string, includeCatalog: boolean, opts?: Partial<WireSendOpts>): Snapshot | SnapshotWire {
  if (includeCatalog) return snap
  const send: WireSendOpts = {
    includeCatalog: false,
    includeTells: opts?.includeTells !== false,
    includeLoot: opts?.includeLoot !== false,
    zoneFull: opts?.zoneFull === true,
    tellsRev: opts?.tellsRev ?? 0,
    lootRev: opts?.lootRev ?? ""
  }
  return {
    wire: 1,
    catalogRev,
    live: pickLive(snap, send),
    tellsRev: send.tellsRev,
    lootRev: send.lootRev,
    zoneFull: send.zoneFull
  }
}

function emptyHold(): WireHold {
  return { catalog: null, catalogRev: "", tells: null, loot: null, zoneDetail: null, tellsRev: -1, lootRev: "" }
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
        tellsRev: prev.tellsRev,
        lootRev: prev.lootRev
      }
    }
  }
  const catalog = payload.catalog ?? prev.catalog
  if (!catalog) return { snap: null, hold: { ...prev, catalogRev: payload.catalogRev } }
  const tells = payload.live.tells ?? prev.tells
  const loot = payload.live.loot ?? prev.loot
  const incomingZone = payload.live.zoneDetail
  const zoneDetail = payload.zoneFull
    ? incomingZone ?? prev.zoneDetail
    : incomingZone && prev.zoneDetail
      ? { ...incomingZone, lines: prev.zoneDetail.lines, marks: prev.zoneDetail.marks }
      : incomingZone ?? prev.zoneDetail
  if (!tells || !loot || !zoneDetail) return { snap: null, hold: { ...prev, catalog, catalogRev: payload.catalogRev } }
  const live = { ...payload.live, tells, loot, zoneDetail } as SnapshotLive
  return {
    snap: mergeSnapshot(catalog, live),
    hold: {
      catalog,
      catalogRev: payload.catalogRev,
      tells,
      loot,
      zoneDetail: payload.zoneFull ? zoneDetail : (prev.zoneDetail ?? zoneDetail),
      tellsRev: payload.tellsRev,
      lootRev: payload.lootRev
    }
  }
}
