import type { Detail } from "./fold"
import { formatDuration, formatNumber } from "./text"

export type OverlayMode = "damage" | "healing" | "events"
export type OverlayScope = "fight" | "zone"

export const BORDERLESS_NOTE =
  "EverQuest must be in borderless windowed mode for this overlay to sit on the game."

export interface OverlayCopy {
  mode: OverlayMode
  scope: OverlayScope
  kicker: string
  headline: string
  unit: string
  label: string
  meta: string
  note: string
  lines: string[]
}

export function describeOverlay(meter: Detail, zone: Detail, mode: OverlayMode, scope: OverlayScope): OverlayCopy {
  const detail = scope === "zone" ? zone : meter
  const seconds = Math.max(0.001, detail.duration / 1000)
  const scopeWord = scope === "zone" ? "Zone" : "Fight"
  const meta = `${scopeWord} · ${formatDuration(detail.duration)} · ${formatNumber(detail.damage)} dmg · ${formatNumber(detail.healing)} heal`
  if (mode === "healing") {
    return {
      mode,
      scope,
      kicker: "Healing",
      headline: formatNumber(detail.healing / seconds),
      unit: "healing per second",
      label: detail.label,
      meta,
      note: BORDERLESS_NOTE,
      lines: []
    }
  }
  if (mode === "events") {
    return {
      mode,
      scope,
      kicker: "Event log",
      headline: String(detail.lines.length),
      unit: scope === "zone" ? "lines this zone" : "lines this fight",
      label: detail.label,
      meta,
      note: BORDERLESS_NOTE,
      lines: detail.lines.map((line) => line.raw)
    }
  }
  return {
    mode: "damage",
    scope,
    kicker: "Damage",
    headline: formatNumber(detail.dps),
    unit: "damage per second",
    label: detail.label,
    meta,
    note: BORDERLESS_NOTE,
    lines: []
  }
}
