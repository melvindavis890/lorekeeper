import type { LevelPoint } from "./aa"
import type { LiveBuff } from "./buffprocs"
import type { Detail, LootRow, ProcRow } from "./fold"
import type { HistoryMode } from "./history"
import type { InventoryLayout } from "./inventoryLayout"
import type { ItemNote } from "./itemUses"
import type { CompareState } from "./compare"
import type { FightRow } from "./fightEdits"
import type { DebuffTargetView } from "./debuffs"
import type { FarmView } from "./farm"
import type { SpawnView } from "./spawns"
import type { GearProc } from "./procValue"
import type { CraftView } from "./crafting"
import type { DeathView } from "./deaths"
import type { TellView } from "./tells"
import type { UpgradeView } from "./upgrades"
import type { ProgressionSnapshot } from "./progression"
import type { RecipientLoadout } from "./loadout"
import type { MeleeClassView } from "./melee"
import type { PatchCard } from "./patchNotes"
import type { ExaltationPlan } from "./exaltations"
import type { TargetWeek } from "./lockouts"
import type { QuestView } from "./quests"
import type { RaceView } from "./races"
import type { RaidBoard } from "./raids"
import type { SkyTestView } from "./sky"
import type { UpdateStatus } from "./update"
import type { AlertPlay, AlertRule, OverlayLook, RulePreviewState, SetupPreviewState } from "./alerts"
import type { SpeechPrefs } from "./speech"

export const DEFAULT_LOG_DIR =
  "C:\\Users\\Public\\Daybreak Game Company\\Installed Games\\EverQuest Legends\\Logs"

export const DISCLAIMER =
  "EverQuest and EverQuest Legends are trademarks of Daybreak Game Company. Lorekeeper is an unofficial fan tool and is not affiliated with Daybreak."

export interface LogChoice {
  path: string
  character: string
  server: string
  mtime: number
}

export interface SpellView {
  name: string
  className: string
  level: number
  type: string
  yourRank: number | null
  rankLabel: string | null
  higher: string
  usableFrom: string | null
  duration: string | null
  durationDetail: string | null
  scribed: boolean | null
}

export interface EpicItemView {
  name: string
  need: number
  have: number
  places: string[]
  match: string
  how: string
  ambiguous: boolean
}

export interface EpicStepView {
  n: number
  title: string
  npc: string
  zone: string
  instructions: string
  verified: boolean
  ready: boolean
  done: boolean
  logHits: string[]
  items: EpicItemView[]
  optional: boolean
  ambiguous: boolean
  notes: string[]
  bullets: string[]
  sourceUrl: string
  auto: boolean
  autoReason: "items" | "reward" | null
}

export interface EpicClassView {
  className: string
  epicName: string
  reward: string
  unverified: number
  steps: EpicStepView[]
  sourceUrl: string
  scrapedAt: string | null
  eqlNotes: string[]
  checklistNotes: string[]
}

export interface BuffView extends LiveBuff {
  warn: boolean
}

export interface PatchView extends PatchCard {
  startDateEpoch: number
  isNew: boolean
}

export interface Snapshot {
  theme: "dark" | "light"
  character: string
  server: string | null
  logPath: string | null
  logDir: string
  logs: LogChoice[]
  followNewest: boolean
  reading: boolean
  progress: number
  truncated: boolean
  history: HistoryMode
  historyLoading: boolean
  historyProgress: number
  appVersion: string
  updateCheck: boolean
  minimizeToTray: boolean
  updateStatus: UpdateStatus
  updateVersion: string | null
  updateNotes: string | null
  updateDetail: string | null
  updateDismissed: boolean
  settingsNotice: string | null
  zone: string
  zoneNote: string
  kunark: boolean
  stance: string | null
  invocation: string | null
  level: number | null
  levelUsed: number
  reincarnated: boolean
  reincarnationNotice: boolean
  race: string | null
  classes: [string, string, string]
  classSource: "auto" | "manual"
  detectedClasses: string[]
  whoClasses: string[]
  loadoutMode: "single" | "group"
  groupRecipient: string
  keepScribed: "unknown" | "kept" | "rescribed"
  buffWarnSec: number
  coin: string
  alerts: string[]
  inventoryPath: string | null
  inventoryName: string | null
  inventoryWhen: string | null
  inventoryAgeHours: number | null
  inventoryStale: boolean
  inventoryCount: number
  inventoryPrompt: string | null
  gear: InventoryLayout | null
  spellbooks: string[]
  live: boolean
  fileLive: boolean
  berserk: "innate" | null
  selected: number | "session"
  meter: Detail
  session: { dps: number; damage: number; healing: number; duration: number; kills: number; xpPct: number }
  fights: FightRow[]
  fightCount: number
  logProcs: ProcRow[]
  /** Proc-window Zone and Session totals. Fight is set only after Reset fight. */
  procWindow: {
    zone: ProcRow[]
    session: ProcRow[]
    fight: ProcRow[] | null
    zoneCombatMs: number
    sessionCombatMs: number
    fightCombatMs: number
    zoneAffinity: { with: number; without: number }
    sessionAffinity: { with: number; without: number }
    fightAffinity: { with: number; without: number }
    /** The one scope this copy holds, null when Procs is closed. Absent when every scope is here. */
    scope?: "fight" | "zone" | "session" | null
  }
  buffs: BuffView[]
  loot: LootRow[]
  /** Play session open in the loaded log. Loot rows carry the session they dropped in. */
  playSession: { id: number; start: number }
  leveling: {
    pending: string[]
    included: string[]
    credit: string
    missing: string[]
    current: SpellView[]
    upcoming: SpellView[]
    loadout: RecipientLoadout
    upgrades: RecipientLoadout["recommended"]
    rankNote: string
    melee: MeleeClassView[]
    emptyBuffs: boolean
    gaps: string[]
  }
  epics: {
    credit: string
    note: string | null
    classes: EpicClassView[]
  }
  patches: {
    credit: string
    timeNote: string
    error: string | null
    loading: boolean
    cards: PatchView[]
  }
  kunarkGap: string
  disclaimer: string
  procTypes: string[]
  /** Current zone visit. The Zone overall scope of Combat > Breakdown reads this. */
  zoneDetail: Detail
  alertRules: AlertRule[]
  alertVolume: number
  speech: SpeechPrefs
  alertBuffs: string[]
  alertDraft: AlertRule | null
  alertPreview: RulePreviewState | null
  setupPreview: SetupPreviewState | null
  setShare: string
  setupShare: string
  alertShares: Record<string, string>
  alertTick: { id: number; plays: AlertPlay[] }
  /** Numbered batches since the last few alerts. The renderer plays any id it has not heard. */
  alertQueue: { id: number; plays: AlertPlay[] }[]
  overlayLook: OverlayLook
  raids: RaidBoard
  raidWeek: {
    resetAt: number
    nextAt: number
    day: number
    hour: number
    minute: number
    byId: Record<string, TargetWeek>
  }
  kunarkKeys: EpicClassView[]
  exaltations: ExaltationPlan
  quests: {
    credit: string
    zone: string
    tracked: QuestView[]
    current: QuestView[]
    results: QuestView[]
    resultCount: number
    query: { text: string; zone: string; giver: string; item: string; includeVelious: boolean }
  }
  races: {
    credit: string
    note: string
    rows: RaceView[]
  }
  sky: {
    credit: string
    note: string
    tests: SkyTestView[]
  }
  charts: {
    credit: string
    notes: string[]
    listCount: number
    levels: LevelPoint[]
    aa: { t: number; earned: number }[]
    earned: number
    spent: number
    unspent: number | null
  }
  itemNote: ItemNote | null
  overlayLocked: boolean
  /** 0.35–1. Applied with BrowserWindow.setOpacity. */
  overlayOpacity: number
  progression: ProgressionSnapshot
  /** Farming rates for the play session you are in. */
  farm: FarmView
  /** Your debuffs still running, one entry per mob name. The next to run out is first. */
  debuffs: DebuffTargetView[]
  /** How many fights you deleted from this log's list. */
  hiddenFights: number
  compare: CompareState
  /** The same for Combat > Bows, with its own picks and only the parses you shot arrows in. */
  bows: CompareState
  spawns: SpawnView
  upgrades: UpgradeView
  /** Procs your gear and exaltations carry, from the inventory export. */
  gearProcs: GearProc[]
  deaths: DeathView
  crafting: CraftView
  /** Incoming and outgoing tells from the loaded log. */
  tells: TellView
  /** Hide generic pet tells in the Tells tab, alerts, and unread counts. */
  hidePetTells: boolean
  /** Sender names hidden from the Tells tab. Compared case-insensitively. */
  hiddenTellSenders: string[]
}

/** What a window gets back from a command. */
export interface CommandAck {
  ok: boolean
}

export type Command =
  | { type: "snapshot" }
  | { type: "theme"; theme: "dark" | "light" }
  | { type: "select-fight"; id: number | "session" | "live" }
  | { type: "select-log"; path: string }
  | { type: "follow-newest"; on: boolean }
  | { type: "set-log-dir"; dir: string }
  | { type: "set-classes"; classes: string[] }
  | { type: "set-class-source"; source: "auto" | "manual" }
  | { type: "set-mode"; mode: "single" | "group"; recipient?: string }
  | { type: "set-level"; level: number | null }
  | { type: "set-scribed"; value: "unknown" | "kept" | "rescribed" }
  | { type: "set-warn"; seconds: number }
  | { type: "set-history"; mode: HistoryMode }
  | { type: "set-update-check"; on: boolean }
  | { type: "set-minimize-to-tray"; on: boolean }
  | { type: "check-update" }
  | { type: "update-later" }
  | { type: "update-now" }
  | { type: "toggle-epic"; className: string; step: number; done: boolean }
  | { type: "set-proc"; name: string; sourceType: string; trigger: string; note: string }
  | { type: "refresh-patches" }
  | { type: "seen-patches" }
  | { type: "refresh-epic"; className: string }
  | { type: "open-external"; url: string }
  | { type: "overlays"; open: boolean }
  | { type: "pick-log" }
  | { type: "pick-dir" }
  | { type: "create-alert-from-line"; line: string }
  | { type: "set-alert-volume"; volume: number }
  | { type: "set-speech"; voice: string; rate: number; pitch: number }
  | { type: "open-logs" }
  | { type: "open-crash-notes" }
  | { type: "crash-note"; message: string }
  | { type: "set-overlay-look"; look: OverlayLook }
  | { type: "save-alert"; rule: AlertRule }
  | { type: "delete-alert"; id: string }
  | { type: "toggle-alert"; id: string; enabled: boolean }
  | { type: "stage-alert"; rule: AlertRule }
  | { type: "clear-alert-draft" }
  | { type: "preview-alert-import"; text: string }
  | { type: "import-alerts"; text: string }
  | { type: "preview-setup-import"; text: string }
  | { type: "import-setup"; text: string }
  | { type: "restore-starter-alerts" }
  | { type: "lookup-item"; name: string }
  | { type: "dismiss-settings-notice" }
  | { type: "dismiss-reincarnation-notice" }
  | { type: "farm"; action: "pause" | "resume" | "reset" }
  | { type: "search-quests"; text: string; zone: string; giver: string; item: string; includeVelious: boolean }
  | { type: "toggle-quest-pin"; id: string }
  | { type: "set-quest-done"; id: string; done: boolean }
  | { type: "set-quest-item"; id: string; name: string; done: boolean }
  | { type: "set-faction"; raceId: string; name: string; value: number }
  | { type: "clear-faction"; raceId: string; name: string }
  | { type: "set-race-unlocked"; raceId: string; unlocked: boolean }
  | { type: "follow-race-log"; raceId: string }
  | { type: "set-race-step"; raceId: string; stepId: string; done: boolean }
  | { type: "set-raid-reset"; day: number; hour: number; minute: number }
  | { type: "set-raid-mark"; id: string; tier: number; done: boolean }
  | { type: "save-exalt-build"; name: string }
  | { type: "delete-exalt-build"; name: string }
  | { type: "use-exalt-build"; name: string }
  | { type: "reset-exalt-plan" }
  | { type: "set-exalt-pick"; slotKey: string; kind: "focus" | "click" | "worn" | "proc"; effectId: string; sourceItem: string }
  | { type: "dismiss-chase"; item: string; kind: string; slot: string }
  | { type: "add-chase"; item: string; url: string; effect: string }
  | { type: "overlay-lock"; locked: boolean }
  | { type: "overlay-opacity"; opacity: number }
  | { type: "reset-overlays" }
  | { type: "set-epic-scope"; scope: "mine" | "all" }
  | { type: "merge-fights"; ids: number[] }
  | { type: "split-fight"; id: number }
  | { type: "delete-fights"; ids: number[] }
  | { type: "restore-fights" }
  | { type: "set-compare"; a: string | null; b: string | null }
  | { type: "set-bows"; a: string | null; b: string | null }
  | { type: "spawn-clear"; id: string }
  | { type: "spawn-track"; zone: string; mob: string; on: boolean }
  /** Null goes back to the learned or wiki time. */
  | { type: "spawn-time"; zone: string; mob: string; sec: number | null }
  | { type: "spawn-forget"; key: string }
  | { type: "spawn-options"; warnSec?: number; hereOnly?: boolean }
  | { type: "spawn-crawl"; on: boolean }
  /** `id` is a saved set, or "worn". */
  | { type: "upgrade-view"; id: string }
  | { type: "upgrade-target"; id: string; target: number }
  | { type: "upgrade-save"; name: string }
  | { type: "upgrade-delete"; id: string }
  | { type: "upgrade-skip"; item: string; on: boolean }
  /** Null follows the newest death. */
  | { type: "select-death"; id: number | null }
  | { type: "set-hide-pet-tells"; on: boolean }
  | { type: "hide-tell-sender"; name: string }
  | { type: "unhide-tell-sender"; name: string }
  | { type: "reset-proc-window"; view: "fight" | "zone" | "session" }

export interface ProcRuleInput {
  name: string
  sourceType: "weapon" | "item" | "invocation" | "stance" | "arte" | "buff" | "other" | "unclassified"
  trigger: string | null
  note: string
}
