import { fileURLToPath } from "node:url"
import path from "node:path"
import type { Command } from "../shared/view"

/** The parts of an IPC event this needs, so a test can hand one in. */
export interface IpcSender {
  sender: { mainFrame: unknown; isDestroyed(): boolean }
  senderFrame: { url: string } | null
}

/** Only the top frame of one of our own windows, still showing the page it was opened with, may send commands. */
export function trustedSender(event: IpcSender, windows: readonly unknown[], rendererDir: string): boolean {
  const frame = event.senderFrame
  if (!frame || event.sender.isDestroyed() || !windows.includes(event.sender) || frame !== event.sender.mainFrame) return false
  try {
    const fold = (dir: string) => process.platform === "win32" ? dir.toLowerCase() : dir
    return fold(path.dirname(fileURLToPath(frame.url))) === fold(path.resolve(rendererDir))
  } catch {
    return false
  }
}

type Check = (value: unknown) => boolean

/** Long enough for a full setup share, short enough that a stuck page cannot fill memory. */
const TEXT_MAX = 2_000_000
const text: Check = (value) => typeof value === "string" && value.length <= TEXT_MAX
const num: Check = (value) => typeof value === "number" && Number.isFinite(value)
const flag: Check = (value) => typeof value === "boolean"
const record: Check = (value) => typeof value === "object" && value !== null && !Array.isArray(value)
const orNull = (check: Check): Check => (value) => value === null || check(value)
const maybe = (check: Check): Check => (value) => value === undefined || check(value)
const listOf = (check: Check): Check => (value) => Array.isArray(value) && value.length <= 10_000 && value.every(check)
const oneOf = (...options: unknown[]): Check => (value) => options.includes(value)

/** Every command names every field, so a new command does not compile until it is listed here. */
type Shapes = { [K in Command["type"]]: { [F in Exclude<keyof Extract<Command, { type: K }>, "type">]-?: Check } }

const SHAPES: Shapes = {
  snapshot: {},
  theme: { theme: oneOf("dark", "light") },
  "select-fight": { id: (value) => num(value) || value === "session" || value === "live" },
  "select-log": { path: text },
  "follow-newest": { on: flag },
  "set-log-dir": { dir: text },
  "set-classes": { classes: listOf(text) },
  "set-class-source": { source: oneOf("auto", "manual") },
  "set-mode": { mode: oneOf("single", "group"), recipient: maybe(text) },
  "set-level": { level: orNull(num) },
  "set-scribed": { value: oneOf("unknown", "kept", "rescribed") },
  "set-warn": { seconds: num },
  "set-history": { mode: oneOf("all", "7d", "30d", "40mb") },
  "set-update-check": { on: flag },
  "set-minimize-to-tray": { on: flag },
  "check-update": {},
  "update-later": {},
  "update-now": {},
  "toggle-epic": { className: text, step: num, done: flag },
  "set-proc": { name: text, sourceType: text, trigger: text, note: text },
  "refresh-patches": {},
  "seen-patches": {},
  "refresh-epic": { className: text },
  "open-external": { url: text },
  overlays: { open: flag },
  "pick-log": {},
  "pick-dir": {},
  "create-alert-from-line": { line: text },
  "set-alert-volume": { volume: num },
  "set-speech": { voice: text, rate: num, pitch: num },
  "open-logs": {},
  "open-crash-notes": {},
  "crash-note": { message: text },
  "set-overlay-look": { look: record },
  "save-alert": { rule: record },
  "delete-alert": { id: text },
  "toggle-alert": { id: text, enabled: flag },
  "stage-alert": { rule: record },
  "clear-alert-draft": {},
  "preview-alert-import": { text },
  "import-alerts": { text },
  "preview-setup-import": { text },
  "import-setup": { text },
  "restore-starter-alerts": {},
  "lookup-item": { name: text },
  "dismiss-settings-notice": {},
  "dismiss-reincarnation-notice": {},
  farm: { action: oneOf("pause", "resume", "reset") },
  "search-quests": { text, zone: text, giver: text, item: text, includeVelious: flag },
  "toggle-quest-pin": { id: text },
  "set-quest-done": { id: text, done: flag },
  "set-quest-item": { id: text, name: text, done: flag },
  "set-faction": { raceId: text, name: text, value: num },
  "clear-faction": { raceId: text, name: text },
  "set-race-unlocked": { raceId: text, unlocked: flag },
  "follow-race-log": { raceId: text },
  "set-race-step": { raceId: text, stepId: text, done: flag },
  "set-raid-reset": { day: num, hour: num, minute: num },
  "set-raid-mark": { id: text, tier: num, done: flag },
  "save-exalt-build": { name: text },
  "delete-exalt-build": { name: text },
  "use-exalt-build": { name: text },
  "reset-exalt-plan": {},
  "set-exalt-pick": { slotKey: text, kind: oneOf("focus", "click", "worn", "proc"), effectId: text, sourceItem: text },
  "dismiss-chase": { item: text, kind: text, slot: text },
  "add-chase": { item: text, url: text, effect: text },
  "overlay-lock": { locked: flag },
  "overlay-opacity": { opacity: num },
  "reset-overlays": {},
  "set-epic-scope": { scope: oneOf("mine", "all") },
  "merge-fights": { ids: listOf(num) },
  "split-fight": { id: num },
  "delete-fights": { ids: listOf(num) },
  "restore-fights": {},
  "set-compare": { a: orNull(text), b: orNull(text) },
  "set-bows": { a: orNull(text), b: orNull(text) },
  "spawn-clear": { id: text },
  "spawn-track": { zone: text, mob: text, on: flag },
  "spawn-time": { zone: text, mob: text, sec: orNull(num) },
  "spawn-forget": { key: text },
  "spawn-options": { warnSec: maybe(num), hereOnly: maybe(flag) },
  "spawn-crawl": { on: flag },
  "upgrade-view": { id: text },
  "upgrade-target": { id: text, target: num },
  "upgrade-save": { name: text },
  "upgrade-delete": { id: text },
  "upgrade-skip": { item: text, on: flag },
  "select-death": { id: orNull(num) },
  "set-hide-pet-tells": { on: flag },
  "hide-tell-sender": { name: text },
  "unhide-tell-sender": { name: text },
  "reset-proc-window": { view: oneOf("fight", "zone", "session") }
}

/** A path on disk comes from the folder and file pickers, which run in the main process. */
const PICKER_ONLY = new Set<Command["type"]>(["set-log-dir"])

/** The command a window may run, with only the fields it is known to have. Null for anything else. */
export function readCommand(value: unknown): Command | null {
  if (!record(value)) return null
  const row = value as Record<string, unknown>
  if (typeof row.type !== "string" || !Object.hasOwn(SHAPES, row.type) || PICKER_ONLY.has(row.type as Command["type"])) return null
  const shape = SHAPES[row.type as Command["type"]] as Record<string, Check>
  const out: Record<string, unknown> = { type: row.type }
  for (const [field, check] of Object.entries(shape)) {
    if (!check(row[field])) return null
    if (row[field] !== undefined) out[field] = row[field]
  }
  return out as Command
}
