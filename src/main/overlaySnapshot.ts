import { emptyProgression } from "../shared/progression"
import type { Snapshot } from "../shared/view"

const OVERLAY_LINE_CAP = 240

/**
 * Overlays draw a few numbers, buffs, and recent lines. Epic guides and the
 * loot history, and the progress tracker stay on the main window. The DPS and
 * buff overlays never read `snapshot.epics`, `snapshot.loot`, or `snapshot.progression`.
 */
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
    epics: { credit: "", note: null, classes: [] },
    progression: emptyProgression()
  }
}
