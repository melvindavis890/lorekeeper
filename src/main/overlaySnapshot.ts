import { emptyFarmView } from "../shared/farm"
import { emptyProgression } from "../shared/progression"
import { emptyCraftView } from "../shared/crafting"
import { emptyDeathView } from "../shared/deaths"
import { emptyTellView } from "../shared/tells"
import { emptyUpgradeView } from "../shared/upgrades"
import type { Snapshot } from "../shared/view"

const OVERLAY_LINE_CAP = 240

/**
 * Overlays draw a few numbers, buffs, and recent lines. Epic guides and the
 * loot history, and the progress tracker stay on the main window. The DPS and
 * buff overlays never read `snapshot.epics`, `snapshot.loot`, or `snapshot.progression`.
 */
/**
 * Alerts always go to the main window, even while it is hidden.
 * History backfill keeps overlays on the fast tick and holds the heavy main view for a second.
 */
export function snapshotDelivery(
  mainVisible: boolean,
  openOverlays: number,
  opts?: { history?: boolean; sinceFullMainMs?: number }
): { build: boolean; main: boolean; overlays: boolean; alerts: boolean } {
  const overlays = openOverlays > 0
  const held = opts?.history === true && (opts.sinceFullMainMs ?? 0) < 1000
  const main = mainVisible && !held
  return { build: main || overlays, main, overlays, alerts: true }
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
    epics: { credit: "", note: null, classes: [] },
    progression: emptyProgression(),
    farm: emptyFarmView(),
    fights: [],
    compare: { a: null, b: null, options: [], sideA: null, sideB: null },
    spawns: { ...full.spawns, recent: [], learned: [] },
    upgrades: emptyUpgradeView(),
    gearProcs: [],
    deaths: emptyDeathView(),
    crafting: emptyCraftView(),
    tells: emptyTellView()
  }
}
