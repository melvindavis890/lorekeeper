import path from "node:path"

/**
 * What the main window should do when the user closes it.
 * Overlays close on a real close and on quit. Hiding to the tray leaves them up,
 * because the tray can still toggle them and quit.
 */
export interface MainClosePlan {
  hide: boolean
  closeOverlays: boolean
}

export function planMainClose(opts: { minimizeToTray: boolean; quitting: boolean; trayReady?: boolean }): MainClosePlan {
  const trayReady = opts.trayReady !== false
  if (opts.quitting) return { hide: false, closeOverlays: true }
  if (opts.minimizeToTray && trayReady) return { hide: true, closeOverlays: false }
  return { hide: false, closeOverlays: true }
}

/**
 * A dropped log or an external link must not navigate the window.
 * Same-document reloads of the loaded file stay allowed.
 */
export function allowAppNavigation(targetUrl: string, currentUrl: string): boolean {
  if (!targetUrl || !currentUrl) return false
  try {
    const next = new URL(targetUrl)
    const from = new URL(currentUrl)
    if (next.protocol !== from.protocol) return false
    if (next.protocol === "file:") return decodeURIComponent(next.pathname) === decodeURIComponent(from.pathname)
    return next.origin === from.origin && next.pathname === from.pathname
  } catch {
    return false
  }
}

/** `window.open` and `target=_blank` stay inside the app. External links use the system browser. */
export function blockNewWindow(): { action: "deny" } {
  return { action: "deny" }
}

/** Hands an allowed link to the system browser. False means that nothing opened. */
export async function openExternalLink(
  url: unknown,
  allowed: (url: string) => boolean,
  open: (url: string) => Promise<void>
): Promise<boolean> {
  if (typeof url !== "string" || !allowed(url)) return false
  try {
    await open(url)
    return true
  } catch {
    return false
  }
}

/**
 * An overlay closed by the user (Alt+F4) hides so the toggle can show it again.
 * Quit, and the main window's real close, are allowed to destroy it.
 */
export function planOverlayClose(opts: { quitting: boolean; closingForApp: boolean }): { hide: boolean } {
  return { hide: !opts.quitting && !opts.closingForApp }
}

/**
 * Folder name under Electron's appData path. productName is Lorekeeper today, so
 * this matches the default, and pinning it keeps `%APPDATA%\Lorekeeper` if the
 * display name ever changes again.
 */
export const USER_DATA_FOLDER = "Lorekeeper"

/** Default settings directory. `--user-data` and screenshot runs still override it. */
export function defaultUserDataDir(
  appData: string,
  join: (left: string, right: string) => string = path.join
): string {
  return join(appData, USER_DATA_FOLDER)
}

/** Electron rejects a relative userData path. Absolute paths stay absolute. */
export function resolveUserDataPath(
  input: string,
  from = process.cwd(),
  resolve: (from: string, to: string) => string = path.resolve
): string {
  return resolve(from, input)
}

/** A second launch focuses the main window, not an always-on-top overlay. */
export function focusTarget<T extends { alwaysOnTop: boolean }>(windows: readonly T[]): T | null {
  return windows.find((win) => !win.alwaysOnTop) || windows[0] || null
}
