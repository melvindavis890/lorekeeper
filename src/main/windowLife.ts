/**
 * What the main window should do when the user closes it.
 * Overlays close on a real close and on quit. Hiding to the tray leaves them up,
 * because the tray can still toggle them and quit.
 */
export interface MainClosePlan {
  hide: boolean
  closeOverlays: boolean
}

export function planMainClose(opts: { minimizeToTray: boolean; quitting: boolean }): MainClosePlan {
  if (opts.quitting) return { hide: false, closeOverlays: true }
  if (opts.minimizeToTray) return { hide: true, closeOverlays: false }
  return { hide: false, closeOverlays: true }
}

/** A second launch focuses the main window, not an always-on-top overlay. */
export function focusTarget<T extends { alwaysOnTop: boolean }>(windows: readonly T[]): T | null {
  return windows.find((win) => !win.alwaysOnTop) || windows[0] || null
}
