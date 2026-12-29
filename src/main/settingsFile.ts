import { copyFileSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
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

const TRIES = 8

/** Antivirus and backup tools on Windows hold a file for a moment. Block briefly instead of giving up. */
function pause(ms: number) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

function retry<T>(work: () => T, giveUp: (err: unknown) => boolean = () => false): T {
  for (let attempt = 1; ; attempt++) {
    try {
      return work()
    } catch (err) {
      if (attempt >= TRIES || giveUp(err)) throw err
      pause(attempt * 15)
    }
  }
}

const missing = (err: unknown) => (err as NodeJS.ErrnoException)?.code === "ENOENT"

/**
 * Write the whole file, then rename it into place so a crash cannot leave a half-written settings.json.
 * If the rename keeps failing this throws, and the file that was there stays as it was.
 */
export function writeTextAtomic(file: string, text: string, rename: (from: string, to: string) => void = renameSync) {
  const tmp = `${file}.${process.pid}.tmp`
  writeFileSync(tmp, text)
  try {
    retry(() => rename(tmp, file))
  } catch (err) {
    rmSync(tmp, { force: true })
    throw err
  }
}

/** Keep the settings this run started with. Call before the first write replaces them. */
export function backupSettings(file: string) {
  try {
    if (parseSettings(readFileSync(file, "utf8"))) copyFileSync(file, `${file}.bak`)
  } catch {
    // Nothing to keep yet, or the copy failed. The settings themselves are untouched.
  }
}

export interface SettingsRead {
  raw: Record<string, unknown>
  /**
   * `ok` also covers a first run. `locked` means the file is there but would not open: nothing is known
   * to be wrong with it, so the caller must not write over it. `restored` came from settings.json.bak.
   */
  state: "ok" | "locked" | "restored" | "reset"
}

function parseSettings(text: string): Record<string, unknown> | null {
  try {
    const raw = JSON.parse(text.replace(/^\ufeff/, "")) as unknown
    return raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : null
  } catch {
    return null
  }
}

/**
 * Read settings.json. Only a file that opens and is not valid JSON counts as broken. The last good copy
 * then takes over, and the broken file is kept as settings.json.broken. With no good copy the caller
 * starts from defaults, and the broken file becomes settings.json.bak.
 */
export function readSettingsJson(file: string, read: (file: string) => string = (path) => readFileSync(path, "utf8")): SettingsRead {
  let text: string
  try {
    text = retry(() => read(file), missing)
  } catch (err) {
    return { raw: {}, state: missing(err) ? "ok" : "locked" }
  }
  const raw = parseSettings(text)
  if (raw) return { raw, state: "ok" }
  let saved: Record<string, unknown> | null = null
  try {
    saved = parseSettings(retry(() => read(`${file}.bak`), missing))
  } catch {
    // No earlier copy to go back to.
  }
  try {
    copyFileSync(file, saved ? `${file}.broken` : `${file}.bak`)
  } catch {
    // Keeping the broken file is best-effort.
  }
  return saved ? { raw: saved, state: "restored" } : { raw: {}, state: "reset" }
}
