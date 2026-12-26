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
  live: SnapshotLive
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

export function pickLive(snap: Snapshot): SnapshotLive {
  const live = {} as SnapshotLive
  for (const key of Object.keys(snap) as (keyof Snapshot)[]) {
    if (CATALOG_SET.has(key)) continue
    ;(live as Record<string, unknown>)[key] = snap[key]
  }
  return live
}

export function mergeSnapshot(catalog: SnapshotCatalog, live: SnapshotLive): Snapshot {
  return { ...catalog, ...live } as Snapshot
}

export function encodeSnapshotWire(snap: Snapshot, catalogRev: string, includeCatalog: boolean): Snapshot | SnapshotWire {
  if (includeCatalog) return snap
  return { wire: 1, catalogRev, live: pickLive(snap) }
}

/** Rebuild a full snapshot from a live wire. Catalog may arrive on this message or an earlier one. */
export function decodeSnapshotWire(
  payload: unknown,
  held: { catalog: SnapshotCatalog | null; catalogRev: string }
): { snap: Snapshot | null; catalog: SnapshotCatalog | null; catalogRev: string } {
  if (!isSnapshotWire(payload)) {
    const snap = payload as Snapshot
    return { snap, catalog: pickCatalog(snap), catalogRev: held.catalogRev }
  }
  const catalog = payload.catalog ?? held.catalog
  if (!catalog) return { snap: null, catalog: held.catalog, catalogRev: payload.catalogRev }
  return {
    snap: mergeSnapshot(catalog, payload.live),
    catalog,
    catalogRev: payload.catalogRev
  }
}
