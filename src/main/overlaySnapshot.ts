import type { Snapshot } from "../shared/view"

const OVERLAY_LINE_CAP = 240

/** Overlay windows draw a few numbers. They do not read loot, gear, or fight marks. */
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
    zoneDetail: thinDetail(full.zoneDetail)
  }
}
