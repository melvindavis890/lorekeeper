import type { Detail } from "../shared/fold"
import type { Snapshot } from "../shared/view"

const OVERLAY_LINE_CAP = 240

export type OverlaySnap = Pick<
  Snapshot,
  "theme" | "overlayLocked" | "meter" | "zoneDetail" | "fileLive" | "berserk" | "buffs" | "debuffs" | "spawns"
>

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

/** A minimized window is still `visible` in Electron, but it is not on screen. */
export function windowIsDrawing(win: { isDestroyed(): boolean; isVisible(): boolean; isMinimized(): boolean }): boolean {
  return !win.isDestroyed() && win.isVisible() && !win.isMinimized()
}

function thinDetail(detail: Detail, keepLines: boolean): Detail {
  return {
    ...detail,
    marks: [],
    actors: [],
    incomingActors: [],
    abilities: [],
    targets: [],
    procs: [],
    bow: null,
    timeline: [],
    recent: [],
    lines: keepLines ? (detail.lines.length > OVERLAY_LINE_CAP ? detail.lines.slice(-OVERLAY_LINE_CAP) : detail.lines) : []
  }
}

/**
 * Overlays draw a few numbers, buffs, and recent lines. Catalogs, loot, tells,
 * and the progress tracker stay on the main window.
 */
export function thinOverlaySnapshot(full: Snapshot): OverlaySnap {
  return {
    theme: full.theme,
    overlayLocked: full.overlayLocked,
    fileLive: full.fileLive,
    berserk: full.berserk,
    meter: thinDetail(full.meter, true),
    zoneDetail: thinDetail(full.zoneDetail, true),
    buffs: full.buffs,
    debuffs: full.debuffs,
    spawns: { ...full.spawns, recent: [], learned: [], crawl: { ...full.spawns.crawl, records: [] } }
  }
}
