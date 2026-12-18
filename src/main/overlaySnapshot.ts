import type { Snapshot } from "../shared/view"

const OVERLAY_LINE_CAP = 240

/**
 * Overlays draw a few numbers, buffs, and recent lines. Epic guides and the
 * loot history stay on the main window. The DPS and buff overlays never read
 * `snapshot.epics` or `snapshot.loot`.
 */
/** Hidden-to-tray with no overlay skips the build. An open overlay gets the thin view only. */
export function snapshotDelivery(mainVisible: boolean, openOverlays: number): { build: boolean; main: boolean; overlays: boolean } {
  const overlays = openOverlays > 0
  if (!mainVisible && !overlays) return { build: false, main: false, overlays: false }
  return { build: true, main: mainVisible, overlays }
}

export function thinOverlaySnapshot(full: Snapshot): Snapshot {
  const thinDetail = (detail: Snapshot["meter"]): Snapshot["meter"] => ({
    ...detail,
    marks: [],
    lines: detail.lines.length > OVERLAY_LINE_CAP ? detail.lines.slice(-OVERLAY_LINE_CAP) : detail.lines
  })
  return {
    ...full,
    gear: null,
    loot: [],
    meter: thinDetail(full.meter),
    zoneDetail: thinDetail(full.zoneDetail),
    epics: { credit: "", note: null, classes: [] }
  }
}
