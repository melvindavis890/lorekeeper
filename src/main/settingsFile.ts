import { copyFileSync, existsSync, readFileSync } from "node:fs"
import {
  clampOverlayOpacity,
  parseOverlayBounds,
  type OverlayBounds
} from "../shared/overlayBounds"

export interface OverlayWindowSettings {
  overlayBounds: OverlayBounds
  overlayLocked: boolean
  overlayOpacity: number
}

/**
 * Overlay window fields stored in settings.json. Missing or unusable values
 * become the defaults. Display clamping happens later, when a window opens.
 */
export function readOverlayWindowSettings(raw: unknown): OverlayWindowSettings {
  const row = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  return {
    overlayBounds: parseOverlayBounds(row.overlayBounds),
    overlayLocked: row.overlayLocked === true,
    overlayOpacity: clampOverlayOpacity(row.overlayOpacity)
  }
}

/**
 * Read settings.json. A broken file is copied to settings.json.bak and the
 * caller starts from defaults. A readable older file is returned as-is so
 * the caller can fill new fields.
 */
export function readSettingsJson(file: string): { raw: Record<string, unknown>; reset: boolean } {
  if (!existsSync(file)) return { raw: {}, reset: false }
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as unknown
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("settings shape")
    return { raw: raw as Record<string, unknown>, reset: false }
  } catch {
    try {
      copyFileSync(file, `${file}.bak`)
    } catch {
      // The backup is best-effort. Defaults still load.
    }
    return { raw: {}, reset: true }
  }
}
