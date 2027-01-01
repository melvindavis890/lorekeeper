import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, watch, writeFileSync } from "node:fs"
import { open, readFile as readTextFile } from "node:fs/promises"
import path from "node:path"
import {
  BuffTimerBook,
  DurationBook,
  MANUAL_BUFF_PROCS,
  applyCatalogLinks,
  applyRankData,
  buildBuffProcIndex,
  interpretEvent,
  normalizeFade,
  type ObservedDuration
} from "../shared/buffprocs"
import { aaMetaFromJson, aaSeries, aaTemplatesFromJson, configureAaTemplates, levelSeries } from "../shared/aa"
import { characterKey, cloneCharacter, defaultCharacter, plannerFields, type CharacterState } from "../shared/characterState"
import { EPIC_CREDIT, epicBundleRevision, guidesFromRefresh, guidesPreferRefresh, mergeWikiRefresh, parseWikiChecklist, prefixEpicNote, progressWithLoot, type EpicGuide } from "../shared/epics"
import { charmBreakFromWorn, onCharmBreak } from "../shared/charm"
import { PLAY_GAP_MS, Session, combatFight, formatCoin, listedFight, type Detail, type ProcRule } from "../shared/fold"
import { classifyBerserk } from "../shared/berserk"
import { detectClasses, resolveClasses } from "../shared/classes"
import { alignLogCut, historyCutoff, scanLogPrefix, type HistoryMode } from "../shared/history"
import { inventoryAgeHours, inventoryFileLabel, parseInventory, parseInventoryAsync, parseSpellbook, type InventoryItem } from "../shared/inventory"
import type { ItemNote } from "../shared/itemUses"
import { takeCompleteLines } from "../shared/logRead"
import { defaultSpeech, sanitizeSpeech, type SpeechPrefs } from "../shared/speech"
import { annotateInventory, annotateInventoryAsync, layoutInventory, layoutInventoryAsync, type InventoryLayout } from "../shared/inventoryLayout"
import { LOADOUT_CREDIT, allBuffs, recipientLoadout, wikiSecondsFor, type SpellFile } from "../shared/loadout"
import { meleeSummary } from "../shared/melee"
import { isChatBody, parseLine } from "../shared/parse"
import { buildEquipIndex, localDay, ProgressionBook, type EquipHint } from "../shared/progression"
import { DebuffTracker, debuffCatalog, isCrowdControl, type DebuffDuration, type DebuffNotice, type DebuffSpell } from "../shared/debuffs"
import { FarmMeter } from "../shared/farm"
import { buildCrafting, emptyCraftView, recipeBook, type CraftView, type RecipeBook } from "../shared/crafting"
import { DeathRecorder } from "../shared/deaths"
import { TellBook, tellPartnerKey, visibleTellView } from "../shared/tells"
import { hiddenTellSenderSet, knownPetSet, normalizeHiddenTellSenders, shouldHideTell, tellFromAlertBody } from "../shared/petTells"
import { gearProcs, procRates, type GearProc } from "../shared/procValue"
import { buildUpgrades, clampTarget, defaultUpgradeState, emptyUpgradeView, saveWornSet, upgradeTable, type UpgradeState, type UpgradeTable, type UpgradeView } from "../shared/upgrades"
import { SpawnTracker, clampSpawnWarn, emptySpawnBook, readSpawnBook, respawnCatalog, type RespawnCatalog, type SpawnBook, type SpawnNotice } from "../shared/spawns"
import { applyFightEdits, deleteFights, hiddenFights, mergeFights, migrateFightKeys, migrateFightPick, playSessions, readFightEdits, restoreFights, splitFight, type FightEdits, type FightRow } from "../shared/fightEdits"
import { parseStats, stamp, type CompareOption, type CompareState, type ParseStats } from "../shared/compare"
import { procCatalogFromJson, roguePoisonLinks, type ProcCatalog } from "../shared/procdata"
import { rankIndexFromJson, type RankIndex } from "../shared/ranks"
import { CLASSES, classByCode, spellsWithinCap } from "../shared/spells"
import { normalizeItemName, configureSpellNames, formatExportStamp, formatRanked, parseTimestamp, spellKey, splitRank } from "../shared/text"
import { parseLogName } from "../shared/logName"
export { parseLogName }
import { AlertRing } from "../shared/alertQueue"
import { ReadGeneration } from "../shared/readGen"
import { invalidateLogList, listLogFiles, logWatchShouldInvalidate } from "./logList"
import { LOG_SCAN_MS, publishDelay, WATCH_DEBOUNCE_MS } from "./publishPace"
import { catalogFromJson, chaseKey, planExaltations, readGear, type ExaltBuild, type ExaltCatalog, type ExaltationPlan, type ExaltKind } from "../shared/exaltations"
import { spellTypesFromJson } from "../shared/focusLookup"
import { sanitizeReset, weeklyLockouts, type RaidMark, type WeeklyReset } from "../shared/lockouts"
import { questMatchesZone, questsFromJson, questViews, searchQuests, setQuestDone, setQuestItem, togglePin, withKeyQuests, type QuestQuery, type QuestRecord } from "../shared/quests"
import { applyFactionLines, clearFactionOverride, followRaceLog, raceViews, racesFromJson, setFaction, setRaceStep, setRaceUnlocked, parseFactionLine, type RaceUnlock } from "../shared/races"
import { configureRaidNames, hitsFromTimeline, raidBoard, raidTargetsFromJson, type RaidTarget } from "../shared/raids"
import { skyFileFromJson, skyViews as buildSkyViews, type SkyTestView } from "../shared/sky"
import { KUNARK_GAP, zoneLabel } from "../shared/zones"
import {
  DEFAULT_LOG_DIR,
  DISCLAIMER,
  type Command,
  type Snapshot,
  type SpellView
} from "../shared/view"
import { getResponse, getText } from "./net"
import { PatchBook } from "./patches"
import { PATCH_CREDIT, PATCH_TIME_NOTE } from "../shared/patchNotes"
import { overlayStacking } from "../shared/dataSync"
import { readWikiCache, refreshWikiCache, wikiCacheDir, type CatalogBundle } from "./dataRefresh"
import { APP_VERSION } from "../shared/version"
import {
  applyRuleImport,
  clampVolume,
  coerceRule,
  stageLineAlert,
  defaultLook,
  debuffStarterRules,
  spawnStarterRules,
  evaluateAlerts,
  sanitizeLook,
  sanitizeRules,
  starterRules,
  type AlertPlay,
  type AlertRule,
  type RulePreviewState,
  type SetupPreviewState
} from "../shared/alerts"
import { applySetup, decodeRules, decodeSetup, encodeRule, encodeRules, encodeSetup, previewRules, previewSetup, type SetupState } from "../shared/alertShare"
import { RELEASES_URL, interpretRelease, outcomeFromFailure, shouldCheckForUpdate, type ReleaseInfo, type UpdateOutcome, type UpdateStatus } from "../shared/update"
import { writeCrash } from "./crashLog"
import { ItemClient } from "./itemClient"
import { backupSettings, readOverlayWindowSettings, readSettingsJson, writeTextAtomic } from "./settingsFile"
import {
  clampOverlayOpacity,
  DEFAULT_OVERLAY_BOUNDS,
  DEFAULT_OVERLAY_OPACITY,
  parseOverlayRect,
  type OverlayBounds,
  type OverlayPanel,
  type OverlayRect
} from "../shared/overlayBounds"
import { FIGHT_RULES, markOldEdits, moveOldEdits } from "../shared/oldFights"
import { migrateStamps, STAMP_CLOCK } from "../shared/stampClock"
import { downloadVerified, downloadVerifiedFile, installedExePath, scheduleOldExeCleanup, stageAndSwap, stageInstaller, updateTarget } from "./updater"

const MAX_READ = 40 * 1024 * 1024
const STALE_HOURS = 6
/** The longest wait between tries at an older-history scan that keeps failing. A poll is a second. */
const HISTORY_RETRY_MAX_POLLS = 30

/** Live-tail appends at or below this size stay off the reading banner. */
export const LARGE_READ_BYTES = 512 * 1024

/** Initial/reset reads and large catch-up reads show progress. Small live tails do not. */
export function showsReadProgress(reset: boolean, bytesToRead: number): boolean {
  return reset || bytesToRead > LARGE_READ_BYTES
}

interface Persisted {
  theme: "dark" | "light"
  logDir: string
  logPath: string | null
  followNewest: boolean
  classes: [string, string, string]
  classSource: "auto" | "manual"
  loadoutMode: "single" | "group"
  groupRecipient: string
  levelOverride: number | null
  keepScribed: "unknown" | "kept" | "rescribed"
  buffWarnSec: number
  lastSeenPatchEpoch: number | null
  epicDone: Record<string, Record<string, boolean>>
  epicHoldOff: Record<string, Record<string, boolean>>
  exaltBuilds: ExaltBuild[]
  exaltBuild: string | null
  exaltDismissed: string[]
  exaltExtras: CharacterState["exaltExtras"]
  questProgress: CharacterState["questProgress"]
  raceBook: CharacterState["raceBook"]
  raidMarks: Record<string, RaidMark[]>
  fightEdits: FightEdits
  spawnTimers: CharacterState["spawnTimers"]
  spawnBook: SpawnBook
  upgradeState: UpgradeState
  raidReset: WeeklyReset
  procRules: ProcRule[]
  observed: ObservedDuration[]
  overlays: boolean
  history: HistoryMode
  updateCheck: boolean
  updateCheckedAt: number | null
  dismissedUpdate: string | null
  minimizeToTray: boolean
  alertRules: AlertRule[]
  alertVolume: number
  overlayLook: { opacity: number; compact: boolean }
  speech: SpeechPrefs
  characters: Record<string, CharacterState>
  overlayBounds: OverlayBounds
  overlayLocked: boolean
  overlayOpacity: number
  /** Which starter alerts these settings have been offered. 2 added the debuff rules. */
  starterSet: number
  hidePetTells: boolean
  hiddenTellSenders: string[]
  /** How the saved log times were worked out. Missing means they still need migrateStamps. */
  stampClock: number
  /** Which rules named the fights in fightEdits. Missing means they still need markOldEdits. */
  fightRules: number
}

/** Bump when starter alerts are added, so saved settings get the new ones once. */
const STARTER_SET = 3

export interface HostOptions {
  userData: string
  dataDir: string
  logPath?: string | null
  inventoryPath?: string | null
  /** Test hook. The app uses the 40 MB tail. */
  maxRead?: number
  /** Test hook. The app checks GitHub. */
  network?: boolean
}

export class Host {
  onChange: (() => void) | null = null
  onQuit: (() => void) | null = null
  overlays = true

  get minimizeToTray(): boolean {
    return this.settings.minimizeToTray
  }

  get overlayLocked(): boolean {
    return this.settings.overlayLocked
  }

  get overlayOpacity(): number {
    return this.settings.overlayOpacity
  }

  get overlayBounds(): OverlayBounds {
    return {
      dps: { ...this.settings.overlayBounds.dps },
      buffs: { ...this.settings.overlayBounds.buffs }
    }
  }

  /** Write settings now. Quit calls this so a move in the last second is not lost. */
  flushSettings() {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer)
      this.saveTimer = null
    }
    if (this.closed || !this.settingsDirty) return
    this.writeSettings()
  }

  /** Remember one overlay after a move or resize. Invalid rects are ignored. */
  rememberOverlayBounds(panel: OverlayPanel, bounds: OverlayRect): boolean {
    const next = parseOverlayRect(bounds)
    if (!next) return false
    const current = this.settings.overlayBounds[panel]
    if (current.x === next.x && current.y === next.y && current.width === next.width && current.height === next.height) return false
    this.settings.overlayBounds = { ...this.settings.overlayBounds, [panel]: next }
    this.saveSoon()
    return true
  }

  /** The EverQuest Logs folder from Settings, or null when it is not a folder. Opening a file would run it. */
  logFolder(): string | null {
    return isFolder(this.settings.logDir) ? this.settings.logDir : null
  }

  /** A log the character switcher offers. */
  listsLog(file: string): boolean {
    return file === this.logPath || listLogFiles(this.settings.logDir).some((log) => log.path === file)
  }

  /** Start parsing item notes off the main thread before the first hover. */
  preloadItems() {
    if (this.itemClient) return
    this.itemClient = new ItemClient(path.join(this.opts.dataDir, "item_uses.json"))
    void this.itemClient.warmup().catch(() => {})
  }
  private settings: Persisted
  private settingsNotice: string | null = null
  /** The file would not open at startup, so what is in memory is defaults and must not replace it. */
  private settingsLocked = false
  private settingsBackedUp = false
  private reincarnationNoticeDismissed = false
  private spells!: SpellFile
  private ranks!: RankIndex
  private guides!: EpicGuide[]
  private links!: ReturnType<typeof buildBuffProcIndex>
  private book = new DurationBook()
  private timers: BuffTimerBook
  private buffNames: string[] = []
  private buffKeys = new Set<string>()
  private petNames: string[] = []
  private session: Session
  private patches: PatchBook
  private character = "You"
  private server: string | null = null
  private logPath: string | null = null
  private offset = 0
  private pendingLine: Buffer = Buffer.alloc(0)
  private skippingLine = false
  private logKey = ""
  private closed = false
  private reading = false
  /** Serializes `readFile` / `queueRead`. Separate from the UI-visible `reading` flag. */
  private readBusy = false
  private progress = 0
  private lastT = 0
  private wallAtLast = 0
  private monoAtLast = 0
  private fileIsLive = false
  private readError: string | null = null
  private inventoryPath: string | null = null
  private inventoryItems: InventoryItem[] = []
  private inventoryRevision = 0
  private inventoryUpdated: number | null = null
  private spellbookFiles: string[] = []
  private spellbookNames = new Set<string>()
  private recentLines: string[] = []
  private pin: number | "session" | null = null
  private epicNote: string | null = null
  private epicScope: "mine" | "all" = "mine"
  private epicCache: { key: string; value: Snapshot["epics"] } | null = null
  private notedKey = ""
  private guidesStamp = 0
  private exaltGear: { sig: string; gear: ReturnType<typeof readGear> } | null = null
  private exaltCache: { key: string; value: ExaltationPlan } | null = null
  private levelCache: { key: string; value: Snapshot["leveling"] } | null = null
  private questCache: { key: string; value: Snapshot["quests"] } | null = null
  private keyCache: { key: string; value: Snapshot["kunarkKeys"] } | null = null
  private summaryCache: { rev: number; value: ReturnType<Session["fightSummaries"]> } | null = null
  private rowCache: { rev: number; edits: FightEdits; value: { rows: FightRow[]; hidden: ReturnType<typeof hiddenFights> } } | null = null
  private comparePick: { a: string | null; b: string | null } = { a: null, b: null }
  private bowPick: { a: string | null; b: string | null } = { a: null, b: null }
  private detailCache = new Map<string, { rev: number; value: ReturnType<Session["detail"]> }>()
  private lastSnap: Snapshot | null = null
  private catalogRev = ""
  private lootView: Snapshot["loot"] = []
  private lootViewRev = -1
  private farmCache: { rev: number; value: Snapshot["farm"] } | null = null
  private procWindowCache: { rev: number; edits: FightEdits; fight: number | "session"; value: Snapshot["procWindow"] } | null = null
  private skyBoard: Snapshot["sky"] | null = null
  private watchTimer: NodeJS.Timeout | null = null
  private dirtyDelay = 0
  private forceFullMain = false
  /** Bumps whenever the bound log is replaced, truncated, or rebound. */
  private logGeneration = 0
  private logDirDirty = true
  private reads = new ReadGeneration()
  private dirWatcher: ReturnType<typeof watch> | null = null
  private recentStamp = 0
  private lastSettingsText: string | null = null
  private announced = new Set<string>()
  private alerts: string[] = []
  private dirtyTimer: NodeJS.Timeout | null = null
  private pollTimer: NodeJS.Timeout | null = null
  private saveTimer: NodeJS.Timeout | null = null
  private settingsDirty = false
  private idleWait: (() => void)[] = []
  private readQueued: "reset" | "live" | "tail" | null = null
  private watcher: ReturnType<typeof watch> | null = null
  private overrideInventory: string | null
  private catalog!: ProcCatalog
  private recentCasts: { name: string; t: number }[] = []
  private castCounts = new Map<string, number>()
  private spellOwners = new Map<string, string[]>()
  private berserk: "innate" | null = null
  private maxRead = MAX_READ
  private network = true
  private historyGen = 0
  private tailLoaded = false
  /** Session proc totals start once per bound log, after the launch tail read. */
  private liveProcArmed = false
  private historyLoading = false
  private historyProgress = 0
  private historyWait: (() => void)[] = []
  /** An older-history scan that failed, and how many polls to let pass before the next try. */
  private historyRetry: { from: number; tries: number; wait: number } | null = null
  /** Apart from `readError`, which every live read clears. This one stays until older history is in. */
  private historyError: string | null = null
  private gear: InventoryLayout | null = null
  private inventoryText: string | null = null
  private inventoryBytes = 0
  private invTornSize = -1
  private invWatch: ReturnType<typeof watch> | null = null
  private invTimer: NodeJS.Timeout | null = null
  private updateStatus: UpdateStatus = "idle"
  private updateRelease: ReleaseInfo | null = null
  private updateDetail: string | null = null
  private booted = false
  private alertDraft: AlertRule | null = null
  private alertPreview: RulePreviewState | null = null
  private setupPreview: SetupPreviewState | null = null
  private alertCooldown = new Map<string, number>()
  private alertRing = new AlertRing<AlertPlay>(8)
  private updateApplying = false
  private alertsArmed = false
  /**
   * The first read of the bound log, until it succeeds. A failed one is picked up by the next poll,
   * which still has to treat the lines as old, and still owes the older history before `historyFrom`.
   */
  private firstRead: { alert: boolean; historyFrom: number } | null = null
  private acceptingCharm = false
  private stopCharmAlerts: (() => void) | null = null
  private buffChoiceCache: string[] | null = null
  private shareCache: { key: string; setShare: string; setupShare: string; alertShares: Record<string, string> } | null = null
  private boundKey = ""
  private factionLines: string[] = []
  private questQuery: QuestQuery = { text: "", zone: "", giver: "", item: "", includeVelious: false }
  private exaltCatalog: ExaltCatalog = { effects: [], slots: [], credit: "", rules: [] }
  private equipHints: Map<string, EquipHint> = new Map()
  private progressionBook = new ProgressionBook("You")
  private farm = new FarmMeter()
  private deaths = new DeathRecorder("You")
  private tells = new TellBook()
  private visibleTellsCache: { rev: string; view: ReturnType<TellBook["view"]> } | null = null
  private recipes: RecipeBook | null | undefined
  private craftCache: { items: InventoryItem[]; value: CraftView } | null = null
  private historyDeaths: DeathRecorder | null = null
  private historyTells: TellBook | null = null
  private historyFarm: FarmMeter | null = null
  private deathPick: number | null = null
  private procRateNotes = new Map<string, string>()
  private spellbladeSpells: string[] = []
  private gearProcCache: { gear: ReturnType<typeof readGear>; catalog: ExaltCatalog; rates: Map<string, string>; value: GearProc[] } | null = null
  private upgradeCosts: UpgradeTable | null | undefined
  private upgradeCache: { items: InventoryItem[]; state: UpgradeState; value: UpgradeView } | null = null
  private respawns: RespawnCatalog | null = null
  private spawns: SpawnTracker
  private historySpawns: SpawnTracker | null = null
  private debuffLines: unknown = null
  private debuffs = new DebuffTracker(
    new Map(),
    (spell, rank) => this.debuffDuration(spell, rank),
    (name, rank, seconds, id) => {
      this.book.add(name, rank, seconds, id)
      this.settingsDirty = true
    }
  )
  private historyProgression: ProgressionBook | null = null
  private questRecords: QuestRecord[] = []
  private questCredit = ""
  private keyGuides: EpicGuide[] = []
  private raceList: RaceUnlock[] = []
  private raceCredit = ""
  private raidTargets: RaidTarget[] = []
  private raidCredit = ""
  private raidNote = ""
  private skyRaw: ReturnType<typeof skyFileFromJson>["tests"] = []
  private skyCredit = ""
  private skyNote = ""
  private skyCacheKey = ""
  private skyCache: SkyTestView[] = []
  private aaCredit = ""
  private aaNotes: string[] = []
  private aaListCount = 0
  private itemClient: ItemClient | null = null
  private itemNote: ItemNote | null = null

  constructor(private opts: HostOptions) {
    mkdirSync(opts.userData, { recursive: true })
    const loaded = loadSettings(path.join(opts.userData, "settings.json"))
    this.settings = loaded.settings
    this.settingsNotice = loaded.notice
    this.settingsLocked = loaded.locked
    this.overlays = this.settings.overlays
    this.maxRead = opts.maxRead && opts.maxRead > 0 ? Math.floor(opts.maxRead) : MAX_READ
    this.network = opts.network !== false
    this.book.load(this.settings.observed)
    const cached = readWikiCache(wikiCacheDir(opts.userData))
    const bundle = cached ?? bundledCatalog(opts.dataDir, opts.userData)
    bundle.epics = epicGuides(opts.dataDir, opts.userData, bundle.epics)
    this.applyBundle(bundle, Boolean(cached))
    this.timers = this.makeTimers()
    this.spawns = this.makeSpawns()
    this.session = new Session(this.character, this.mergedRules(), this.links, this.catalog.notProcs)
    this.session.pauseSessionWindow()
    this.bindSessionLookups()
    this.patches = new PatchBook(path.join(opts.userData, "patches.json"))
    this.overrideInventory = opts.inventoryPath || null
    if (opts.logPath) this.settings.logPath = opts.logPath
    this.loadLaneData()
    this.bindSessionLookups()
    this.booted = true
    this.stopCharmAlerts = onCharmBreak((ev) => {
      if (!this.acceptingCharm || !this.alertsArmed) return
      this.considerAlert(ev.raw, {
        t: ev.t,
        stamp: "",
        raw: ev.raw,
        kind: "charmBreak",
        name: ev.name,
        pet: ev.name || undefined
      })
    })
    const installed = installedExePath()
    if (installed) scheduleOldExeCleanup(installed)
  }

  async start() {
    this.armDirWatch()
    this.bindLog()
    this.loadSideFiles()
    this.kickPoll()
    if (this.network) {
      void this.patches.refresh(this.settings.lastSeenPatchEpoch == null, (max) => {
        this.settings.lastSeenPatchEpoch = max
        this.saveSoon()
      }).finally(() => this.publish())
      void this.checkForUpdates(false)
      void this.refreshWiki()
    }
    await this.readFile(true)
  }

  /** History backfill is in progress. The main window throttles; overlays and alerts do not. */
  get loadingHistory(): boolean {
    return this.historyLoading
  }

  /** Catalog sections change far less often than combat. The main window reuses the last catalog until this moves. */
  get catalogStamp(): string {
    return this.catalogRev
  }

  get tellsRevision(): string {
    return `${this.logGeneration}:${this.tells.revision}:${this.session.petRevision}:${this.settings.hidePetTells ? 1 : 0}:${this.settings.hiddenTellSenders.map((name) => tellPartnerKey(name)).join(",")}`
  }

  private tellHidePrefs() {
    return {
      hidePetTells: this.settings.hidePetTells,
      hiddenTellSenders: this.settings.hiddenTellSenders,
      knownPets: this.session.yourPetTellNames()
    }
  }

  private visibleTells() {
    const rev = this.tellsRevision
    if (this.visibleTellsCache?.rev === rev) return this.visibleTellsCache.view
    const view = visibleTellView(this.tells.view(), this.tellHidePrefs())
    this.visibleTellsCache = { rev, view }
    return view
  }

  get lootRevision(): string {
    return `${this.logGeneration}:${this.session.lootRevision}`
  }

  /** Commands ask the main window for a full snapshot, including catalog fields. */
  takeFullMain(): boolean {
    const full = this.forceFullMain
    this.forceFullMain = false
    return full
  }

  /** Alert batches and speech prefs, without the rest of the snapshot. */
  alertPulse(): { alertTick: Snapshot["alertTick"]; alertQueue: Snapshot["alertQueue"]; speech: Snapshot["speech"] } {
    const alerts = this.alertSnapshot()
    return { alertTick: alerts.alertTick, alertQueue: alerts.alertQueue, speech: alerts.speech }
  }

  whenHistoryIdle(): Promise<void> {
    if (!this.historyLoading) return Promise.resolve()
    return new Promise((resolve) => this.historyWait.push(resolve))
  }

  whenIdle(): Promise<void> {
    if (!this.readBusy) return Promise.resolve()
    return new Promise((resolve) => this.idleWait.push(resolve))
  }

  snapshot(): Snapshot {
    const now = this.clock()
    const summaries = this.fightSummaries()
    const { rows, hidden } = this.fightRows()
    const listed = rows.filter(listedFight)
    const openId = this.session.openFightId()
    // A combined row stands in for the open fight when it is one of its parts.
    const open = openId == null ? null : listed.find((fight) => fight.parts.includes(openId))?.id ?? null
    const openListed = open != null
    if (typeof this.pin === "number") this.pin = this.session.resolveId(this.pin)
    let selected: number | "session" = "session"
    if (this.pin === "session") selected = "session"
    else if (typeof this.pin === "number" && listed.some((fight) => fight.id === this.pin)) selected = this.pin
    else if (this.fileIsLive && openListed && open != null) selected = open
    else if (listed.length) selected = listed[listed.length - 1].id
    const meterRaw = this.cachedDetail(selected)
    const whole = selected === "session" ? meterRaw : this.cachedDetail("session")
    const active = this.activeCombat(whole, summaries, hidden)
    const activeMs = active.duration
    const activeDps = active.dps
    const meter = selected === "session" ? active : meterRaw
    const classes = this.activeClasses()
    const detected = this.detectedClassList()
    const zone = this.session.zone
    const buffs = this.timers.active(now, (base, rank) => this.book.resolve(base, rank, wikiSecondsFor(this.spells, base), this.ranks))
      .filter((buff) => buff.remaining === null || buff.remaining > 0)
      .map((buff) => ({
        ...buff,
        warn: buff.remaining !== null && buff.remaining > 0 && buff.remaining <= this.settings.buffWarnSec
      }))
      .sort((a, b) => (a.remaining ?? 1e12) - (b.remaining ?? 1e12))
    const age = inventoryAgeHours(this.inventoryUpdated)
    const logs = listLogFiles(this.settings.logDir, { maxAge: LOG_SCAN_MS })
    const levels = levelSeries(this.session.levelMarks)
    const aa = aaSeries(this.session.aaMarks)
    const raidHits = hitsFromTimeline(this.session.zoneMarks, this.session.raidMentions)
    const raids = raidBoard(this.raidTargets, raidHits, this.raidCredit, this.raidNote)
    const reset = sanitizeReset(this.settings.raidReset)
    const week = weeklyLockouts(this.raidTargets, raidHits, this.settings.raidMarks, Date.now(), reset)
    const questBoard = this.questBoard()
    const raceRows = raceViews(this.raceList, applyFactionLines(this.settings.raceBook, this.raceList, this.factionLines))
    const snap: Snapshot = {
      theme: this.settings.theme,
      character: this.character,
      server: this.server,
      logPath: this.logPath,
      logDir: this.settings.logDir,
      logs,
      followNewest: this.settings.followNewest,
      reading: this.reading,
      progress: this.progress,
      truncated: false,
      history: this.settings.history,
      historyLoading: this.historyLoading,
      historyProgress: this.historyProgress,
      appVersion: APP_VERSION,
      updateCheck: this.settings.updateCheck,
      minimizeToTray: this.settings.minimizeToTray,
      updateStatus: this.updateStatus,
      updateVersion: this.updateRelease?.version ?? null,
      updateNotes: this.updateRelease?.notes ?? null,
      updateDetail: this.updateDetail,
      updateDismissed: Boolean(this.updateRelease && this.settings.dismissedUpdate === this.updateRelease.version),
      settingsNotice: this.settingsNotice,
      zone: zone ? zoneLabel(zone) : "No zone yet",
      zoneNote: zone ? [zone.kind === "unknown" ? "This zone is not in the bundled list." : zone.source, zone.note].filter(Boolean).join(" ") : "",
      kunark: zone?.kunark ?? false,
      stance: this.session.stance,
      invocation: this.session.invocation,
      level: this.session.level,
      levelUsed: this.levelUsed(),
      reincarnated: this.session.reincarnated,
      reincarnationNotice: this.session.reincarnated && !this.reincarnationNoticeDismissed,
      race: this.session.race,
      classes,
      classSource: this.settings.classSource,
      detectedClasses: detected,
      whoClasses: this.session.whoClasses,
      loadoutMode: this.settings.loadoutMode,
      groupRecipient: classes.filter((name) => name.length > 0).includes(this.settings.groupRecipient)
        ? this.settings.groupRecipient
        : classes.find((name) => name.length > 0) || this.settings.groupRecipient,
      keepScribed: this.settings.keepScribed,
      buffWarnSec: this.settings.buffWarnSec,
      coin: formatCoin(this.session.coinCopper),
      alerts: [...this.alerts, ...(this.readError ? [this.readError] : []), ...(this.historyError ? [this.historyError] : []), ...this.session.alerts].slice(0, 8),
      inventoryPath: this.inventoryPath,
      inventoryName: this.inventoryPath ? inventoryFileLabel(this.inventoryPath, this.character, this.server) : null,
      inventoryWhen: this.inventoryUpdated ? formatExportStamp(this.inventoryUpdated) : null,
      inventoryAgeHours: age,
      inventoryStale: !this.inventoryPath || (age !== null && age > STALE_HOURS),
      inventoryCount: this.inventoryItems.length,
      inventoryPrompt: inventoryPrompt(this.inventoryPath, age),
      gear: this.gear,
      spellbooks: this.spellbookFiles.map((file) => path.basename(file)),
      live: openListed && selected === open,
      fileLive: this.fileIsLive,
      berserk: this.berserk,
      selected,
      meter,
      session: {
        dps: activeDps,
        damage: active.damage,
        healing: active.healing,
        duration: activeMs,
        kills: active.kills,
        xpPct: whole.xpPct
      },
      fights: listed.slice(-40).reverse(),
      fightCount: listed.length,
      logProcs: active.procs.map((proc) => ({ ...proc, ppm: activeMs > 0 ? proc.fires / (activeMs / 60000) : 0 })),
      procWindow: this.cachedProcWindow(selected),
      buffs,
      loot: this.lootRows(),
      playSession: { id: this.session.playSessionId, start: this.session.playSessionStart },
      leveling: this.leveling(),
      epics: this.epics(),
      patches: {
        credit: PATCH_CREDIT,
        timeNote: PATCH_TIME_NOTE,
        error: this.patches.error,
        loading: this.patches.loading,
        cards: this.patches.cards.map((card) => ({
          ...card,
          isNew: this.settings.lastSeenPatchEpoch != null && card.startDateEpoch > this.settings.lastSeenPatchEpoch
        }))
      },
      kunarkGap: KUNARK_GAP,
      disclaimer: DISCLAIMER,
      procTypes: ["weapon", "item", "invocation", "stance", "arte", "buff", "other", "unclassified"],
      zoneDetail: this.cachedDetail("zone"),
      ...this.alertSnapshot(),
      raids,
      raidWeek: { resetAt: week.resetAt, nextAt: week.nextAt, day: reset.day, hour: reset.hour, minute: reset.minute, byId: week.byId },
      kunarkKeys: this.keyViews(),
      exaltations: this.exaltPlan(),
      quests: questBoard,
      races: {
        credit: this.raceCredit,
        note: "Personal faction runs from -2000 to +2000. A consider line also adds race, class, and spells, so Lorekeeper only moves a bar from faction standing lines and from what you type.",
        rows: raceRows
      },
      sky: this.skySnapshot(),
      charts: {
        credit: this.aaCredit,
        notes: this.aaNotes,
        listCount: this.aaListCount,
        levels,
        aa: aa.points.map((point) => ({ t: point.t, earned: point.earned })),
        earned: aa.earned,
        spent: aa.spent,
        unspent: aa.unspent
      },
      itemNote: this.itemNote,
      overlayLocked: this.settings.overlayLocked,
      overlayOpacity: this.settings.overlayOpacity,
      progression: this.progressionBook.view({
        today: localDay(Date.now()),
        inventory: this.inventoryItems,
        gear: this.gear,
        loot: this.session.loot,
        classes: classes.filter((name) => name.length > 0),
        hints: this.equipHints,
        inventoryPrompt: inventoryPrompt(this.inventoryPath, age),
        inventoryRevision: this.inventoryRevision
      }),
      farm: this.farmSnapshot(),
      debuffs: this.debuffs.view(now, this.settings.buffWarnSec),
      hiddenFights: hidden.length,
      compare: this.compareState(listed, active, this.comparePick),
      bows: this.bowState(rows, active),
      spawns: this.spawnView(),
      upgrades: this.upgradeView(),
      gearProcs: this.gearProcs(),
      deaths: this.deaths.view(this.deathPick),
      crafting: this.craftView(),
      tells: this.visibleTells(),
      hidePetTells: this.settings.hidePetTells,
      hiddenTellSenders: this.settings.hiddenTellSenders
    }
    this.catalogRev = this.stampCatalog(logs)
    this.lastSnap = snap
    return snap
  }

  /** Run a command and build the page it leads to. The app itself uses `run`, because a snapshot is pushed anyway. */
  async command(cmd: Command): Promise<Snapshot> {
    const changed = await this.run(cmd)
    return (!changed || cmd.type === "snapshot") && this.lastSnap ? this.lastSnap : this.snapshot()
  }

  /** False when nothing on the page can have changed. */
  async run(cmd: Command): Promise<boolean> {
    let changed = true
    let persist = true
    switch (cmd.type) {
      case "theme":
        this.settings.theme = cmd.theme
        break
      case "dismiss-settings-notice":
        this.settingsNotice = null
        persist = false
        break
      case "dismiss-reincarnation-notice":
        this.reincarnationNoticeDismissed = true
        persist = false
        break
      case "farm":
        if (cmd.action === "pause") this.farm.pause()
        else if (cmd.action === "resume") this.farm.resume()
        else this.farm.reset()
        persist = false
        break
      case "select-fight":
        this.pin = cmd.id === "live" ? null : cmd.id
        persist = false
        break
      case "reset-proc-window": {
        const view = cmd.view === "zone" || cmd.view === "session" ? cmd.view : "fight"
        const fightId = view === "fight" ? this.procWindowFightId() : null
        if (view !== "fight" || fightId != null) this.session.resetProcWindow(view, fightId, this.fightParts(fightId))
        persist = false
        break
      }
      case "select-log":
        this.settings.logPath = cmd.path
        this.settings.followNewest = false
        this.bindLog(true)
        await this.readFile(true)
        break
      case "follow-newest":
        this.settings.followNewest = cmd.on
        if (cmd.on) this.bindLog(true)
        if (cmd.on) await this.readFile(true)
        break
      case "set-log-dir":
        if (!isFolder(cmd.dir)) return false
        this.settings.logDir = cmd.dir
        invalidateLogList()
        this.armDirWatch()
        if (this.settings.followNewest) {
          this.bindLog(true)
          await this.readFile(true)
        }
        break
      case "set-classes": {
        const names = cmd.classes.map(normalizeClass).filter((n): n is string => Boolean(n)).slice(0, 3)
        while (names.length < 3) names.push(this.settings.classes[names.length] || "Shaman")
        this.settings.classes = [names[0], names[1], names[2]]
        this.settings.classSource = "manual"
        if (!this.settings.classes.includes(this.settings.groupRecipient)) this.settings.groupRecipient = names[0]
        break
      }
      case "set-class-source":
        if (cmd.source === "manual") {
          const found = this.detectedClassList()
          if (found.length) {
            const names = [...found]
            for (const name of this.settings.classes) {
              if (names.length >= 3) break
              if (!names.includes(name)) names.push(name)
            }
            while (names.length < 3) names.push("Shaman")
            this.settings.classes = [names[0], names[1], names[2]]
          }
        }
        this.settings.classSource = cmd.source
        break
      case "set-mode":
        this.settings.loadoutMode = cmd.mode
        if (cmd.recipient && this.settings.classes.includes(cmd.recipient)) this.settings.groupRecipient = cmd.recipient
        break
      case "set-level":
        this.settings.levelOverride = cmd.level != null && cmd.level > 0 ? Math.min(55, Math.round(cmd.level)) : null
        break
      case "set-scribed":
        this.settings.keepScribed = cmd.value
        break
      case "set-warn":
        this.settings.buffWarnSec = Math.max(5, Math.min(120, Math.round(cmd.seconds)))
        break
      case "set-history":
        if (cmd.mode !== "all" && cmd.mode !== "7d" && cmd.mode !== "30d" && cmd.mode !== "40mb") break
        this.settings.history = cmd.mode
        this.bindLog(true)
        await this.readFile(true)
        break
      case "set-update-check":
        this.settings.updateCheck = cmd.on
        if (cmd.on) void this.checkForUpdates(false)
        break
      case "check-update":
        await this.checkForUpdates(true)
        void this.refreshWiki(true)
        break
      case "update-later":
        if (this.updateRelease) this.settings.dismissedUpdate = this.updateRelease.version
        break
      case "update-now":
        await this.applyUpdate()
        break
      case "toggle-epic": {
        const bag = { ...(this.settings.epicDone[cmd.className] || {}) }
        const held = { ...(this.settings.epicHoldOff[cmd.className] || {}) }
        bag[String(cmd.step)] = cmd.done
        if (cmd.done) delete held[String(cmd.step)]
        else held[String(cmd.step)] = true
        this.settings.epicDone[cmd.className] = bag
        this.settings.epicHoldOff[cmd.className] = held
        break
      }
      case "set-proc": {
        const sourceType = cmd.sourceType as ProcRule["sourceType"]
        if (!["weapon", "item", "invocation", "stance", "arte", "buff", "other", "unclassified"].includes(sourceType)) break
        this.settings.procRules = this.settings.procRules.filter((r) => spellKey(r.name) !== spellKey(cmd.name))
        this.settings.procRules.push({
          name: cmd.name,
          sourceType,
          trigger: cmd.trigger || null,
          note: cmd.note
        })
        this.session.setProcRule(this.settings.procRules[this.settings.procRules.length - 1])
        break
      }
      case "refresh-patches":
        persist = false
        void this.patches.refresh(false, () => undefined).finally(() => this.publish())
        break
      case "seen-patches": {
        const max = this.patches.cards.reduce((m, card) => Math.max(m, card.startDateEpoch), 0)
        if (max) this.settings.lastSeenPatchEpoch = max
        break
      }
      case "refresh-epic":
        persist = false
        await this.refreshEpic(cmd.className)
        break
      case "open-external":
      case "open-logs":
      case "open-crash-notes":
        changed = false
        persist = false
        break
      case "overlays":
        this.overlays = cmd.open
        break
      case "snapshot":
        persist = false
        break
      case "create-alert-from-line":
        this.alertDraft = stageLineAlert(cmd.line)
        persist = false
        break
      case "set-minimize-to-tray":
        this.settings.minimizeToTray = cmd.on
        break
      case "set-alert-volume":
        this.settings.alertVolume = clampVolume(cmd.volume)
        break
      case "set-speech":
        this.settings.speech = sanitizeSpeech({ voice: cmd.voice, rate: cmd.rate, pitch: cmd.pitch })
        break
      case "crash-note":
        writeCrash(this.opts.userData, "renderer", String(cmd.message || "").slice(0, 8000))
        changed = false
        persist = false
        break
      case "set-overlay-look":
        this.settings.overlayLook = sanitizeLook(cmd.look)
        break
      case "save-alert":
        this.writeRule(cmd.rule)
        break
      case "delete-alert":
        this.settings.alertRules = this.settings.alertRules.filter((rule) => rule.id !== cmd.id)
        if (this.alertDraft?.id === cmd.id) this.alertDraft = null
        break
      case "toggle-alert": {
        const rule = this.settings.alertRules.find((row) => row.id === cmd.id)
        if (rule) rule.enabled = cmd.enabled
        break
      }
      case "stage-alert": {
        const rule = coerceRule(cmd.rule)
        if (rule) this.alertDraft = rule
        persist = false
        break
      }
      case "clear-alert-draft":
        this.alertDraft = null
        persist = false
        break
      case "preview-alert-import":
        this.alertPreview = cmd.text.trim() ? previewRules(this.settings.alertRules, cmd.text) : null
        persist = false
        break
      case "import-alerts":
        this.importAlerts(cmd.text)
        break
      case "preview-setup-import":
        this.setupPreview = cmd.text.trim() ? previewSetup(this.setupState(), cmd.text) : null
        persist = false
        break
      case "import-setup":
        await this.importSetup(cmd.text)
        break
      case "restore-starter-alerts":
        this.settings.alertRules = applyRuleImport(this.settings.alertRules, starterRules())
        break
      case "lookup-item":
        this.itemNote = await this.lookupItem(cmd.name)
        persist = false
        break
      case "search-quests":
        this.questQuery = {
          text: String(cmd.text || ""),
          zone: String(cmd.zone || ""),
          giver: String(cmd.giver || ""),
          item: String(cmd.item || ""),
          includeVelious: cmd.includeVelious === true
        }
        persist = false
        break
      case "toggle-quest-pin":
        this.settings.questProgress = togglePin(this.settings.questProgress, cmd.id)
        break
      case "set-quest-done":
        this.settings.questProgress = setQuestDone(this.settings.questProgress, cmd.id, cmd.done)
        break
      case "set-quest-item":
        this.settings.questProgress = setQuestItem(this.settings.questProgress, cmd.id, cmd.name, cmd.done)
        break
      case "set-faction":
        this.settings.raceBook = setFaction(this.settings.raceBook, cmd.raceId, cmd.name, cmd.value, true)
        break
      case "clear-faction":
        this.settings.raceBook = clearFactionOverride(this.settings.raceBook, cmd.raceId, cmd.name)
        break
      case "set-race-unlocked":
        this.settings.raceBook = setRaceUnlocked(this.settings.raceBook, cmd.raceId, cmd.unlocked)
        break
      case "follow-race-log":
        this.settings.raceBook = followRaceLog(this.settings.raceBook, cmd.raceId)
        break
      case "set-race-step":
        this.settings.raceBook = setRaceStep(this.settings.raceBook, cmd.raceId, cmd.stepId, cmd.done)
        break
      case "set-raid-reset":
        this.settings.raidReset = sanitizeReset(cmd)
        break
      case "set-raid-mark": {
        const tier = Math.round(cmd.tier)
        if (tier < 1 || tier > 4) break
        const marks = [...(this.settings.raidMarks[cmd.id] || []), { tier, done: cmd.done, at: Date.now() }].slice(-40)
        this.settings.raidMarks = { ...this.settings.raidMarks, [cmd.id]: marks }
        break
      }
      case "save-exalt-build": {
        const name = cmd.name.trim()
        if (!name) break
        const plan = this.exaltPlan()
        const classes = this.activeClasses()
        const build: ExaltBuild = {
          name,
          classes: [classes[0] || "", classes[1] || "", classes[2] || ""],
          picks: plan.picks.filter((pick) => pick.effectId).map((pick) => ({
            slotKey: pick.slotKey,
            kind: pick.kind,
            effectId: pick.effectId,
            sourceItem: pick.sourceItem
          }))
        }
        this.settings.exaltBuilds = [...this.settings.exaltBuilds.filter((row) => row.name.toLowerCase() !== name.toLowerCase()), build]
        this.settings.exaltBuild = name
        break
      }
      case "delete-exalt-build":
        this.settings.exaltBuilds = this.settings.exaltBuilds.filter((row) => row.name !== cmd.name)
        if (this.settings.exaltBuild === cmd.name) this.settings.exaltBuild = null
        break
      case "use-exalt-build":
        this.settings.exaltBuild = this.settings.exaltBuilds.some((row) => row.name === cmd.name) ? cmd.name : null
        break
      case "reset-exalt-plan":
        this.settings.exaltBuild = null
        break
      case "set-exalt-pick": {
        const kind = cmd.kind as ExaltKind
        if (!["focus", "click", "worn", "proc"].includes(kind)) break
        const classes = this.activeClasses()
        const name = this.settings.exaltBuild || "Custom"
        const existing = this.settings.exaltBuilds.find((row) => row.name === name)
        const picks = (existing?.picks || this.exaltPlan().picks.filter((pick) => pick.effectId).map((pick) => ({
          slotKey: pick.slotKey,
          kind: pick.kind,
          effectId: pick.effectId,
          sourceItem: pick.sourceItem
        }))).filter((pick) => !(pick.slotKey === cmd.slotKey && pick.kind === kind))
        picks.push({ slotKey: cmd.slotKey, kind, effectId: cmd.effectId, sourceItem: cmd.sourceItem })
        const build: ExaltBuild = { name, classes: [classes[0] || "", classes[1] || "", classes[2] || ""], picks }
        this.settings.exaltBuilds = [...this.settings.exaltBuilds.filter((row) => row.name !== name), build]
        this.settings.exaltBuild = name
        break
      }
      case "dismiss-chase":
        this.settings.exaltDismissed = [...new Set([...this.settings.exaltDismissed, chaseKey({ item: cmd.item, kind: cmd.kind as ExaltKind, slot: cmd.slot })])].slice(-200)
        break
      case "add-chase":
        if (!cmd.item.trim()) break
        this.settings.exaltExtras = [...this.settings.exaltExtras, { item: cmd.item.trim(), url: cmd.url, effect: cmd.effect, slot: "", kind: "", zone: "", manual: true }]
        break
      case "overlay-lock":
        this.settings.overlayLocked = cmd.locked === true
        break
      case "overlay-opacity":
        this.settings.overlayOpacity = clampOverlayOpacity(cmd.opacity)
        break
      case "reset-overlays":
        this.settings.overlayBounds = {
          dps: { ...DEFAULT_OVERLAY_BOUNDS.dps },
          buffs: { ...DEFAULT_OVERLAY_BOUNDS.buffs }
        }
        break
      case "set-epic-scope":
        if (cmd.scope === "mine" || cmd.scope === "all") this.epicScope = cmd.scope
        persist = false
        break
      case "merge-fights":
        this.settings.fightEdits = mergeFights(this.settings.fightEdits, this.pickRows(cmd.ids), this.fightSummaries())
        break
      case "split-fight":
        this.settings.fightEdits = splitFight(this.settings.fightEdits, cmd.id)
        break
      case "delete-fights":
        this.settings.fightEdits = deleteFights(this.settings.fightEdits, this.pickRows(cmd.ids), this.fightSummaries())
        break
      case "restore-fights":
        this.settings.fightEdits = restoreFights(this.settings.fightEdits)
        break
      case "spawn-clear":
        this.spawns.clear(String(cmd.id))
        break
      case "spawn-track":
        if (cmd.mob && cmd.zone) this.spawns.track(String(cmd.zone), String(cmd.mob), cmd.on === true)
        break
      case "spawn-time":
        if (cmd.mob && cmd.zone && (cmd.sec === null || cmd.sec > 0)) this.spawns.setTime(String(cmd.zone), String(cmd.mob), cmd.sec)
        break
      case "spawn-forget":
        this.spawns.forget(String(cmd.key))
        break
      case "spawn-options":
        if (cmd.warnSec !== undefined) this.settings.spawnBook.warnSec = clampSpawnWarn(cmd.warnSec)
        if (cmd.hereOnly !== undefined) this.settings.spawnBook.hereOnly = cmd.hereOnly === true
        break
      case "spawn-crawl": {
        const loading = this.readBusy || this.reading || this.historyLoading
        this.spawns.setCrawl(cmd.on === true, this.wallClock(), loading ? null : this.session.zone, !loading)
        break
      }
      case "select-death":
        this.deathPick = typeof cmd.id === "number" ? cmd.id : null
        break
      case "set-hide-pet-tells":
        this.settings.hidePetTells = cmd.on === true
        break
      case "hide-tell-sender": {
        const name = String(cmd.name ?? "").trim()
        const key = tellPartnerKey(name)
        if (!key || this.settings.hiddenTellSenders.some((row) => tellPartnerKey(row) === key)) persist = false
        else this.settings.hiddenTellSenders = [...this.settings.hiddenTellSenders, name]
        break
      }
      case "unhide-tell-sender": {
        const key = tellPartnerKey(String(cmd.name ?? ""))
        const next = this.settings.hiddenTellSenders.filter((row) => tellPartnerKey(row) !== key)
        if (next.length === this.settings.hiddenTellSenders.length) persist = false
        else this.settings.hiddenTellSenders = next
        break
      }
      case "upgrade-view":
        this.editUpgrades({ view: this.settings.upgradeState.sets.some((set) => set.id === cmd.id) ? cmd.id : "worn" })
        break
      case "upgrade-target": {
        const target = clampTarget(cmd.target)
        if (cmd.id === "worn") this.editUpgrades({ wornTarget: target })
        else this.editUpgrades({ sets: this.settings.upgradeState.sets.map((set) => (set.id === cmd.id ? { ...set, target } : set)) })
        break
      }
      case "upgrade-save":
        this.settings.upgradeState = saveWornSet(this.settings.upgradeState, String(cmd.name ?? ""), this.inventoryItems)
        break
      case "upgrade-delete": {
        const { sets, view } = this.settings.upgradeState
        this.editUpgrades({ sets: sets.filter((set) => set.id !== cmd.id), view: view === cmd.id ? "worn" : view })
        break
      }
      case "upgrade-skip": {
        const key = normalizeItemName(String(cmd.item ?? ""))
        const rest = this.settings.upgradeState.skip.filter((name) => name !== key)
        this.editUpgrades({ skip: cmd.on === true && key ? [...rest, key] : rest })
        break
      }
      case "set-compare":
      case "set-bows":
        {
          const fights = this.fightSummaries()
          this[cmd.type === "set-bows" ? "bowPick" : "comparePick"] = {
            a: migrateFightPick(typeof cmd.a === "string" ? cmd.a : null, fights),
            b: migrateFightPick(typeof cmd.b === "string" ? cmd.b : null, fights)
          }
        }
        persist = false
        break
      default:
        break
    }
    if (persist) this.saveSoon()
    if (!changed) return false
    this.forceFullMain = true
    this.publish(true)
    return true
  }

  private async refreshEpic(className: string) {
    const guide = this.guides.find((g) => g.class === className)
    if (!guide) return
    const page = guide.source_urls.map((url) => url.match(/eqlwiki\.com\/([^/?#]+)/)?.[1]).find(Boolean)
    if (!page) {
      this.epicNote = prefixEpicNote(className, "No wiki page is listed for that class.")
      return
    }
    try {
      const raw = await getText(`https://eqlwiki.com/api.php?action=parse&page=${encodeURIComponent(page)}&prop=wikitext&format=json`)
      const parsedJson = JSON.parse(raw) as { parse?: { wikitext?: { "*"?: string } } }
      const text = parsedJson.parse?.wikitext?.["*"] || ""
      const checklist = parseWikiChecklist(text)
      if (!checklist.length) {
        this.epicNote = prefixEpicNote(className, "The wiki page had no Checklist section. The bundled steps are unchanged.")
        return
      }
      const merged = mergeWikiRefresh(guide, checklist)
      this.guides = this.guides.map((g) => (g.class === className ? merged.guide : g))
      this.guidesStamp++
      this.epicNote = prefixEpicNote(className, merged.note)
      const bundled = JSON.parse(readFileSync(path.join(this.opts.dataDir, "epics.json"), "utf8")) as EpicGuide[]
      writeFileSync(path.join(this.opts.userData, "epics-refresh.json"), JSON.stringify({
        bundledRevision: epicBundleRevision(bundled),
        guides: this.guides
      }))
    } catch (err) {
      const message = err instanceof Error ? err.message : "The wiki refresh failed. The bundled steps are unchanged."
      this.epicNote = prefixEpicNote(className, message)
    }
  }

  private applyBundle(bundle: CatalogBundle, overlay = false) {
    const spells = bundle.spells
    if (overlay) overlayStacking(spells, bundle.stacking)
    const ranks = rankIndexFromJson(bundle.ranks)
    const catalog = procCatalogFromJson(bundle.procs)
    this.procRateNotes = procRates(bundle.procs)
    this.spellbladeSpells = spellbladeSpellNames(bundle.procs)
    this.session?.setSpellbladeSpells(this.spellbladeSpells)
    const spellLikes = Object.values(spells.classes).flatMap((c) => c.spells)
    configureSpellNames(spellLikes.map((s) => s.name))
    const links = buildBuffProcIndex(spellLikes, MANUAL_BUFF_PROCS)
    applyRankData(links, ranks)
    applyCatalogLinks(links, [...catalog.links, ...roguePoisonLinks(ranks)])
    const buffNames = spellLikes.filter((s) => s.is_buff).map((s) => s.name)
    const owners = new Map<string, string[]>()
    for (const [className, data] of Object.entries(spells.classes)) {
      for (const spell of data.spells || []) {
        const key = spellKey(spell.name)
        const list = owners.get(key) || []
        if (!list.includes(className)) list.push(className)
        owners.set(key, list)
      }
    }
    this.spells = spells
    this.ranks = ranks
    this.guides = bundle.epics
    this.guidesStamp++
    this.catalog = catalog
    this.links = links
    this.buffNames = buffNames
    this.buffKeys = new Set(buffNames.map((name) => spellKey(name)))
    this.buffChoiceCache = null
    this.petNames = spellLikes.filter((s) => s.buff?.category === "pet buff").map((s) => s.name)
    this.spellOwners = owners
    this.debuffs.setCatalog(debuffCatalog(spellLikes, this.debuffLandings()))
    this.clearDerived()
    if (!this.booted) return
    this.session.setLinks(this.links)
    this.session.setSpellTypes(spellTypesFromJson(this.spells))
    this.retimer()
    if (this.inventoryText) this.rebuildGear()
    else this.inventoryRevision += 1
  }

  private debuffLandings(): unknown {
    if (this.debuffLines) return this.debuffLines
    try {
      this.debuffLines = JSON.parse(readFileSync(path.join(this.opts.dataDir, "debuffs.json"), "utf8")) as unknown
    } catch {
      // Without the landing lines, DoT ticks can still start a timer.
      this.debuffLines = {}
    }
    return this.debuffLines
  }

  /**
   * The rank formula compounds 10% a rank, but the wiki only gives "+5-10%?" for crowd control.
   * An early mez warning is better than a late one, so those use the low end until the log has timed them.
   */
  private debuffDuration(spell: DebuffSpell, rank: number | null): DebuffDuration {
    const answer = this.book.resolve(spell.name, rank, spell.seconds, this.ranks)
    if (answer.source === "observed" && answer.seconds !== null) return { seconds: answer.seconds, estimated: false }
    // One or two samples can come from a debuff that was cut short. The wiki length is better at rank 0.
    if (!rank) return { seconds: spell.seconds, estimated: false }
    if (isCrowdControl(spell.kind)) return { seconds: Math.round(spell.seconds * (1 + 0.05 * rank)), estimated: true }
    return { seconds: answer.seconds ?? spell.seconds, estimated: true }
  }

  private retimer() {
    const prev = this.timers
    const next = this.makeTimers(this.book)
    next.seenRanks = prev.seenRanks
    for (const row of prev.open) next.open.push(row)
    this.timers = next
  }

  private async checkForUpdates(manual: boolean) {
    if (!this.network) {
      if (manual) {
        this.updateStatus = "offline"
        this.updateDetail = "Lorekeeper is offline, so it did not check for updates."
        this.publish()
      }
      return
    }
    const now = Date.now()
    if (!shouldCheckForUpdate({ enabled: this.settings.updateCheck, manual, lastCheckedAt: this.settings.updateCheckedAt, now })) return
    this.updateStatus = "checking"
    this.updateDetail = null
    this.publish()
    try {
      const res = await getResponse(RELEASES_URL)
      this.settings.updateCheckedAt = now
      this.applyOutcome(interpretRelease(res.status, res.body))
    } catch (err) {
      this.settings.updateCheckedAt = now
      this.applyOutcome(outcomeFromFailure(err))
    }
    this.saveSoon()
    this.publish()
  }

  private applyOutcome(outcome: UpdateOutcome) {
    if ((outcome.status === "offline" || outcome.status === "limited") && this.updateRelease) {
      this.updateStatus = "available"
      if (outcome.detail) this.updateDetail = outcome.detail
      return
    }
    this.updateStatus = outcome.status
    if (outcome.detail) this.updateDetail = outcome.detail
    else if (outcome.status === "current" || outcome.status === "available" || outcome.status === "none") this.updateDetail = null
    if (outcome.release) this.updateRelease = outcome.release
    else if (outcome.status !== "offline" && outcome.status !== "limited") this.updateRelease = null
  }

  private async refreshWiki(force = false) {
    if (!this.network) return
    if (!force && !this.settings.updateCheck) return
    try {
      const bundle = await refreshWikiCache(wikiCacheDir(this.opts.userData), async (url, headers) => {
        const res = await getResponse(url, 20000, 4, headers)
        return { status: res.status, body: res.body, etag: res.etag }
      }, force ? { force: true } : undefined)
      if (!bundle) return
      bundle.epics = epicGuides(this.opts.dataDir, this.opts.userData, bundle.epics)
      this.applyBundle(bundle, true)
      this.publish()
    } catch {
      // A missed data refresh keeps the files already loaded.
    }
  }

  private async applyUpdate() {
    if (this.updateApplying) return
    if (!this.updateRelease) return
    const target = updateTarget({
      platform: process.platform,
      portableFile: process.env.PORTABLE_EXECUTABLE_FILE,
      execPath: process.execPath
    })
    if (!target) {
      this.updateDetail = "Update now replaces Lorekeeper.exe on Windows."
      this.publish()
      return
    }
    if (target.kind === "installed" && (!this.updateRelease.setupUrl || !this.updateRelease.setupShaUrl)) {
      this.updateDetail = "This release did not include the per-user installer."
      this.publish()
      return
    }
    this.updateApplying = true
    this.updateDetail = "Downloading the update…"
    this.publish()
    try {
      if (target.kind === "installed" && this.updateRelease.setupUrl && this.updateRelease.setupShaUrl) {
        const bytes = await downloadVerifiedFile(this.updateRelease.setupUrl, this.updateRelease.setupShaUrl)
        stageInstaller(target.exe, bytes)
      } else {
        const bytes = await downloadVerified(this.updateRelease)
        stageAndSwap(target.exe, bytes)
      }
      this.onQuit?.()
    } catch (err) {
      this.updateApplying = false
      this.updateStatus = "available"
      this.updateDetail = err instanceof Error ? err.message : "The update did not download."
      this.publish()
    }
  }

  private bindLog(force = false) {
    const logs = listLogFiles(this.settings.logDir, { maxAge: 0 })
    if (this.settings.followNewest && logs[0] && !this.opts.logPath) this.settings.logPath = logs[0].path
    const next = this.settings.logPath && existsSync(this.settings.logPath) ? this.settings.logPath : null
    const same = next === this.logPath
    this.logPath = next
    if (same && !force) return
    this.logGeneration++
    this.forceFullMain = true
    this.reads.bump()
    this.clearDerived()
    const parsed = next ? parseLogName(path.basename(next)) : null
    const before = this.boundKey
    this.swapCharacter(parsed)
    if (this.boundKey !== before) this.clearCharacterAlerts()
    this.character = parsed?.character || "You"
    this.server = parsed?.server || null
    this.itemNote = null
    this.historyGen++
    this.tailLoaded = false
    this.liveProcArmed = false
    this.historyLoading = false
    this.historyProgress = 0
    this.historyRetry = null
    this.historyError = null
    this.finishHistory()
    this.offset = 0
    this.pendingLine = Buffer.alloc(0)
    this.skippingLine = false
    this.logKey = ""
    this.lastT = 0
    this.book = new DurationBook()
    this.book.load(this.settings.observed)
    this.timers = this.makeTimers()
    this.session = new Session(this.character, this.mergedRules(), this.links, this.catalog.notProcs)
    this.session.pauseSessionWindow()
    if (this.settings.fightEdits.old?.length) this.session.traceOldFights()
    this.bindSessionLookups()
    this.reincarnationNoticeDismissed = false
    this.progressionBook = new ProgressionBook(this.character)
    this.farm = new FarmMeter()
    const keepSaved = same && force ? this.spawns.saved() : null
    this.spawns = this.makeSpawns(keepSaved ?? this.settings.spawnTimers)
    if (keepSaved?.crawl) this.spawns.importCrawlSaved(keepSaved.crawl, false)
    this.historySpawns = null
    this.deaths = new DeathRecorder(this.character, this.links.fades)
    this.historyDeaths = null
    this.tells = new TellBook()
    this.historyTells = null
    this.historyFarm = null
    this.deathPick = null
    this.debuffs.clear()
    this.historyProgression = null
    this.recentLines = []
    this.factionLines = []
    this.recentCasts = []
    this.castCounts = new Map()
    this.berserk = null
    this.pin = null
    this.comparePick = { a: null, b: null }
    this.bowPick = { a: null, b: null }
    this.armWatch()
    this.loadSideFiles()
  }

  private craftView(): CraftView {
    if (this.craftCache?.items === this.inventoryItems) return this.craftCache.value
    if (!this.inventoryItems.length) return emptyCraftView()
    if (this.recipes === undefined) {
      try {
        this.recipes = recipeBook(JSON.parse(readFileSync(path.join(this.opts.dataDir, "recipes.json"), "utf8")))
      } catch {
        this.recipes = null
      }
    }
    const value = this.recipes ? buildCrafting(this.recipes, this.inventoryItems) : emptyCraftView()
    this.craftCache = { items: this.inventoryItems, value }
    return value
  }

  private upgradeView(): UpgradeView {
    const state = this.settings.upgradeState
    if (this.upgradeCache?.items === this.inventoryItems && this.upgradeCache.state === state) return this.upgradeCache.value
    if (this.upgradeCosts === undefined) {
      try {
        this.upgradeCosts = upgradeTable(JSON.parse(readFileSync(path.join(this.opts.dataDir, "upgrades.json"), "utf8")))
      } catch {
        this.upgradeCosts = null
      }
    }
    const value = this.upgradeCosts && this.inventoryItems.length ? buildUpgrades(this.upgradeCosts, this.inventoryItems, state) : emptyUpgradeView()
    this.upgradeCache = { items: this.inventoryItems, state, value }
    return value
  }

  /** A new object each time, because the view is cached by it. */
  private editUpgrades(change: Partial<UpgradeState>) {
    this.settings.upgradeState = { ...this.settings.upgradeState, ...change }
  }

  private makeSpawns(saved: CharacterState["spawnTimers"] | null = this.settings.spawnTimers): SpawnTracker {
    if (!this.respawns) {
      try {
        this.respawns = respawnCatalog(JSON.parse(readFileSync(path.join(this.opts.dataDir, "respawns.json"), "utf8")))
      } catch {
        // Without the wiki times, tracked mobs still learn from the log.
        this.respawns = respawnCatalog(null)
      }
    }
    return new SpawnTracker(this.respawns, this.settings.spawnBook, saved ?? undefined)
  }

  private makeTimers(book: DurationBook = this.book): BuffTimerBook {
    const timers = new BuffTimerBook(book, this.links, this.buffNames, this.petNames)
    for (const spell of Object.values(this.spells.classes).flatMap((c) => c.spells)) {
      const line = spell.buff?.log_messages?.cast_on_you
      if (!line || line.trim().length < 8 || /^you\s*\.?$/i.test(line.trim())) continue
      const key = normalizeFade(line)
      const list = timers.lands.get(key) || []
      if (!list.some((name) => spellKey(name) === spellKey(spell.name))) list.push(spell.name)
      timers.lands.set(key, list)
    }
    return timers
  }

  private loadSideFiles() {
    this.inventoryPath = null
    this.inventoryItems = []
    this.inventoryUpdated = null
    this.inventoryText = null
    this.inventoryBytes = 0
    this.invTornSize = -1
    this.gear = null
    this.spellbookFiles = []
    this.spellbookNames = new Set()
    const dirs = new Set<string>()
    if (this.logPath) {
      dirs.add(path.dirname(this.logPath))
      dirs.add(path.dirname(path.dirname(this.logPath)))
    }
    const inv = this.findInventory([...dirs])
    if (inv) {
      try {
        const st = statSync(inv)
        const text = readFileSync(inv, "utf8")
        const parsed = parseInventory(text, st.mtimeMs)
        this.inventoryPath = inv
        this.inventoryItems = parsed.items
        this.inventoryRevision += 1
        this.inventoryUpdated = st.mtimeMs
        this.inventoryBytes = st.size
        this.inventoryText = text
        this.invTornSize = -1
        this.rebuildGear()
      } catch (err) {
        this.readError = err instanceof Error ? err.message : "The inventory file could not be read."
      }
    }
    for (const dir of dirs) {
      for (const file of findSpellbooks(dir, this.character, this.server)) {
        this.spellbookFiles.push(file)
        try {
          for (const name of parseSpellbook(readFileSync(file, "utf8"))) {
            this.spellbookNames.add(spellKey(name))
            this.timers.noteOwnedRank(name)
          }
        } catch {
          this.alerts.unshift(`Could not read ${path.basename(file)}.`)
        }
      }
    }
    this.armInventoryWatch()
    this.noteReady()
  }

  private rebuildGear() {
    if (!this.inventoryText) {
      this.gear = null
      this.inventoryRevision += 1
      return
    }
    try {
      this.gear = annotateInventory(layoutInventory(this.inventoryText), this.guides)
    } catch {
      this.gear = null
    }
    this.inventoryRevision += 1
  }

  private async rebuildGearAsync() {
    const text = this.inventoryText
    if (!text) {
      this.gear = null
      return
    }
    try {
      const layout = await layoutInventoryAsync(text)
      if (this.closed || this.inventoryText !== text) return
      const gear = await annotateInventoryAsync(layout, this.guides)
      if (this.closed || this.inventoryText !== text) return
      this.gear = gear
    } catch {
      if (this.inventoryText !== text) return
      this.gear = null
    }
    this.inventoryRevision += 1
  }

  private armInventoryWatch() {
    this.invWatch?.close()
    this.invWatch = null
    if (!this.inventoryPath) return
    try {
      this.invWatch = watch(this.inventoryPath, () => this.scheduleInventory())
      this.invWatch.unref()
    } catch {
      this.invWatch = null
    }
  }

  private findInventory(dirs: string[]): string | null {
    if (this.overrideInventory && existsSync(this.overrideInventory)) return this.overrideInventory
    if (!this.character || !this.server) return null
    const file = `${this.character}_${this.server}-Inventory.txt`
    for (const dir of dirs) {
      const full = path.join(dir, file)
      if (existsSync(full)) return full
    }
    return null
  }

  private scheduleInventory() {
    if (this.closed || this.invTimer) return
    this.invTimer = setTimeout(() => {
      this.invTimer = null
      void this.reloadInventory()
    }, 300)
    this.invTimer.unref?.()
  }

  private async reloadInventory() {
    const file = this.inventoryPath
    if (this.closed || !file || !existsSync(file)) return
    // A character switch while this reads must not hand the old character's items to the new one.
    const generation = this.logGeneration
    const stale = () => this.closed || this.inventoryPath !== file || this.logGeneration !== generation
    let st: ReturnType<typeof statSync>
    try {
      st = statSync(file)
    } catch {
      return
    }
    if (this.inventoryUpdated && st.mtimeMs <= this.inventoryUpdated + 500 && st.size === this.inventoryBytes) return
    let text: string
    try {
      text = await readTextFile(file, "utf8")
    } catch {
      return
    }
    if (stale()) return
    const torn = text.length > 0 && !text.endsWith("\n") && !text.endsWith("\r")
    if (torn && st.size !== this.invTornSize) {
      this.invTornSize = st.size
      this.scheduleInventory()
      return
    }
    let parsed: ReturnType<typeof parseInventory>
    try {
      parsed = await parseInventoryAsync(text, st.mtimeMs)
    } catch {
      return
    }
    if (stale()) return
    const incomplete = parsed.items.length === 0 && this.inventoryItems.length > 0 && !/\t[^\t]+\t/.test(text)
    const shrunk = this.inventoryItems.length >= 10 && parsed.items.length < this.inventoryItems.length / 2 && torn
    if (incomplete || shrunk) return
    this.invTornSize = -1
    this.inventoryBytes = st.size
    this.inventoryItems = parsed.items
    this.inventoryUpdated = st.mtimeMs
    this.inventoryText = text
    await this.rebuildGearAsync()
    if (stale()) return
    this.noteReady()
    this.publish()
  }

  private queueRead(kind: "reset" | "live" | "tail") {
    const rank = { tail: 0, live: 1, reset: 2 }
    if (!this.readQueued || rank[kind] >= rank[this.readQueued]) this.readQueued = kind
  }

  /** New lines alert once the bound log has loaded. A first read alerts only when it replaces a log that was already live. */
  private get alertsLive(): boolean {
    return this.alertsArmed && (!this.firstRead || this.firstRead.alert)
  }

  private async readFile(reset: boolean, alertOnReset = false) {
    if (this.closed) return
    if (this.readBusy) {
      this.queueRead(reset ? (alertOnReset ? "live" : "reset") : "tail")
      return
    }
    if (!this.logPath) {
      this.readBusy = false
      this.reading = false
      this.publish()
      return
    }
    if (reset) {
      this.offset = 0
      this.pendingLine = Buffer.alloc(0)
      this.skippingLine = false
      this.firstRead = { alert: alertOnReset && this.alertsArmed, historyFrom: 0 }
    }
    this.readBusy = true
    this.reading = reset
    this.readError = null
    if (this.reading) this.publish()
    const first = this.firstRead
    let done = false
    let delegated = false
    let aborted = false
    const gen = this.historyGen
    const readGen = this.reads.current
    try {
      const st = statSync(this.logPath)
      if (!st.isFile()) {
        this.readError = "The log path is not a file."
        return
      }
      const key = `${st.dev}:${st.ino}`
      if (this.logKey && key !== this.logKey) {
        this.logKey = ""
        delegated = true
        this.readBusy = false
        this.reading = false
        this.bindLog(true)
        await this.readFile(true, this.alertsLive)
        return
      }
      this.logKey = key
      this.fileIsLive = Date.now() - st.mtimeMs < 120_000
      let start = this.offset
      if (st.size < start) {
        this.logKey = ""
        delegated = true
        this.readBusy = false
        this.reading = false
        this.bindLog(true)
        await this.readFile(true, this.alertsLive)
        return
      }
      if (start === 0 && this.pendingLine.length === 0 && st.size > this.maxRead) {
        const cut = st.size - this.maxRead
        const aligned = await alignLogCut(this.logPath, cut)
        start = aligned.start
        if (first) first.historyFrom = start
        this.pendingLine = Buffer.alloc(0)
        // The old cut skipped the first tail line and the history scan dropped the
        // same partial line, so an XP line already on that boundary never counted.
        // Start on the newline and read that line once, in the tail.
        this.skippingLine = aligned.partial
      }
      if (st.size <= start && this.pendingLine.length === 0) {
        this.offset = st.size
        this.wallAtLast = Date.now()
        this.monoAtLast = performance.now()
        done = true
        return
      }
      const bytesToRead = Math.max(0, st.size - start) + this.pendingLine.length
      const showReading = showsReadProgress(reset, bytesToRead)
      if (showReading !== this.reading) {
        this.reading = showReading
        if (showReading) this.publish()
      }
      const alerting = this.alertsLive
      const fh = await open(this.logPath, "r")
      try {
        let pos = start
        const end = st.size
        let count = 0
        while (pos < end) {
          if (this.closed || !this.reads.isCurrent(readGen)) {
            aborted = true
            break
          }
          const n = Math.min(2 * 1024 * 1024, end - pos)
          const buf = Buffer.allocUnsafe(n)
          const read = await fh.read(buf, 0, n, pos)
          if (!this.reads.isCurrent(readGen) || this.closed) {
            aborted = true
            break
          }
          if (!read.bytesRead) break
          pos += read.bytesRead
          const split = takeCompleteLines(this.pendingLine, buf.subarray(0, read.bytesRead), this.skippingLine)
          this.pendingLine = split.pending
          this.skippingLine = split.skipping
          // Moves with the lines, so a retry after a failed block does not read the earlier ones again.
          this.offset = pos
          for (const line of split.lines) {
            if (!this.reads.isCurrent(readGen) || this.closed) {
              aborted = true
              break
            }
            this.ingestLine(line, alerting, !reset && this.tailLoaded)
            count++
            if (count % 5000 === 0) {
              this.progress = Math.round((pos / end) * 100)
              await new Promise((resolve) => setImmediate(resolve))
              if (!this.reads.isCurrent(readGen) || this.closed) {
                aborted = true
                break
              }
              this.publish()
            }
          }
          if (aborted) break
        }
        if (aborted) return
        this.offset = pos
        done = true
      } finally {
        await fh.close()
      }
      this.wallAtLast = Date.now()
      this.monoAtLast = performance.now()
      this.settings.observed = this.book.all()
      this.saveSoon()
    } catch (err) {
      this.readError = err instanceof Error ? `Could not read the log. ${err.message}` : "Could not read the log."
    } finally {
      if (delegated || this.closed) {
        this.readBusy = false
        this.reading = false
        return
      }
      if (aborted || !this.reads.isCurrent(readGen)) {
        this.readBusy = false
        this.reading = false
        const queued = this.readQueued
        this.readQueued = null
        if (queued === "reset") void this.readFile(true, false)
        else if (queued === "live") void this.readFile(true, true)
        else if (queued === "tail") void this.readFile(false)
        return
      }
      if (done) this.tailLoaded = true
      this.readBusy = false
      this.reading = false
      this.progress = 100
      if (done) {
        this.alertsArmed = true
        this.firstRead = null
      }
      const queued = this.readQueued
      this.readQueued = null
      const historyFrom = done && first ? first.historyFrom : 0
      // Lines that arrived during this read queue a tail read. Older history still has to load.
      const willHistory = (!queued || queued === "tail") && historyFrom > 0 && gen === this.historyGen && this.settings.history !== "40mb"
      // Older history names the zone of the first lines, so a live read must not settle it while that loads.
      if (!willHistory && !this.historyLoading && !this.historyRetry && !this.firstRead) {
        this.progressionBook.sealLeading()
      }
      // Arm Session once, when the launch tail is in. Later live reads must not clear it.
      // Older history is absorbed into the whole-log tables and never enters this window.
      if (done && first && !this.liveProcArmed) {
        this.session.beginLiveProcWindow()
        this.liveProcArmed = true
      }
      this.spawns.reconcileCrawl(this.session.zone)
      // History can still hold a same-second twin. Migrating now would save the tail key alone.
      if (done && first && !willHistory) this.moveFightEdits(true)
      this.finishIdle()
      this.publish()
      if (queued === "reset") void this.readFile(true, false)
      else if (queued === "live") void this.readFile(true, true)
      else {
        if (willHistory) void this.runHistory(historyFrom, gen)
        if (queued === "tail") void this.readFile(false)
      }
    }
  }

  /** The poll calls this. Tries again soon at first, then less often, because a scan reads the whole older log. */
  private retryHistory() {
    const retry = this.historyRetry
    if (!retry || this.firstRead) return
    if (retry.wait > 0) retry.wait--
    else void this.runHistory(retry.from, this.historyGen, retry.tries)
  }

  private async runHistory(tailStart: number, gen: number, tries = 0) {
    if (this.closed || gen !== this.historyGen || !this.logPath || this.settings.history === "40mb") {
      if (!this.closed && gen === this.historyGen) {
        this.historyRetry = null
        this.historyError = null
        this.progressionBook.sealLeading()
      }
      return
    }
    this.historyRetry = null
    this.historyLoading = true
    this.historyProgress = 0
    this.publish()
    const session = new Session(this.character, this.mergedRules(), this.links, this.catalog.notProcs)
    session.setExaltCatalog(this.exaltCatalog)
    session.setSpellTypes(spellTypesFromJson(this.spells))
    session.setSpellbladeSpells(this.spellbladeSpells)
    session.useCompact()
    if (this.session.tracingOldFights) session.traceOldFights()
    const book = new DurationBook()
    const timers = this.makeTimers(book)
    const casts = new Map<string, number>()
    const older = new ProgressionBook(this.character)
    this.historyProgression = older
    const crawl = this.spawns.saved().crawl
    const spawns = this.makeSpawns({
      timers: [],
      cleared: [],
      crawl: crawl ? {
        hold: crawl.hold.on && !crawl.hold.auto ? crawl.hold : { on: false, armed: false, place: "", zone: "", activatedAt: 0, startT: 0, restored: false, auto: false, noSuffix: false },
        windows: crawl.windows,
        records: [],
        suppressAuto: false,
        suppressZone: "",
        pending: null,
        invite: null,
        raid: null,
        suppressRaid: false,
        countedThrough: 0,
        countedSeq: 0,
        suppressAt: 0,
        raidWindows: []
      } : crawl
    })
    this.historySpawns = spawns
    const deaths = new DeathRecorder(this.character, this.links.fades)
    this.historyDeaths = deaths
    const tells = new TellBook()
    this.historyTells = tells
    const farm = new FarmMeter()
    this.historyFarm = farm
    let scanned = false
    let absorbed = false
    try {
      await scanLogPrefix({
        file: this.logPath,
        end: tailStart,
        cancelled: () => gen !== this.historyGen,
        onProgress: (pct) => {
          if (gen !== this.historyGen) return
          this.historyProgress = pct
          this.publish()
        },
        onLine: (line) => {
          if (gen !== this.historyGen) return
          this.ingestHistoryLine(session, timers, casts, line)
        }
      })
      if (gen !== this.historyGen) return
      scanned = true
      this.session.absorbHistory(session.exportHistory())
      this.moveFightEdits(true)
      this.spawns.absorb(spawns)
      this.spawns.reconcileCrawl(this.session.zone)
      this.deaths.absorb(deaths)
      this.tells.absorb(tells)
      this.farm.absorb(farm)
      this.progressionBook.absorb(older, this.progressionBook.continuousWith(older))
      absorbed = true
      const previousClaim = this.book.claimLegacy
      this.book.claimLegacy = true
      try {
        for (const row of book.all()) {
          for (let i = 0; i < row.samples.length; i++) {
            this.book.add(row.base, row.rank, row.samples[i], row.ids?.[i])
          }
        }
      } finally {
        this.book.claimLegacy = previousClaim
      }
      for (const [key, count] of casts) this.castCounts.set(key, (this.castCounts.get(key) || 0) + count)
      this.settings.observed = this.book.all()
      this.saveSoon()
      this.historyProgress = 100
      this.historyError = null
    } catch (err) {
      if (gen === this.historyGen) {
        // A failed scan only filled the books above, so it can run again. Once they are being added, it cannot.
        if (!scanned) this.historyRetry = { from: tailStart, tries: tries + 1, wait: Math.min(HISTORY_RETRY_MAX_POLLS, 2 ** tries - 1) }
        this.historyProgress = 0
        this.historyError = err instanceof Error ? `Older history could not be read. ${err.message}` : "Older history could not be read."
      }
    } finally {
      this.historyProgression = releaseHistoryBook(this.historyProgression, older)
      if (!absorbed && !this.historyRetry && gen === this.historyGen) this.progressionBook.sealLeading()
      if (this.historySpawns === spawns) this.historySpawns = null
      if (this.historyDeaths === deaths) this.historyDeaths = null
      if (this.historyTells === tells) this.historyTells = null
      if (this.historyFarm === farm) this.historyFarm = null
      if (gen === this.historyGen) {
        this.historyLoading = false
        this.finishHistory()
        this.publish()
      }
    }
  }

  private ingestHistoryLine(session: Session, timers: BuffTimerBook, casts: Map<string, number>, line: string) {
    const trimmed = line.replace(/\r$/, "")
    if (!trimmed) return
    const cutoff = historyCutoff(this.settings.history, this.lastT)
    const t = stampTime(trimmed)
    if (cutoff && t && t < cutoff) return
    const ev = parseLine(trimmed)
    this.historyDeaths?.note(ev, stripStamp(trimmed), t, session.zone ? zoneLabel(session.zone) : "")
    this.historyTells?.note(ev)
    if (!ev) {
      const body = stripStamp(trimmed)
      if (t && !isChatBody(body)) session.noteStamp(t)
      timers.onFadeLine(body, t)
      timers.onLandLine(body, t)
      const stamp = stampText(trimmed)
      if (t && stamp) this.historyProgression?.touch(t, stamp)
      return
    }
    session.apply(ev)
    if (this.historySpawns) {
      this.historySpawns.setLogReplay(true)
      this.noteSpawn(this.historySpawns, session, ev, false)
    }
    this.historyProgression?.note(ev)
    if (this.historyFarm) this.noteFarm(this.historyFarm, session, ev)
    this.feedHistory(session, timers, casts, ev)
  }

  private feedHistory(session: Session, timers: BuffTimerBook, casts: Map<string, number>, ev: NonNullable<ReturnType<typeof parseLine>>) {
    const seen = interpretEvent(ev, this.links, session.buffRanks)
    if (seen.kind === "proc-fire") return
    if (seen.kind === "cast") {
      if (!youName(seen.source, this.character)) return
      const ranked = splitRank(seen.spell)
      const key = spellKey(ranked.base)
      casts.set(key, (casts.get(key) || 0) + 1)
      if (this.buffKeys.has(key)) timers.onCast(ranked, seen.t)
      return
    }
    if (seen.kind === "worn") {
      timers.onWorn(seen.base, seen.target, seen.t)
      return
    }
    if (seen.kind === "activate" && /quick buff/i.test(seen.name)) {
      timers.onQuickBuff(seen.t)
      return
    }
    if (seen.kind === "buff-blocked" || seen.kind === "buff-overwritten") {
      timers.onBlockedOrOverwritten(seen.spell, seen.target)
    }
  }

  private finishHistory() {
    const wait = this.historyWait.splice(0)
    for (const fn of wait) fn()
  }

  private ingestLine(line: string, alert = false, live = false) {
    const trimmed = line.replace(/\r$/, "")
    if (!trimmed) return
    const previousClaim = this.book.claimLegacy
    // A reset or first read walks lines that may already be in the saved book.
    this.book.claimLegacy = !live
    try {
      const ev = parseLine(trimmed)
      this.deaths.note(ev, stripStamp(trimmed), ev?.t || stampTime(trimmed), this.session.zone ? zoneLabel(this.session.zone) : "")
      this.tells.note(ev, live)
      if (!ev) {
        const body = stripStamp(trimmed)
        const t = stampTime(trimmed) || this.lastT
        const chat = isChatBody(body)
        if (t) {
          this.lastT = t
          if (!chat) this.session.noteStamp(t)
          const stamp = stampText(trimmed)
          if (stamp) this.progressionBook.touch(t, stamp)
        }
        this.timers.onFadeLine(body, t)
        this.timers.onLandLine(body, t)
        const broke = this.debuffs.note(null, body, t)
        this.onBerserkLine(body, t)
        if (!chat && /^(?:--)?You have looted |^You have gained |^You receive |^You give |^You gave /.test(body)) this.pushRecent(trimmed)
        if (!chat && parseFactionLine(body, this.raceList) && this.factionLines.length < 50000) this.factionLines.push(body)
        if (alert) this.considerAlert(body, null, broke)
        return
      }
      if (ev.t) this.lastT = ev.t
      if (ev.kind === "zone") this.berserk = null
      this.acceptingCharm = alert && (ev.kind === "charmBreak" || (ev.kind === "worn" && Boolean(charmBreakFromWorn(ev.spell, ev.target))))
      this.session.apply(ev)
      this.progressionBook.note(ev)
      this.noteFarm(this.farm, this.session, ev)
      this.acceptingCharm = false
      this.noteSpawn(this.spawns, this.session, ev, alert)
      const broke = this.debuffs.note(interpretEvent(ev, this.links, this.session.buffRanks), ev.raw, this.lastT)
      this.feed(ev)
      if (ev.kind === "loot") this.pushRecent(ev.raw)
      if (alert && ev.kind !== "charmBreak") this.considerAlert(stripStamp(trimmed), ev, broke)
    } finally {
      this.book.claimLegacy = previousClaim
    }
  }

  private noteFarm(farm: FarmMeter, session: Session, ev: NonNullable<ReturnType<typeof parseLine>>) {
    farm.note(ev, {
      kill: ev.kind === "death" && session.creditsKill(ev.killer, ev.victim),
      self: ev.kind === "who" && youName(ev.name, this.character)
    })
  }

  private noteSpawn(spawns: SpawnTracker, session: Session, ev: NonNullable<ReturnType<typeof parseLine>>, live = false) {
    spawns.note(ev, {
      zone: session.zone,
      credited: ev.kind === "death" && session.creditsKill(ev.killer, ev.victim),
      character: this.character,
      live
    })
  }

  private feed(ev: ReturnType<typeof parseLine>) {
    if (!ev) return
    const seen = interpretEvent(ev, this.links, this.session.buffRanks)
    if (seen.kind === "proc-fire") return
    if (seen.kind === "cast") {
      if (!youName(seen.source, this.character)) return
      this.noteCast(seen.spell, seen.t)
      const ranked = splitRank(seen.spell)
      const key = spellKey(ranked.base)
      this.castCounts.set(key, (this.castCounts.get(key) || 0) + 1)
      if (this.buffKeys.has(spellKey(ranked.base))) this.timers.onCast(ranked, seen.t)
      return
    }
    if (seen.kind === "worn") {
      const learned = this.timers.onWorn(seen.base, seen.target, seen.t)
      if (learned) this.settingsDirty = true
      return
    }
    if (seen.kind === "activate" && /quick buff/i.test(seen.name)) {
      this.timers.onQuickBuff(seen.t)
      return
    }
    if (seen.kind === "buff-blocked" || seen.kind === "buff-overwritten") {
      this.timers.onBlockedOrOverwritten(seen.spell, seen.target)
    }
  }

  private noteCast(name: string, t: number) {
    this.recentCasts.push({ name, t })
    const cutoff = t - 8000
    if (this.recentCasts.length > 24) this.recentCasts = this.recentCasts.filter((row) => row.t >= cutoff)
  }

  private onBerserkLine(body: string, t: number) {
    if (/^You are no longer berserk\.$/i.test(body) || /^You go(?:es)? into a berserker frenzy/i.test(body)) {
      this.berserk = null
      return
    }
    if (body !== "You go berserk.") return
    const recent = this.recentCasts.filter((row) => t - row.t <= 8000).map((row) => row.name)
    const call = classifyBerserk(this.activeClasses().filter((name) => name.length > 0), recent)
    if (call === "innate") this.berserk = "innate"
    else if (call !== "skip") this.timers.onLand(call.spell, t)
  }

  private pushRecent(line: string) {
    this.recentLines.push(line)
    this.recentStamp += 1
    if (this.recentLines.length > 400) this.recentLines.splice(0, this.recentLines.length - 400)
  }

  private armWatch() {
    this.watcher?.close()
    this.watcher = null
    if (this.watchTimer) {
      clearTimeout(this.watchTimer)
      this.watchTimer = null
    }
    if (!this.logPath) return
    try {
      this.watcher = watch(this.logPath, () => this.scheduleWatchRead())
      this.watcher.unref()
    } catch {
      this.watcher = null
    }
  }

  /** EverQuest appends many small writes. One read per burst is enough. */
  private scheduleWatchRead() {
    if (this.closed || this.watchTimer) return
    this.watchTimer = setTimeout(() => {
      this.watchTimer = null
      void this.readFile(false)
    }, WATCH_DEBOUNCE_MS)
    this.watchTimer.unref()
  }

  private kickPoll() {
    this.armWatch()
    this.pollTimer = setInterval(() => {
      if (this.closed) return
      this.warnDebuffs()
      this.warnSpawns()
      if (!this.logPath && this.settings.logPath && existsSync(this.settings.logPath)) {
        this.bindLog(true)
        void this.readFile(true)
        return
      }
      if (this.settings.followNewest && !this.opts.logPath) {
        // Snapshots read the same list, so the folder is scanned once per LOG_SCAN_MS between them.
        const newest = listLogFiles(this.settings.logDir, { maxAge: this.logDirDirty ? 0 : LOG_SCAN_MS })[0]
        this.logDirDirty = false
        if (newest && newest.path !== this.logPath) {
          this.settings.logPath = newest.path
          this.bindLog(true)
          void this.readFile(true)
          return
        }
      }
      if (this.logPath && !existsSync(this.logPath)) {
        if (!this.readError) {
          this.readError = "The log file is missing. Lorekeeper will read it when it comes back."
          this.publish()
        }
      }
      const invDirs = new Set<string>()
      if (this.logPath) {
        invDirs.add(path.dirname(this.logPath))
        invDirs.add(path.dirname(path.dirname(this.logPath)))
      }
      if (!this.inventoryPath || !existsSync(this.inventoryPath)) {
        if (this.findInventory([...invDirs])) {
          this.loadSideFiles()
          this.publish()
        }
      } else {
        try {
          const st = statSync(this.inventoryPath)
          if (this.inventoryUpdated && (st.mtimeMs > this.inventoryUpdated + 500 || st.size !== this.inventoryBytes)) {
            this.scheduleInventory()
          }
        } catch {
          // The export can disappear between polls.
        }
      }
      if (!this.readBusy && this.logPath && existsSync(this.logPath)) {
        const st = statSync(this.logPath)
        const key = `${st.dev}:${st.ino}`
        if (this.logKey && key !== this.logKey) void this.readFile(false)
        else if (this.firstRead || st.size > this.offset) void this.readFile(false)
        else if (st.size < this.offset) {
          this.bindLog(true)
          void this.readFile(true, this.alertsLive)
        } else if (this.fileIsLive || this.spawns.ticking(this.wallClock())) this.publish(true)
        this.retryHistory()
      }
    }, 1000)
    this.pollTimer.unref()
  }

  /** A timer runs out between log lines, so the poll watches it. */
  private warnDebuffs() {
    if (!this.alertsArmed || this.firstRead || !this.fileIsLive || this.readBusy) return
    for (const notice of this.debuffs.due(this.clock(), this.settings.buffWarnSec)) {
      this.considerAlert(`${notice.spell} on ${notice.target} is wearing off.`, null, notice)
    }
  }

  /** A camp can go quiet for an hour, so spawn timers run on the PC clock, which also stamps the log. */
  private wallClock(): number {
    return Math.max(this.lastT, Date.now())
  }

  /** Crawl expiry follows the log while it is being read, and the PC clock after that. */
  private spawnClock(): number {
    if (this.reading || this.firstRead != null || this.historyLoading || this.readBusy) return this.lastT || this.wallClock()
    return this.wallClock()
  }

  private spawnView() {
    this.spawns.setLogReplay(this.reading || this.firstRead != null || this.historyLoading || this.readBusy)
    return this.spawns.view(this.wallClock())
  }

  private warnSpawns() {
    if (!this.alertsArmed || this.firstRead || this.readBusy || this.historyLoading) return
    for (const notice of this.spawns.due(this.spawnClock())) {
      this.considerAlert(`${notice.mob} can respawn soon.`, null, null, notice)
    }
  }

  private clock(): number {
    if (!this.lastT) return Date.now()
    if (this.fileIsLive && performance.now() - this.monoAtLast < 120_000) return this.lastT + (performance.now() - this.monoAtLast)
    return this.lastT
  }

  private levelUsed(): number {
    if (this.settings.levelOverride) return this.settings.levelOverride
    if (this.session.level) return Math.min(55, this.session.level)
    return 55
  }

  private ownedMap(): Map<string, number> {
    const map = new Map<string, number>()
    const put = (key: string, rank: number) => {
      if (rank > (map.get(key) ?? 0)) map.set(key, rank)
    }
    for (const [key, rank] of this.session.buffRanks) put(key, rank)
    for (const [key, rank] of this.timers.seenRanks) put(key, rank)
    return map
  }

  private classEvidence(): { name: string; weight: number }[] {
    const evidence: { name: string; weight: number }[] = []
    for (const [name, weight] of this.castCounts) evidence.push({ name, weight })
    for (const name of this.spellbookNames) {
      if (!this.castCounts.has(name)) evidence.push({ name, weight: 1 })
    }
    return evidence
  }

  private activeClasses(): [string, string, string] {
    if (this.settings.classSource === "manual") return this.settings.classes
    const found = resolveClasses({
      source: "auto",
      manual: [...this.settings.classes],
      who: this.session.whoClasses,
      owners: this.spellOwners,
      evidence: this.classEvidence()
    })
    if (!found.length) return this.settings.classes
    return [found[0] || "", found[1] || "", found[2] || ""]
  }

  private detectedClassList(): string[] {
    const who = this.session.whoClasses
    return detectClasses(this.spellOwners, this.classEvidence(), who.length ? who : null)
  }

  private leveling(): Snapshot["leveling"] {
    const key = this.levelingKey()
    if (this.levelCache?.key === key) return this.levelCache.value
    const value = this.computeLeveling()
    this.levelCache = { key, value }
    return value
  }

  private levelingKey(): string {
    let owned = 2166136261
    for (const [name, rank] of this.ownedMap()) owned = Math.imul(owned ^ rank, 16777619) ^ mixSig(owned, name)
    let books = 2166136261
    for (const name of this.spellbookNames) books = mixSig(books, name)
    return [
      String(this.levelUsed()),
      this.activeClasses().join("|"),
      this.settings.loadoutMode,
      this.settings.groupRecipient,
      this.settings.keepScribed,
      this.session.reincarnated ? "1" : "0",
      String(this.book.revision),
      String(this.guidesStamp),
      String(owned >>> 0),
      String(books >>> 0)
    ].join("\u0001")
  }

  private computeLeveling(): Snapshot["leveling"] {
    const level = this.levelUsed()
    const classes = this.activeClasses().filter((name) => name.length > 0)
    const owned = this.ownedMap()
    const strikes = new Map(this.ranks.roguePoisons.map((row) => [row.poison.toLowerCase(), row.strikes]))
    const melee = classes
      .map((name) => meleeSummary(this.spells, name, level, strikes))
      .filter((row): row is NonNullable<typeof row> => Boolean(row))
    const missing = classes.filter((name) => !this.spells.classes[name])
    const recipientName = classes.includes(this.settings.groupRecipient) ? this.settings.groupRecipient : classes[0] || this.settings.groupRecipient
    const recipient = this.settings.loadoutMode === "single" ? null : recipientName
    const buffs = allBuffs(this.spells)
    const loadout = recipientLoadout(buffs, [...classes], level, recipient, {
      owned,
      catalog: this.ranks,
      durations: this.book
    })
    const soonLevel = Math.min(55, level + 5)
    const soon = soonLevel > level
      ? recipientLoadout(buffs, [...classes], soonLevel, recipient, { owned, catalog: this.ranks, durations: this.book })
      : loadout
    const nowNames = new Set(loadout.recommended.map((buff) => buff.name))
    const upgrades = soon.recommended.filter((buff) => !nowNames.has(buff.name) && buff.level > level)
    const emptyBuffs = loadout.recommended.length + loadout.stackingUnknown.length + loadout.shortDuration.length + loadout.healOverTime.length + loadout.petBuffs.length === 0
    const current: SpellView[] = []
    const upcoming: SpellView[] = []
    for (const className of classes) {
      if (missing.includes(className)) continue
      for (const spell of spellsWithinCap(this.spells, className, Math.min(55, level + 5))) {
        const row = this.spellView(spell.name, className, spell.level, spell.type || "", spell.duration || null, spell.is_buff, owned)
        if (spell.level <= level) current.push(row)
        else upcoming.push(row)
      }
    }
    return {
      pending: this.spells.classes_pending || [],
      included: this.spells.classes_included || [],
      credit: LOADOUT_CREDIT,
      missing,
      current,
      upcoming,
      loadout,
      upgrades,
      rankNote: "Ranks run from 0 to 11. The wiki still says 10. The 8 Dec 2026 Kunark notes added rank 11, reached with motes and fragments of potential. A duration marked “Estimated from rank formula” is unverified. Your own fades replace it, and for buffs even a thin sample beats that formula. A lower rank does not overwrite a higher one. Procs from a combat buff fire at floor(buff rank / 2).",
      melee,
      emptyBuffs,
      gaps: [
        "Hammer of Souls has no wiki page, so it is missing from the cleric list.",
        "Spell IDs are published only through level 50. Lorekeeper matches spells by name.",
        "Buffs the wiki does not list on Buff Lines stay stacking unknown. They are not guessed.",
        "Disc and poison durations are not observable in the log, so they are not timed."
      ]
    }
  }

  private spellView(name: string, className: string, level: number, type: string, duration: string | null, isBuff: boolean, owned: Map<string, number>): SpellView {
    const rank = owned.get(spellKey(name)) ?? null
    const higher = rank != null && rank < this.ranks.maxRank ? `Higher ranks exist, through ${formatRanked(name, this.ranks.maxRank).split(" ").pop()}.` : ""
    const answer = isBuff ? this.book.resolve(name, rank, wikiSecondsFor(this.spells, name), this.ranks) : null
    const drop = rank ? Math.floor(rank / 2) : 0
    return {
      name,
      className,
      level,
      type,
      yourRank: rank,
      rankLabel: rank ? formatRanked(name, rank) : null,
      higher,
      usableFrom: drop > 0 ? `At this rank the required level is ${Math.max(1, level - drop)}.` : null,
      duration,
      durationDetail: answer && answer.seconds != null ? `${answer.seconds}s · ${answer.detail}` : null,
      scribed: this.scribed(name)
    }
  }

  private scribed(name: string): boolean | null {
    if (this.spellbookNames.size) return this.spellbookNames.has(spellKey(name))
    if (this.session.reincarnated && this.settings.keepScribed === "rescribed") return false
    return null
  }

  private fightSummaries() {
    const rev = this.session.revision
    if (this.summaryCache?.rev === rev) return this.summaryCache.value
    const value = this.session.fightSummaries()
    this.summaryCache = { rev, value }
    return value
  }

  /** Point edits saved by an old version at the fights that replaced theirs. Runs once per part of the log. */
  private moveFightEdits(whole: boolean) {
    let edits = this.settings.fightEdits
    if (this.session.tracingOldFights) {
      edits = moveOldEdits(edits, this.session.tracedFights(), this.fightSummaries())
      if (whole) this.session.endOldFights()
    }
    const fights = this.fightSummaries()
    edits = migrateFightKeys(edits, fights)
    if (edits !== this.settings.fightEdits) {
      this.settings.fightEdits = readFightEdits(edits)
      this.saveSoon()
    }
    this.comparePick = { a: migrateFightPick(this.comparePick.a, fights), b: migrateFightPick(this.comparePick.b, fights) }
    this.bowPick = { a: migrateFightPick(this.bowPick.a, fights), b: migrateFightPick(this.bowPick.b, fights) }
  }

  private fightRows() {
    const rev = this.session.revision
    const edits = this.settings.fightEdits
    if (this.rowCache?.rev === rev && this.rowCache.edits === edits) return this.rowCache.value
    const all = this.fightSummaries()
    const value = { rows: applyFightEdits(all, edits), hidden: hiddenFights(all, edits) }
    this.rowCache = { rev, edits, value }
    return value
  }

  private pickRows(ids: readonly number[]): FightRow[] {
    const wanted = new Set((Array.isArray(ids) ? ids : []).map((id) => this.session.resolveId(Number(id))))
    return this.fightRows().rows.filter((row) => wanted.has(row.id))
  }

  /** The whole log over combat time only. Deleted fights come out of the totals and the clock. */
  private activeCombat(session: Detail, summaries: ReturnType<Session["fightSummaries"]>, hidden: ReturnType<typeof hiddenFights>): Detail {
    const gone = new Set(hidden.map((fight) => fight.id))
    const whole = gone.size ? this.rememberDetail(`without:${[...gone].join(",")}`, () => this.session.sessionWithout([...gone])) : session
    const duration = summaries.filter((fight) => combatFight(fight) && !gone.has(fight.id)).reduce((sum, fight) => sum + fight.duration, this.session.droppedFightMs)
    return { ...whole, dps: duration > 0 ? whole.damage / (duration / 1000) : 0, duration, label: "Active combat" }
  }

  /** Parses with arrows in them. Unlike Compare, a fight where every arrow missed counts too. */
  private bowState(rows: FightRow[], active: Detail): CompareState {
    if (!active.bow) return { a: null, b: null, options: [], sideA: null, sideB: null }
    const shot = rows.filter((row) => listedFight(row) || (row.arrows > 0 && row.duration >= 3000))
    const state = this.compareState(shot, active, this.bowPick, true)
    return { ...state, options: state.options.filter((row) => row.arrows || row.id === state.a || row.id === state.b) }
  }

  private compareState(listed: FightRow[], active: Detail, picks: { a: string | null; b: string | null }, bows = false): CompareState {
    const a = migrateFightPick(picks.a, listed)
    const b = migrateFightPick(picks.b, listed)
    const recent = (bows ? listed.filter((row) => row.arrows) : listed).slice(-40).reverse()
    const arrows = (n: number) => (bows ? { arrows: n } : {})
    const plays = playSessions(listed, PLAY_GAP_MS).slice(0, 12)
    const options: CompareOption[] = [
      { id: "session", label: "Active combat, whole log", group: "whole", ...arrows(active.bow ? active.bow.hits + active.bow.misses : 0) },
      ...plays.map((play) => ({ id: `play:${play.start}`, label: `${stamp(play.start)}, ${play.rows.length} ${play.rows.length === 1 ? "fight" : "fights"}`, group: "play" as const, ...arrows(play.rows.reduce((sum, row) => sum + row.arrows, 0)) })),
      ...recent.map((fight) => ({ id: `fight:${fight.key}`, label: `${fight.named || fight.label}, ${stamp(fight.start).slice(11)}, ${Math.round(fight.dps).toLocaleString("en-US")} DPS`, group: "fight" as const, ...arrows(fight.arrows) }))
    ]
    const side = (pick: string | null): ParseStats | null => {
      if (!pick) return null
      if (pick === "session") return parseStats(pick, "Active combat, whole log", active)
      const play = pick.startsWith("play:") ? plays.find((row) => `play:${row.start}` === pick) : null
      if (play) return parseStats(pick, `Play session ${stamp(play.start)}`, this.joinedDetail(play.rows.flatMap((row) => row.parts), "Play session", true))
      const fight = listed.find((row) => `fight:${row.key}` === pick)
      if (!fight) return null
      return parseStats(pick, `${fight.named || fight.label}, ${stamp(fight.start)}`, this.joinedDetail(fight.parts, fight.label, true))
    }
    // A pick that is older than the short list still needs a row in the menu.
    for (const pick of [a, b]) {
      if (!pick || options.some((row) => row.id === pick)) continue
      const fight = listed.find((row) => `fight:${row.key}` === pick)
      if (fight) options.push({ id: pick, label: `${fight.named || fight.label}, ${stamp(fight.start)}`, group: "fight", ...arrows(fight.arrows) })
    }
    const sideA = side(a)
    const sideB = side(b)
    return { a: sideA ? a : null, b: sideB ? b : null, options, sideA, sideB }
  }

  private joinedDetail(ids: number[], label: string, lean: boolean): Detail {
    const key = `${lean ? "lean" : "full"}:${label}:${ids.join(",")}`
    return this.rememberDetail(key, () => this.session.detailOf(ids, label, lean))
  }

  /** The fight the proc window is looking at, matching snapshot selection. */
  private procWindowFightId(): number | null {
    const { rows } = this.fightRows()
    const listed = rows.filter(listedFight)
    const openId = this.session.openFightId()
    const open = openId == null ? null : listed.find((fight) => fight.parts.includes(openId))?.id ?? null
    if (typeof this.pin === "number") this.pin = this.session.resolveId(this.pin)
    if (this.pin === "session") return null
    if (typeof this.pin === "number" && listed.some((fight) => fight.id === this.pin)) return this.pin
    if (this.fileIsLive && open != null) return open
    return listed.length ? listed[listed.length - 1].id : null
  }

  private cachedProcWindow(fightId: number | "session"): Snapshot["procWindow"] {
    const rev = this.session.revision
    const hit = this.procWindowCache
    // Joining or deleting fights changes the edits, not the revision.
    const edits = this.settings.fightEdits
    if (hit && hit.rev === rev && hit.edits === edits && hit.fight === fightId) return hit.value
    const { hidden } = this.fightRows()
    const value = this.session.procWindow(fightId, this.fightParts(fightId), hidden.map((fight) => fight.id))
    this.procWindowCache = { rev, edits, fight: fightId, value }
    return value
  }

  /** The fights a combined row stands for. One id for any other fight. */
  private fightParts(id: number | "session" | null): number[] {
    return typeof id === "number" ? this.fightRows().rows.find((fight) => fight.id === id)?.parts ?? [] : []
  }

  private cachedDetail(id: number | "session" | "zone") {
    const row = typeof id === "number" ? this.fightRows().rows.find((fight) => fight.id === id && fight.parts.length > 1) : null
    if (row) return this.joinedDetail(row.parts, row.label, false)
    return this.rememberDetail(String(id), () => this.session.detail(id))
  }

  private rememberDetail(key: string, make: () => Detail): Detail {
    const rev = this.session.revision
    const hit = this.detailCache.get(key)
    if (hit && hit.rev === rev) return hit.value
    const value = make()
    this.detailCache.set(key, { rev, value })
    if (this.detailCache.size > 16) {
      for (const [rowKey, row] of this.detailCache) {
        if (row.rev !== rev) this.detailCache.delete(rowKey)
      }
    }
    while (this.detailCache.size > 16) {
      const oldest = this.detailCache.keys().next().value
      if (oldest === undefined) break
      this.detailCache.delete(oldest)
    }
    return value
  }

  private clearDerived() {
    this.epicCache = null
    this.notedKey = ""
    this.exaltGear = null
    this.exaltCache = null
    this.levelCache = null
    this.questCache = null
    this.keyCache = null
    this.summaryCache = null
    this.rowCache = null
    this.detailCache.clear()
    this.lastSnap = null
    this.lootView = []
    this.lootViewRev = -1
    this.farmCache = null
    this.skyBoard = null
  }

  private armDirWatch() {
    this.dirWatcher?.close()
    this.dirWatcher = null
    const dir = this.settings.logDir
    if (!dir || !existsSync(dir)) return
    try {
      this.dirWatcher = watch(dir, (event) => {
        if (logWatchShouldInvalidate(event)) {
          invalidateLogList()
          this.logDirDirty = true
        }
      })
      this.dirWatcher.unref()
    } catch {
      this.dirWatcher = null
    }
  }

  private epics(): Snapshot["epics"] {
    const key = this.epicCacheKey()
    const cached = this.epicCache
    if (cached && cached.key === key) {
      if (cached.value.note === this.epicNote) return cached.value
      const value = { ...cached.value, note: this.epicNote }
      this.epicCache = { key, value }
      return value
    }
    // Ready notes stay on the active trio. They run only when this cache misses,
    // which is when inventory, loot, checks, hold-offs, classes, or scope changed.
    this.noteReady()
    const value = { credit: EPIC_CREDIT, note: this.epicNote, classes: this.epicGuides().map((guide) => this.guideView(guide)) }
    this.epicCache = { key, value }
    return value
  }

  private epicGuides(): EpicGuide[] {
    const seen = new Set<string>()
    const ordered: EpicGuide[] = []
    for (const className of this.activeClasses()) {
      if (!className || seen.has(className)) continue
      const guide = this.guides.find((row) => row.class === className)
      if (!guide) continue
      seen.add(className)
      ordered.push(guide)
    }
    if (this.epicScope !== "all") return ordered
    for (const guide of this.guides) {
      if (seen.has(guide.class)) continue
      seen.add(guide.class)
      ordered.push(guide)
    }
    return ordered
  }

  /**
   * `recentStamp` counts loot and log-hit lines only. Combat damage does not bump it,
   * so a fresh log hit rebuilds the guide without rebuilding on every swing.
   */
  private epicCacheKey(): string {
    const active = this.activeClasses().join("\u0001")
    return [
      this.epicScope,
      active,
      String(this.guidesStamp),
      String(this.inventoryUpdated ?? ""),
      epicBagSig(this.inventoryItems),
      lootBagSig(this.session.loot),
      flagBagSig(this.settings.epicDone),
      flagBagSig(this.settings.epicHoldOff),
      String(this.recentStamp)
    ].join("\u0002")
  }

  private keyViews(): Snapshot["kunarkKeys"] {
    const key = [
      String(this.guidesStamp),
      String(this.inventoryUpdated ?? ""),
      epicBagSig(this.inventoryItems),
      lootBagSig(this.session.loot),
      flagBagSig(this.settings.epicDone),
      flagBagSig(this.settings.epicHoldOff),
      String(this.recentStamp)
    ].join("\u0002")
    if (this.keyCache?.key === key) return this.keyCache.value
    const value = this.keyGuides.map((guide) => this.guideView(guide))
    this.keyCache = { key, value }
    return value
  }

  private guideView(guide: EpicGuide): Snapshot["epics"]["classes"][number] {
    const done = this.settings.epicDone[guide.class] || {}
      const steps = progressWithLoot(guide, this.inventoryItems, this.session.loot, done, this.settings.epicHoldOff[guide.class] || {}, this.recentLines, this.inventoryUpdated)
    return {
      className: guide.class,
      epicName: guide.epic_name,
      reward: guide.final_reward,
      unverified: steps.filter((row) => !row.step.verified).length,
      steps: steps.map((row) => ({
        n: row.step.n,
        title: row.step.title,
        npc: row.step.npc,
        zone: row.step.zone,
        instructions: row.step.instructions,
        verified: row.step.verified,
        ready: row.ready,
        done: row.done,
        logHits: row.logHits,
        items: row.items.map((item) => ({
          name: item.name,
          need: item.need,
          have: item.have,
          places: item.places,
          match: item.match,
          how: item.how,
          ambiguous: Boolean(item.ambiguous)
        })),
        optional: Boolean(row.step.optional),
        ambiguous: Boolean(row.step.ambiguous),
        notes: [...(row.step.notes ? [row.step.notes] : []), ...(row.step.ambiguity_notes || [])],
        bullets: row.step.bullets || [],
        sourceUrl: row.step.source_url,
        auto: Boolean(row.auto),
        autoReason: row.autoReason || null
      })),
      sourceUrl: guide.source_urls[0] || "",
      scrapedAt: guide.scraped_at || null,
      eqlNotes: guide.eql_notes || [],
      checklistNotes: guide.checklist_notes || []
    }
  }

  private readExaltGear() {
    const sig = `${this.inventoryUpdated ?? ""}:${epicBagSig(this.inventoryItems)}`
    if (this.exaltGear?.sig !== sig) this.exaltGear = { sig, gear: readGear(this.inventoryItems) }
    return this.exaltGear
  }

  private gearProcs(): GearProc[] {
    const { gear } = this.readExaltGear()
    const catalog = this.exaltCatalog
    const rates = this.procRateNotes
    const have = this.gearProcCache
    if (have?.gear === gear && have.catalog === catalog && have.rates === rates) return have.value
    const value = gearProcs(gear, catalog, rates)
    this.gearProcCache = { gear, catalog, rates, value }
    return value
  }

  private exaltPlan() {
    const { sig: gearSig, gear } = this.readExaltGear()
    const classes = this.activeClasses()
    const key = JSON.stringify({
      gearSig,
      classes,
      build: this.settings.exaltBuild,
      builds: this.settings.exaltBuilds,
      dismissed: this.settings.exaltDismissed,
      extras: this.settings.exaltExtras
    })
    if (this.exaltCache?.key === key) return this.exaltCache.value
    const build = this.settings.exaltBuilds.find((row) => row.name === this.settings.exaltBuild) || null
    const plan = planExaltations({
      catalog: this.exaltCatalog,
      items: this.inventoryItems,
      classes,
      build,
      dismissed: this.settings.exaltDismissed,
      extras: this.settings.exaltExtras,
      gear
    })
    plan.builds = this.settings.exaltBuilds.map((row) => row.name)
    this.exaltCache = { key, value: plan }
    return plan
  }

  private questBoard(): Snapshot["quests"] {
    const key = JSON.stringify({
      zone: this.session.zone ? zoneLabel(this.session.zone) : "",
      query: this.questQuery,
      progress: this.settings.questProgress,
      loot: lootBagSig(this.session.loot),
      items: epicBagSig(this.inventoryItems)
    })
    if (this.questCache?.key === key) return this.questCache.value
    const value = this.computeQuestBoard()
    this.questCache = { key, value }
    return value
  }

  private computeQuestBoard(): Snapshot["quests"] {
    const all = withKeyQuests(this.questRecords, this.keyGuides)
    const zone = this.session.zone ? zoneLabel(this.session.zone) : ""
    const trackedIds = new Set(this.settings.questProgress.pins)
    const tracked = questViews(all.filter((quest) => trackedIds.has(quest.id)), this.settings.questProgress, this.session.loot, this.inventoryItems)
    const zoneQuery = { ...this.questQuery, zone: "" }
    const currentFound = searchQuests(all.filter((quest) => questMatchesZone(quest, zone)), zoneQuery)
    const current = questViews(currentFound.slice(0, 40), this.settings.questProgress, this.session.loot, this.inventoryItems)
    const found = searchQuests(all, this.questQuery)
    return {
      credit: this.questCredit,
      zone,
      tracked,
      current,
      results: questViews(found.slice(0, 40), this.settings.questProgress, this.session.loot, this.inventoryItems),
      resultCount: found.length,
      query: {
        text: this.questQuery.text || "",
        zone: this.questQuery.zone || "",
        giver: this.questQuery.giver || "",
        item: this.questQuery.item || "",
        includeVelious: this.questQuery.includeVelious === true
      }
    }
  }

  private noteReady() {
    const key = this.epicCacheKey()
    if (key === this.notedKey) return
    this.notedKey = key
    for (const className of this.activeClasses()) {
      if (!className) continue
      const guide = this.guides.find((g) => g.class === className)
      if (!guide) continue
      const done = this.settings.epicDone[className] || {}
      for (const row of progressWithLoot(guide, this.inventoryItems, this.session.loot, done, this.settings.epicHoldOff[className] || {}, [], this.inventoryUpdated)) {
        const key = `${className}:${row.step.n}`
        if (row.ready && !row.done && !this.announced.has(key)) {
          this.announced.add(key)
          this.alerts.unshift(`All items for ${className} step ${row.step.n} are in hand: ${row.step.title}.`)
        }
      }
    }
    this.alerts = this.alerts.slice(0, 8)
  }

  private mergedRules(): ProcRule[] {
    const map = new Map<string, ProcRule>()
    for (const rule of this.catalog.rules) map.set(spellKey(rule.name), rule)
    for (const rule of this.settings.procRules) map.set(spellKey(rule.name), rule)
    return [...map.values()]
  }

  private publish(fast = false) {
    if (this.closed) return
    const delay = publishDelay(this.reading, this.session.openFightId() != null, fast)
    if (this.dirtyTimer) {
      if (delay >= this.dirtyDelay) return
      clearTimeout(this.dirtyTimer)
      this.dirtyTimer = null
    }
    this.dirtyDelay = delay
    this.dirtyTimer = setTimeout(() => {
      this.dirtyTimer = null
      this.dirtyDelay = 0
      this.onChange?.()
    }, delay)
    this.dirtyTimer.unref()
  }

  /** Stop timers and file watchers. Tests call this before deleting the temp directory. */
  close() {
    this.closed = true
    this.historyGen++
    this.stopCharmAlerts?.()
    this.stopCharmAlerts = null
    if (this.saveTimer) clearTimeout(this.saveTimer)
    this.saveTimer = null
    if (this.dirtyTimer) clearTimeout(this.dirtyTimer)
    this.dirtyTimer = null
    this.dirtyDelay = 0
    if (this.invTimer) clearTimeout(this.invTimer)
    this.invTimer = null
    if (this.pollTimer) clearInterval(this.pollTimer)
    this.pollTimer = null
    if (this.watchTimer) clearTimeout(this.watchTimer)
    this.watchTimer = null
    this.watcher?.close()
    this.watcher = null
    this.invWatch?.close()
    this.invWatch = null
    this.itemClient?.close()
    this.itemClient = null
    this.dirWatcher?.close()
    this.dirWatcher = null
    this.reads.bump()
    this.settingsDirty = false
  }

  private bindSessionLookups() {
    this.session.setExaltCatalog(this.exaltCatalog)
    this.session.setSpellTypes(spellTypesFromJson(this.spells))
    this.session.setSpellbladeSpells(this.spellbladeSpells)
  }

  private loadLaneData() {
    const dir = this.opts.dataDir
    try {
      this.exaltCatalog = catalogFromJson(JSON.parse(readFileSync(path.join(dir, "exaltations.json"), "utf8")))
    } catch {
      this.exaltCatalog = { effects: [], slots: [], credit: "", rules: [] }
    }
    this.equipHints = buildEquipIndex(this.exaltCatalog.effects)
    try {
      const quests = questsFromJson(JSON.parse(readFileSync(path.join(dir, "quests.json"), "utf8")))
      this.questRecords = quests.quests
      this.questCredit = quests.credit
    } catch {
      this.questRecords = []
    }
    try {
      const keys = JSON.parse(readFileSync(path.join(dir, "key_quests.json"), "utf8")) as EpicGuide[]
      this.keyGuides = Array.isArray(keys) ? keys : []
    } catch {
      this.keyGuides = []
    }
    try {
      const races = racesFromJson(JSON.parse(readFileSync(path.join(dir, "races.json"), "utf8")))
      this.raceList = races.races
      this.raceCredit = races.credit
    } catch {
      this.raceList = []
    }
    try {
      const raid = raidTargetsFromJson(JSON.parse(readFileSync(path.join(dir, "raid_targets.json"), "utf8")))
      this.raidTargets = raid.targets
      this.raidCredit = raid.credit
      this.raidNote = raid.note
      configureRaidNames(raid.targets.map((target) => target.logName))
    } catch {
      this.raidTargets = []
    }
    try {
      const sky = skyFileFromJson(JSON.parse(readFileSync(path.join(dir, "sky_tests.json"), "utf8")))
      this.skyRaw = sky.tests
      this.skyCredit = sky.credit
      this.skyNote = sky.note
    } catch {
      this.skyRaw = []
    }
    try {
      const json = JSON.parse(readFileSync(path.join(dir, "aa.json"), "utf8")) as unknown
      configureAaTemplates(aaTemplatesFromJson(json))
      const meta = aaMetaFromJson(json)
      this.aaCredit = meta.credit
      this.aaNotes = meta.notes
      this.aaListCount = meta.listCount
    } catch {
      configureAaTemplates([])
    }
  }

  private lootRows(): Snapshot["loot"] {
    if (this.lootViewRev === this.session.lootRevision && this.lootView.length === this.session.loot.length) return this.lootView
    this.lootView = this.session.loot.slice().reverse()
    this.lootViewRev = this.session.lootRevision
    return this.lootView
  }

  private farmSnapshot(): Snapshot["farm"] {
    const rev = this.farm.version
    if (this.farmCache?.rev === rev) return this.farmCache.value
    const value = this.farm.view()
    this.farmCache = { rev, value }
    return value
  }

  private skySnapshot(): Snapshot["sky"] {
    const tests = this.skyViews()
    if (this.skyBoard?.tests === tests && this.skyBoard.credit === this.skyCredit && this.skyBoard.note === this.skyNote) {
      return this.skyBoard
    }
    this.skyBoard = { credit: this.skyCredit, note: this.skyNote, tests }
    return this.skyBoard
  }

  private stampCatalog(logs: Snapshot["logs"]): string {
    return [
      this.levelCache?.key ?? "",
      this.epicCache?.key ?? "",
      this.questCache?.key ?? "",
      this.keyCache?.key ?? "",
      this.exaltCache?.key ?? "",
      this.skyCacheKey,
      String(this.inventoryRevision),
      String(this.guidesStamp),
      this.settings.theme,
      this.settings.history,
      String(this.patches.cards.length),
      this.patches.loading ? "1" : "0",
      String(this.settings.lastSeenPatchEpoch ?? ""),
      this.patches.error ?? "",
      String(this.settings.alertRules.length),
      this.shareCache?.key ?? "",
      String(this.settings.alertVolume),
      String(this.settings.buffWarnSec),
      this.settings.loadoutMode,
      this.settings.classSource,
      String(this.settings.overlayOpacity),
      this.settings.overlayLocked ? "1" : "0",
      JSON.stringify(this.settings.speech),
      JSON.stringify(this.settings.overlayLook),
      this.settings.followNewest ? "1" : "0",
      this.settings.minimizeToTray ? "1" : "0",
      this.settings.updateCheck ? "1" : "0",
      JSON.stringify(this.settings.raidMarks),
      JSON.stringify(this.settings.raidReset),
      JSON.stringify(this.settings.raceBook),
      JSON.stringify(this.settings.questProgress),
      JSON.stringify(this.settings.upgradeState),
      JSON.stringify(this.settings.exaltBuilds),
      this.settings.exaltBuild ?? "",
      this.alertDraft?.id ?? "",
      this.alertPreview ? "1" : "0",
      this.setupPreview ? "1" : "0",
      String(this.session.raidMentions.length),
      String(this.factionLines.length),
      String(this.session.aaMarks.length),
      String(this.session.levelMarks.length),
      this.settings.logPath ?? "",
      // Names only. Every log line moves a file's time, and that must not resend the catalog.
      logs.map((log) => log.path).sort().join("|"),
      Object.keys(this.settings.characters || {}).sort().join(",")
    ].join("\u0001")
  }

  private skyViews(): SkyTestView[] {
    const key = `${this.boundKey}:${this.inventoryUpdated ?? ""}:${this.inventoryItems.length}`
    if (key === this.skyCacheKey) return this.skyCache
    this.skyCacheKey = key
    this.skyCache = buildSkyViews(this.skyRaw, this.inventoryItems)
    return this.skyCache
  }

  async lookupItem(name: string): Promise<ItemNote> {
    const file = path.join(this.opts.dataDir, "item_uses.json")
    if (!this.itemClient) this.itemClient = new ItemClient(file)
    return this.itemClient.lookup(name)
  }

  /** Notices and cooldowns belong to the character they were raised for. */
  private clearCharacterAlerts() {
    this.alerts = []
    this.announced.clear()
    this.notedKey = ""
    this.epicNote = null
    this.alertCooldown.clear()
  }

  private swapCharacter(parsed: { character: string; server: string } | null) {
    if (!this.settings.characters) this.settings.characters = {}
    const nextKey = parsed ? characterKey(parsed.character, parsed.server) : ""
    if (this.boundKey && this.boundKey !== nextKey) this.settings.characters[this.boundKey] = this.captureCharacter()
    if (nextKey && nextKey !== this.boundKey) {
      const saved = this.settings.characters[nextKey]
      if (saved) this.applyCharacter(saved)
      else if (this.boundKey) this.applyCharacter(defaultCharacter())
      else this.settings.characters[nextKey] = this.captureCharacter()
    } else if (nextKey && nextKey === this.boundKey) {
      this.settings.characters[nextKey] = this.captureCharacter()
      this.settings.observed = this.settings.characters[nextKey].observed
      this.settings.spawnTimers = this.settings.characters[nextKey].spawnTimers
    }
    this.boundKey = nextKey
    this.skyCacheKey = ""
  }

  private captureCharacter(): CharacterState {
    return cloneCharacter({
      classes: this.settings.classes,
      classSource: this.settings.classSource,
      loadoutMode: this.settings.loadoutMode,
      groupRecipient: this.settings.groupRecipient,
      levelOverride: this.settings.levelOverride,
      keepScribed: this.settings.keepScribed,
      epicDone: this.settings.epicDone,
      epicHoldOff: this.settings.epicHoldOff,
      exaltBuilds: this.settings.exaltBuilds,
      exaltBuild: this.settings.exaltBuild,
      exaltDismissed: this.settings.exaltDismissed,
      exaltExtras: this.settings.exaltExtras,
      questProgress: this.settings.questProgress,
      raceBook: this.settings.raceBook,
      raidMarks: this.settings.raidMarks,
      fightEdits: this.settings.fightEdits,
      spawnTimers: this.spawns.saved(),
      upgradeState: this.settings.upgradeState,
      procRules: this.settings.procRules,
      observed: this.book.all()
    })
  }

  private applyCharacter(state: CharacterState) {
    const next = cloneCharacter(state)
    this.settings.classes = next.classes
    this.settings.classSource = next.classSource
    this.settings.loadoutMode = next.loadoutMode
    this.settings.groupRecipient = next.groupRecipient
    this.settings.levelOverride = next.levelOverride
    this.settings.keepScribed = next.keepScribed
    this.settings.epicDone = next.epicDone
    this.settings.epicHoldOff = next.epicHoldOff
    this.settings.exaltBuilds = next.exaltBuilds
    this.settings.exaltBuild = next.exaltBuild
    this.settings.exaltDismissed = next.exaltDismissed
    this.settings.exaltExtras = next.exaltExtras
    this.settings.questProgress = next.questProgress
    this.settings.raceBook = next.raceBook
    this.settings.raidMarks = next.raidMarks
    this.settings.fightEdits = next.fightEdits
    this.settings.spawnTimers = next.spawnTimers
    this.settings.upgradeState = next.upgradeState
    this.settings.procRules = next.procRules
    this.settings.observed = next.observed
  }

  private saveSoon() {
    if (this.closed) return
    const text = this.settingsText()
    if (text === this.lastSettingsText) {
      this.settingsDirty = false
      return
    }
    this.settingsDirty = true
    if (this.saveTimer) return
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null
      if (this.closed || !this.settingsDirty) return
      this.writeSettings()
    }, 800)
    this.saveTimer.unref()
  }

  private settingsText(): string {
    if (this.boundKey) this.settings.characters[this.boundKey] = this.captureCharacter()
    this.settings.observed = this.book.all()
    this.settings.overlays = this.overlays
    return JSON.stringify(this.settings, null, 2)
  }

  private writeSettings() {
    if (!this.settingsDirty || this.settingsLocked) return
    const text = this.settingsText()
    if (text === this.lastSettingsText) {
      this.settingsDirty = false
      return
    }
    const file = path.join(this.opts.userData, "settings.json")
    try {
      if (!this.settingsBackedUp) backupSettings(file)
      this.settingsBackedUp = true
      writeTextAtomic(file, text)
      this.lastSettingsText = text
      this.settingsDirty = false
    } catch {
      // Still dirty, so the next change or the exit flush tries again.
    }
  }

  private finishIdle() {
    const wait = this.idleWait.splice(0)
    for (const fn of wait) fn()
  }

  private considerAlert(body: string, ev: ReturnType<typeof parseLine>, debuff: DebuffNotice | null = null, spawn: SpawnNotice | null = null) {
    if (!body) return
    const now = Date.now()
    // A warning is not a log line, so custom line rules must not see it.
    const rules = spawn
      ? this.settings.alertRules.filter((rule) => rule.trigger.type === "spawnSoon")
      : debuff?.phase === "warn"
      ? this.settings.alertRules.filter((rule) => rule.trigger.type === "debuffWarn")
      : this.settings.alertRules
    const hidePrefs = this.tellHidePrefs()
    const spoken = ev?.kind === "tell"
      ? { partner: ev.direction === "out" ? ev.to : ev.from, from: ev.from, direction: ev.direction, message: ev.message }
      : (() => {
        const told = tellFromAlertBody(body)
        return told ? { partner: told.from, from: told.from, direction: "in" as const, message: told.message } : null
      })()
    const suppressTell = Boolean(spoken && shouldHideTell(spoken, hidePrefs, hiddenTellSenderSet(hidePrefs.hiddenTellSenders), knownPetSet(hidePrefs.knownPets)))
    const plays = evaluateAlerts(rules, {
      body,
      event: ev,
      fadedBuffs: this.links.fades.get(normalizeFade(body)) || [],
      knownBuffs: this.buffKeys,
      zoneKind: this.session.zone?.kind ?? null,
      now,
      lastFired: this.alertCooldown,
      masterVolume: this.settings.alertVolume,
      debuff,
      spawn,
      suppressTell
    })
    if (!plays.length) return
    for (const play of plays) this.alertCooldown.set(play.ruleId, now)
    this.alertRing.push(plays, now)
    this.publish(true)
  }

  private writeRule(input: AlertRule) {
    const rule = coerceRule(input)
    if (!rule) return
    const index = this.settings.alertRules.findIndex((row) => row.id === rule.id)
    if (index >= 0) this.settings.alertRules[index] = rule
    else this.settings.alertRules.push(rule)
    if (this.alertDraft?.id === rule.id) this.alertDraft = null
  }

  private importAlerts(text: string) {
    const decoded = decodeRules(text)
    if (!decoded.ok) {
      this.alertPreview = decoded
      return
    }
    this.settings.alertRules = applyRuleImport(this.settings.alertRules, decoded.rules)
    this.alertPreview = null
  }

  private async importSetup(text: string) {
    const decoded = decodeSetup(text)
    if (!decoded.ok) {
      this.setupPreview = decoded
      return
    }
    const next = applySetup(this.setupState(), decoded.state)
    this.settings.theme = next.theme
    this.settings.alertVolume = next.masterVolume
    this.settings.overlayLook = next.overlayLook
    this.settings.buffWarnSec = next.view.buffWarnSec
    this.settings.loadoutMode = next.view.loadoutMode
    this.settings.alertRules = next.rules
    this.settings.speech = next.speech
    const historyChanged = this.settings.history !== next.view.history
    this.settings.history = next.view.history
    this.setupPreview = null
    if (historyChanged) {
      this.bindLog(true)
      await this.readFile(true)
    }
  }

  private setupState(): SetupState {
    return {
      rules: this.settings.alertRules,
      masterVolume: this.settings.alertVolume,
      overlayLook: this.settings.overlayLook,
      theme: this.settings.theme,
      view: {
        buffWarnSec: this.settings.buffWarnSec,
        loadoutMode: this.settings.loadoutMode,
        history: this.settings.history
      },
      speech: this.settings.speech
    }
  }

  private alertSnapshot() {
    const shares = this.shares()
    return {
      alertRules: this.settings.alertRules,
      alertVolume: this.settings.alertVolume,
      speech: this.settings.speech,
      alertBuffs: this.buffChoices(),
      alertDraft: this.alertDraft,
      alertPreview: this.alertPreview,
      setupPreview: this.setupPreview,
      setShare: shares.setShare,
      setupShare: shares.setupShare,
      alertShares: shares.alertShares,
      alertTick: this.alertRing.latest ?? { id: this.alertRing.headId, plays: [] },
      alertQueue: this.alertRing.all(),
      overlayLook: this.settings.overlayLook
    }
  }

  private buffChoices(): string[] {
    if (this.buffChoiceCache) return this.buffChoiceCache
    const seen = new Set<string>()
    const names: string[] = []
    for (const name of this.buffNames) {
      const key = spellKey(name)
      if (seen.has(key)) continue
      seen.add(key)
      names.push(name)
    }
    names.sort((a, b) => a.localeCompare(b))
    this.buffChoiceCache = names
    return names
  }

  private shares() {
    const state = this.setupState()
    const key = JSON.stringify(state)
    if (this.shareCache?.key === key) return this.shareCache
    const alertShares: Record<string, string> = {}
    try {
      for (const rule of state.rules) alertShares[rule.id] = encodeRule(rule)
      const packed = {
        key,
        setShare: encodeRules(state.rules),
        setupShare: encodeSetup(state),
        alertShares
      }
      this.shareCache = packed
      return packed
    } catch {
      return { key, setShare: "", setupShare: "", alertShares }
    }
  }
}

/** A history scan that finishes after a newer one has started must not clear the newer book. */
export function releaseHistoryBook<T>(current: T | null, finished: T): T | null {
  return current === finished ? null : current
}

function youName(name: string, character: string): boolean {
  const n = name.toLowerCase()
  return n === "you" || n === "your" || n === character.toLowerCase()
}

function stripStamp(line: string): string {
  const m = line.match(/^\[([^\]]+)\]\s*(.*)$/)
  return m ? m[2] : line
}

function stampTime(line: string): number {
  const m = line.match(/^\[([A-Za-z]{3} [A-Za-z]{3}\s+\d{1,2} \d{2}:\d{2}:\d{2} \d{4})\]/)
  return m ? parseTimestamp(m[1]) : 0
}

function stampText(line: string): string {
  const m = line.match(/^\[([A-Za-z]{3} [A-Za-z]{3}\s+\d{1,2} \d{2}:\d{2}:\d{2} \d{4})\]/)
  return m ? m[1] : ""
}

function findSpellbooks(dir: string, character: string, server: string | null): string[] {
  if (!server || !existsSync(dir)) return []
  const prefix = `${character}_${server}-`.toLowerCase()
  try {
    return readdirSync(dir)
      .filter((name) => name.toLowerCase().startsWith(prefix) && name.toLowerCase().endsWith("-spellbook.txt"))
      .map((name) => path.join(dir, name))
  } catch {
    return []
  }
}

function inventoryPrompt(file: string | null, age: number | null): string | null {
  if (!file) return "No inventory export found. In game, run /outputfile inventory. Lorekeeper reads Char_server-Inventory.txt from the folder above Logs."
  if (age !== null && age > STALE_HOURS) return `This inventory export is ${age.toFixed(1)} hours old. Run /outputfile inventory when you want a fresh one.`
  return null
}

function normalizeClass(input: string): string | null {
  return classByCode(input)?.name || CLASSES.find((c) => c.name.toLowerCase() === input.toLowerCase())?.name || null
}

const SETTINGS_NOTICE = {
  ok: null,
  reset: "Your settings file was damaged, so Lorekeeper restored the defaults. The damaged file was saved as settings.json.broken.",
  restored: "Your settings file was damaged, so Lorekeeper went back to its last good copy, settings.json.bak. The damaged file was saved as settings.json.broken.",
  locked: "Another program is holding your settings file, so Lorekeeper is running on defaults and will not save changes. Your file is untouched. Close Lorekeeper and open it again."
}

function finiteOrNull(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value)
  return null
}

function clampWarn(value: unknown, fallback: number): number {
  const n = finiteOrNull(value)
  if (n == null) return fallback
  return Math.min(120, Math.max(5, Math.round(n)))
}

function isFolder(dir: unknown): dir is string {
  if (typeof dir !== "string" || !path.isAbsolute(dir)) return false
  try {
    return statSync(dir).isDirectory()
  } catch {
    return false
  }
}

function savedAt(file: string): number {
  try {
    return statSync(file).mtimeMs
  } catch {
    return Date.now()
  }
}

function loadSettings(file: string): { settings: Persisted; notice: string | null; locked: boolean } {
  const base: Persisted = {
    theme: "dark",
    logDir: DEFAULT_LOG_DIR,
    logPath: null,
    followNewest: true,
    classes: ["Shadow Knight", "Necromancer", "Shaman"],
    classSource: "auto",
    loadoutMode: "single",
    groupRecipient: "Shadow Knight",
    levelOverride: null,
    keepScribed: "unknown",
    buffWarnSec: 20,
    lastSeenPatchEpoch: null,
    epicDone: {},
    epicHoldOff: {},
    exaltBuilds: [],
    exaltBuild: null,
    exaltDismissed: [],
    exaltExtras: [],
    questProgress: plannerFields(null).questProgress,
    raceBook: {},
    raidMarks: {},
    fightEdits: { hidden: [], merged: [] },
    spawnTimers: { timers: [], cleared: [], crawl: { hold: { on: false, armed: false, place: "", zone: "", activatedAt: 0, startT: 0, restored: false, auto: false, noSuffix: false }, windows: [], records: [], suppressAuto: false, suppressZone: "", pending: null, invite: null, raid: null, suppressRaid: false, countedThrough: 0, countedSeq: 0, suppressAt: 0, raidWindows: [] } },
    spawnBook: emptySpawnBook(),
    upgradeState: defaultUpgradeState(),
    raidReset: { day: 2, hour: 7, minute: 0 },
    procRules: [],
    observed: [],
    overlays: true,
    history: "all",
    updateCheck: true,
    updateCheckedAt: null,
    dismissedUpdate: null,
    minimizeToTray: false,
    alertRules: starterRules(),
    alertVolume: 80,
    overlayLook: defaultLook(),
    speech: defaultSpeech(),
    characters: {},
    overlayBounds: {
      dps: { ...DEFAULT_OVERLAY_BOUNDS.dps },
      buffs: { ...DEFAULT_OVERLAY_BOUNDS.buffs }
    },
    overlayLocked: false,
    overlayOpacity: DEFAULT_OVERLAY_OPACITY,
    starterSet: STARTER_SET,
    hidePetTells: true,
    hiddenTellSenders: [],
    stampClock: STAMP_CLOCK,
    fightRules: FIGHT_RULES
  }
  const loaded = readSettingsJson(file)
  migrateStamps(loaded.raw, new Date(savedAt(file)).getTimezoneOffset())
  markOldEdits(loaded.raw)
  const raw = loaded.raw as Partial<Persisted>
  const epicDone = raw.epicDone && typeof raw.epicDone === "object" && !Array.isArray(raw.epicDone) ? raw.epicDone : {}
  const settings: Persisted = {
    ...base,
    theme: raw.theme === "light" ? "light" : "dark",
    logDir: typeof raw.logDir === "string" && raw.logDir.trim() ? raw.logDir : base.logDir,
    logPath: typeof raw.logPath === "string" && raw.logPath.trim() ? raw.logPath : null,
    followNewest: typeof raw.followNewest === "boolean" ? raw.followNewest : base.followNewest,
    classes: normalizeTrio(raw.classes) || base.classes,
    classSource: raw.classSource === "manual" ? "manual" : "auto",
    loadoutMode: raw.loadoutMode === "group" ? "group" : "single",
    groupRecipient: typeof raw.groupRecipient === "string" && raw.groupRecipient.trim() ? raw.groupRecipient : base.groupRecipient,
    levelOverride: typeof raw.levelOverride === "number" && Number.isFinite(raw.levelOverride) ? raw.levelOverride : null,
    keepScribed: raw.keepScribed === "kept" || raw.keepScribed === "rescribed" ? raw.keepScribed : "unknown",
    buffWarnSec: clampWarn(raw.buffWarnSec, base.buffWarnSec),
    lastSeenPatchEpoch: typeof raw.lastSeenPatchEpoch === "number" && Number.isFinite(raw.lastSeenPatchEpoch) ? raw.lastSeenPatchEpoch : null,
    epicDone,
    ...plannerFields(raw),
    raidReset: sanitizeReset(raw.raidReset),
    spawnBook: readSpawnBook(raw.spawnBook),
    procRules: Array.isArray(raw.procRules) ? raw.procRules : [],
    observed: Array.isArray(raw.observed) ? raw.observed : [],
    overlays: typeof raw.overlays === "boolean" ? raw.overlays : base.overlays,
    history: raw.history === "7d" || raw.history === "30d" || raw.history === "40mb" ? raw.history : "all",
    updateCheck: raw.updateCheck === false ? false : true,
    updateCheckedAt: typeof raw.updateCheckedAt === "number" ? raw.updateCheckedAt : null,
    dismissedUpdate: typeof raw.dismissedUpdate === "string" ? raw.dismissedUpdate : null,
    minimizeToTray: raw.minimizeToTray === true,
    alertRules: savedRules(raw) ?? base.alertRules,
    alertVolume: clampVolume(raw.alertVolume, base.alertVolume),
    overlayLook: sanitizeLook(raw.overlayLook ?? base.overlayLook),
    speech: sanitizeSpeech(raw.speech ?? base.speech),
    characters: readCharacters(raw.characters),
    ...readOverlayWindowSettings(raw),
    hidePetTells: raw.hidePetTells !== false,
    hiddenTellSenders: normalizeHiddenTellSenders(raw.hiddenTellSenders)
  }
  adoptSavedCharacter(settings)
  if (loaded.state === "reset" || loaded.state === "restored") {
    try {
      mkdirSync(path.dirname(file), { recursive: true })
      writeTextAtomic(file, JSON.stringify(settings, null, 2))
    } catch {
      // Defaults stay in memory even if the reset cannot be written.
    }
  }
  return { settings, notice: SETTINGS_NOTICE[loaded.state], locked: loaded.state === "locked" }
}

function savedRules(raw: Partial<Persisted>): AlertRule[] | null {
  const rules = sanitizeRules(raw.alertRules)
  const have = typeof raw.starterSet === "number" ? raw.starterSet : 1
  if (!rules) return rules
  // Only sets this file has not seen, so a starter rule you deleted stays deleted.
  const fresh = [...(have < 2 ? debuffStarterRules() : []), ...(have < 3 ? spawnStarterRules() : [])]
  return applyRuleImport(rules, fresh)
}

function readCharacters(value: unknown): Record<string, CharacterState> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {}
  const out: Record<string, CharacterState> = {}
  for (const [key, row] of Object.entries(value as Record<string, unknown>)) {
    if (!row || typeof row !== "object") continue
    const record = row as Partial<CharacterState>
    const classes = normalizeTrio(record.classes)
    if (!classes) continue
    const base = defaultCharacter()
    out[key] = cloneCharacter({
      classes,
      classSource: record.classSource === "manual" ? "manual" : "auto",
      loadoutMode: record.loadoutMode === "group" ? "group" : "single",
      groupRecipient: typeof record.groupRecipient === "string" ? record.groupRecipient : classes[0],
      levelOverride: typeof record.levelOverride === "number" ? record.levelOverride : null,
      keepScribed: record.keepScribed === "kept" || record.keepScribed === "rescribed" ? record.keepScribed : "unknown",
      epicDone: record.epicDone && typeof record.epicDone === "object" ? record.epicDone : {},
      ...plannerFields(record),
      procRules: Array.isArray(record.procRules) ? record.procRules : [],
      observed: Array.isArray(record.observed) ? record.observed : base.observed
    })
  }
  return out
}

function adoptSavedCharacter(settings: Persisted) {
  const parsed = settings.logPath ? parseLogName(path.basename(settings.logPath)) : null
  if (!parsed) return
  const key = characterKey(parsed.character, parsed.server)
  if (settings.characters[key]) return
  settings.characters[key] = cloneCharacter({
    classes: settings.classes,
    classSource: settings.classSource,
    loadoutMode: settings.loadoutMode,
    groupRecipient: settings.groupRecipient,
    levelOverride: settings.levelOverride,
    keepScribed: settings.keepScribed,
    epicDone: settings.epicDone,
    epicHoldOff: settings.epicHoldOff,
    exaltBuilds: settings.exaltBuilds,
    exaltBuild: settings.exaltBuild,
    exaltDismissed: settings.exaltDismissed,
    exaltExtras: settings.exaltExtras,
    questProgress: settings.questProgress,
    raceBook: settings.raceBook,
    raidMarks: settings.raidMarks,
    fightEdits: settings.fightEdits,
    spawnTimers: settings.spawnTimers,
    upgradeState: settings.upgradeState,
    procRules: settings.procRules,
    observed: settings.observed
  })
}

function normalizeTrio(value: unknown): [string, string, string] | null {
  if (!Array.isArray(value) || value.length < 3) return null
  const names = value.map((v) => (typeof v === "string" ? normalizeClass(v) : null))
  if (names.some((n) => !n)) return null
  return [names[0]!, names[1]!, names[2]!]
}

function epicGuides(dataDir: string, userData: string, fallback: EpicGuide[]): EpicGuide[] {
  let bundled = fallback
  try {
    bundled = JSON.parse(readFileSync(path.join(dataDir, "epics.json"), "utf8")) as EpicGuide[]
  } catch {
    bundled = fallback
  }
  try {
    const saved = JSON.parse(readFileSync(path.join(userData, "epics-refresh.json"), "utf8")) as unknown
    return guidesPreferRefresh(saved, bundled, fallback)
  } catch {
    return fallback
  }
}

function loadGuides(dataDir: string, userData: string): EpicGuide[] {
  const bundled = JSON.parse(readFileSync(path.join(dataDir, "epics.json"), "utf8")) as EpicGuide[]
  try {
    const saved = JSON.parse(readFileSync(path.join(userData, "epics-refresh.json"), "utf8")) as unknown
    return guidesFromRefresh(saved, bundled)
  } catch {
    // The bundled quest file is the source until a refresh is saved.
  }
  return bundled
}

function bundledCatalog(dataDir: string, userData: string): CatalogBundle {
  return {
    spells: JSON.parse(readFileSync(path.join(dataDir, "spells.json"), "utf8")) as SpellFile,
    ranks: JSON.parse(readFileSync(path.join(dataDir, "ranks.json"), "utf8")) as unknown,
    procs: JSON.parse(readFileSync(path.join(dataDir, "procs.json"), "utf8")) as unknown,
    epics: loadGuides(dataDir, userData),
    stacking: JSON.parse(readFileSync(path.join(dataDir, "stacking.json"), "utf8")) as unknown
  }
}

function mixSig(hash: number, text: string): number {
  let h = hash
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return h
}

function epicBagSig(items: { name: string; count: number; location: string; id: number | null }[]): string {
  let h = 2166136261
  for (const item of items) {
    h = mixSig(h, item.name)
    h = Math.imul(h ^ item.count, 16777619)
    h = mixSig(h, item.location)
    h = Math.imul(h ^ (item.id || 0), 16777619)
  }
  return `${items.length}:${h >>> 0}`
}

function lootBagSig(rows: { item: string; count: number; disposition: string; t: number }[]): string {
  let h = 2166136261
  for (const row of rows) {
    h = mixSig(h, row.item)
    h = Math.imul(h ^ row.count, 16777619)
    h = mixSig(h, row.disposition)
    h = Math.imul(h ^ (row.t | 0), 16777619)
  }
  return `${rows.length}:${h >>> 0}`
}

function spellbladeSpellNames(json: unknown): string[] {
  const rows = (json as { invocations?: { invocation?: unknown; compatible_spells?: { spell?: unknown }[] }[] } | null)?.invocations
  const names: string[] = []
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!/spellblade/i.test(String(row?.invocation || ""))) continue
    for (const spell of Array.isArray(row.compatible_spells) ? row.compatible_spells : []) {
      if (typeof spell?.spell === "string" && spell.spell.trim()) names.push(spell.spell.trim())
    }
  }
  return names
}

function flagBagSig(bag: Record<string, Record<string, boolean>>): string {
  const names = Object.keys(bag).sort()
  let h = 2166136261
  for (const name of names) {
    h = mixSig(h, name)
    const steps = bag[name] || {}
    for (const key of Object.keys(steps).sort()) {
      h = mixSig(h, key)
      h = Math.imul(h ^ (steps[key] ? 1 : 0), 16777619)
    }
  }
  return `${names.length}:${h >>> 0}`
}
