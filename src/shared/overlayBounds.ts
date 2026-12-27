/**
 * Where an overlay window sits, in screen coordinates.
 * x and y may be negative when a monitor is left of or above the primary.
 */
export interface OverlayRect {
  x: number
  y: number
  width: number
  height: number
}

export interface OverlayBounds {
  dps: OverlayRect
  buffs: OverlayRect
}

/** A display's usable area, as Electron's `workArea` reports it. */
export interface DeskArea {
  x: number
  y: number
  width: number
  height: number
}

export interface DeskDisplay {
  primary?: boolean
  workArea: DeskArea
}

export type OverlayPanel = "dps" | "buffs"

export const OVERLAY_MIN_WIDTH = 240
export const OVERLAY_MIN_HEIGHT = 180
/** Pixels of the drag bar that must sit on a display before we restore it. */
export const OVERLAY_VISIBLE_MARGIN = 40
/** Matches the overlay drag bar in styles.css. The bar has to be on screen to move the window. */
export const OVERLAY_DRAG_BAR_HEIGHT = 28
/** How much of that bar must still show vertically. */
export const OVERLAY_DRAG_BAR_MIN_VISIBLE = 16
export const OVERLAY_OPACITY_MIN = 0.35
export const OVERLAY_OPACITY_MAX = 1
export const DEFAULT_OVERLAY_OPACITY = 0.95

/**
 * Offsets from the primary work area's origin. On a primary that starts at
 * (0, 0) these are the same coordinates the overlays used to open at.
 */
export const DEFAULT_OVERLAY_BOUNDS: OverlayBounds = {
  dps: { x: 40, y: 40, width: 360, height: 320 },
  buffs: { x: 416, y: 40, width: 320, height: 420 }
}

export interface OverlayChrome {
  ignoreMouseEvents: boolean
  resizable: boolean
  opacity: number
}

/**
 * Click-through lock and window opacity, applied to both overlay windows.
 * Locked overlays stay click-through with `setIgnoreMouseEvents(true)` and no
 * `{ forward: true }`. On Windows, forwarding installs a global low-level mouse
 * hook that can stall the cursor in EverQuest Legends. Unlock is from Settings
 * or the tray, so locked overlays do not need forwarded hover.
 */
export function overlayChrome(locked: boolean, opacity: number): OverlayChrome {
  return {
    ignoreMouseEvents: locked === true,
    resizable: locked !== true,
    opacity: clampOverlayOpacity(opacity)
  }
}

export function clampOverlayOpacity(value: unknown, fallback = DEFAULT_OVERLAY_OPACITY): number {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN
  if (!Number.isFinite(n)) return fallback
  const clamped = Math.min(OVERLAY_OPACITY_MAX, Math.max(OVERLAY_OPACITY_MIN, n))
  return Math.round(clamped * 100) / 100
}

export function parseOverlayRect(input: unknown): OverlayRect | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null
  const row = input as Record<string, unknown>
  const x = finite(row.x)
  const y = finite(row.y)
  const width = finite(row.width)
  const height = finite(row.height)
  if (x == null || y == null || width == null || height == null) return null
  if (width < OVERLAY_MIN_WIDTH || height < OVERLAY_MIN_HEIGHT) return null
  if (width > 10000 || height > 10000) return null
  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height)
  }
}

export function parseOverlayBounds(input: unknown, fallback: OverlayBounds = DEFAULT_OVERLAY_BOUNDS): OverlayBounds {
  const row = input && typeof input === "object" && !Array.isArray(input) ? (input as Record<string, unknown>) : {}
  return {
    dps: parseOverlayRect(row.dps) ?? copyRect(fallback.dps),
    buffs: parseOverlayRect(row.buffs) ?? copyRect(fallback.buffs)
  }
}

/**
 * Restore `saved` when its top drag bar still meets a connected display:
 * at least `margin` pixels across, and at least {@link OVERLAY_DRAG_BAR_MIN_VISIBLE}
 * pixels of the bar's height. Otherwise place `defaults` on the primary display.
 * A saved position is returned unchanged, including negative coordinates.
 */
export function resolveOverlayBounds(
  saved: OverlayRect | null | undefined,
  displays: DeskDisplay[],
  defaults: OverlayRect,
  margin = OVERLAY_VISIBLE_MARGIN
): OverlayRect {
  if (saved && visibleOnAny(saved, displays, margin)) return copyRect(saved)
  return fallbackOnPrimary(defaults, displays, margin)
}

/** Both overlays, on the primary display, at the default offsets. */
export function defaultOverlayPlacement(displays: DeskDisplay[], margin = OVERLAY_VISIBLE_MARGIN): OverlayBounds {
  return {
    dps: resolveOverlayBounds(null, displays, DEFAULT_OVERLAY_BOUNDS.dps, margin),
    buffs: resolveOverlayBounds(null, displays, DEFAULT_OVERLAY_BOUNDS.buffs, margin)
  }
}

function fallbackOnPrimary(defaults: OverlayRect, displays: DeskDisplay[], margin: number): OverlayRect {
  const primary = displays.find((display) => display.primary) ?? displays[0]
  if (!primary) return copyRect(defaults)
  const placed: OverlayRect = {
    x: primary.workArea.x + defaults.x,
    y: primary.workArea.y + defaults.y,
    width: defaults.width,
    height: defaults.height
  }
  if (visibleOnDisplay(placed, primary.workArea, margin)) return placed
  return fitInside(placed, primary.workArea, margin)
}

function fitInside(rect: OverlayRect, area: DeskArea, margin: number): OverlayRect {
  const width = Math.max(OVERLAY_MIN_WIDTH, rect.width)
  const height = Math.max(OVERLAY_MIN_HEIGHT, rect.height)
  const maxX = area.x + Math.max(0, area.width - margin)
  const maxY = area.y + Math.max(0, area.height - margin)
  return {
    x: Math.round(Math.min(Math.max(area.x, rect.x), maxX)),
    y: Math.round(Math.min(Math.max(area.y, rect.y), maxY)),
    width: Math.round(width),
    height: Math.round(height)
  }
}

function visibleOnAny(bounds: OverlayRect, displays: DeskDisplay[], margin: number): boolean {
  return displays.some((display) => visibleOnDisplay(bounds, display.workArea, margin))
}

function visibleOnDisplay(bounds: OverlayRect, workArea: DeskArea, margin: number): boolean {
  const strip: DeskArea = {
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: Math.min(OVERLAY_DRAG_BAR_HEIGHT, Math.max(0, bounds.height))
  }
  const hit = intersectionSize(strip, workArea)
  return hit.width >= margin && hit.height >= OVERLAY_DRAG_BAR_MIN_VISIBLE
}

function intersectionSize(a: DeskArea, b: DeskArea): { width: number; height: number } {
  const left = Math.max(a.x, b.x)
  const top = Math.max(a.y, b.y)
  const right = Math.min(a.x + a.width, b.x + b.width)
  const bottom = Math.min(a.y + a.height, b.y + b.height)
  return { width: right - left, height: bottom - top }
}

function finite(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null
  return value
}

function copyRect(rect: OverlayRect): OverlayRect {
  return { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
}
