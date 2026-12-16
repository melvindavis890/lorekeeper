import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, watch, writeFileSync } from "node:fs"
import { open } from "node:fs/promises"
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
import { EPIC_CREDIT, mergeWikiRefresh, parseWikiChecklist, progressFor, type EpicGuide } from "../shared/epics"
import { Session, combatFight, formatCoin, listedFight, type ProcRule } from "../shared/fold"
import { classifyBerserk } from "../shared/berserk"
import { detectClasses } from "../shared/classes"
import { inventoryAgeHours, inventoryFileLabel, parseInventory, parseSpellbook, type InventoryItem } from "../shared/inventory"
import { LOADOUT_CREDIT, allBuffs, recipientLoadout, wikiSecondsFor, type SpellFile } from "../shared/loadout"
import { meleeSummary } from "../shared/melee"
import { parseLine } from "../shared/parse"
import { procCatalogFromJson, roguePoisonLinks, type ProcCatalog } from "../shared/procdata"
import { rankIndexFromJson, type RankIndex } from "../shared/ranks"
import { CLASSES, classByCode, spellsWithinCap } from "../shared/spells"
import { configureSpellNames, formatExportStamp, formatRanked, parseTimestamp, spellKey, splitRank } from "../shared/text"
import { KUNARK_GAP, zoneLabel } from "../shared/zones"
import {
  DEFAULT_LOG_DIR,
  DISCLAIMER,
  type Command,
  type EpicClassView,
  type LogChoice,
  type Snapshot,
  type SpellView
} from "../shared/view"
import { getText } from "./net"
import { PatchBook } from "./patches"
import { PATCH_CREDIT, PATCH_TIME_NOTE } from "../shared/patchNotes"

const MAX_READ = 40 * 1024 * 1024
const STALE_HOURS = 6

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
  procRules: ProcRule[]
  observed: ObservedDuration[]
  overlays: boolean
}

export interface HostOptions {
  userData: string
  dataDir: string
  logPath?: string | null
  inventoryPath?: string | null
}

export class Host {
  onChange: (() => void) | null = null
  overlays = true
  private settings: Persisted
  private spells: SpellFile
  private ranks: RankIndex
  private guides: EpicGuide[]
  private links: ReturnType<typeof buildBuffProcIndex>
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
  private truncated = false
  private reading = false
  private progress = 0
  private lastT = 0
  private wallAtLast = 0
  private fileIsLive = false
  private readError: string | null = null
  private inventoryPath: string | null = null
  private inventoryItems: InventoryItem[] = []
  private inventoryUpdated: number | null = null
  private spellbookFiles: string[] = []
  private spellbookNames = new Set<string>()
  private recentLines: string[] = []
  private pin: number | "session" | null = null
  private epicNote: string | null = null
  private announced = new Set<string>()
  private alerts: string[] = []
  private dirtyTimer: NodeJS.Timeout | null = null
  private pollTimer: NodeJS.Timeout | null = null
  private saveTimer: NodeJS.Timeout | null = null
  private settingsDirty = false
  private idleWait: (() => void)[] = []
  private readQueued: "reset" | "tail" | null = null
  private watcher: ReturnType<typeof watch> | null = null
  private overrideInventory: string | null
  private catalog: ProcCatalog
  private recentCasts: { name: string; t: number }[] = []
  private castCounts = new Map<string, number>()
  private spellOwners = new Map<string, string[]>()
  private berserk: "innate" | null = null

  constructor(private opts: HostOptions) {
    mkdirSync(opts.userData, { recursive: true })
    this.settings = loadSettings(path.join(opts.userData, "settings.json"))
    this.overlays = this.settings.overlays
    this.spells = JSON.parse(readFileSync(path.join(opts.dataDir, "spells.json"), "utf8")) as SpellFile
    this.ranks = rankIndexFromJson(JSON.parse(readFileSync(path.join(opts.dataDir, "ranks.json"), "utf8")))
    this.guides = loadGuides(opts.dataDir, opts.userData)
    this.catalog = loadCatalog(opts.dataDir)
    const spellLikes = Object.values(this.spells.classes).flatMap((c) => c.spells)
    configureSpellNames(spellLikes.map((s) => s.name))
    this.links = buildBuffProcIndex(spellLikes, MANUAL_BUFF_PROCS)
    applyRankData(this.links, this.ranks)
    applyCatalogLinks(this.links, [...this.catalog.links, ...roguePoisonLinks(this.ranks)])
    this.buffNames = spellLikes.filter((s) => s.is_buff).map((s) => s.name)
    this.buffKeys = new Set(this.buffNames.map((name) => spellKey(name)))
    this.petNames = spellLikes.filter((s) => s.buff?.category === "pet buff").map((s) => s.name)
    for (const [className, data] of Object.entries(this.spells.classes)) {
      for (const spell of data.spells || []) {
        const key = spellKey(spell.name)
        const list = this.spellOwners.get(key) || []
        if (!list.includes(className)) list.push(className)
        this.spellOwners.set(key, list)
      }
    }
    this.book.load(this.settings.observed)
    this.timers = this.makeTimers()
    this.session = new Session(this.character, this.mergedRules(), this.links, this.catalog.notProcs)
    this.patches = new PatchBook(path.join(opts.userData, "patches.json"))
    this.overrideInventory = opts.inventoryPath || null
    if (opts.logPath) this.settings.logPath = opts.logPath
  }

  async start() {
    this.bindLog()
    this.loadSideFiles()
    this.kickPoll()
    void this.patches.refresh(this.settings.lastSeenPatchEpoch == null, (max) => {
      this.settings.lastSeenPatchEpoch = max
      this.saveSoon()
    }).finally(() => this.publish())
    await this.readFile(true)
  }

  whenIdle(): Promise<void> {
    if (!this.reading) return Promise.resolve()
    return new Promise((resolve) => this.idleWait.push(resolve))
  }

  snapshot(): Snapshot {
    const now = this.clock()
    const summaries = this.session.fightSummaries()
    const listed = summaries.filter(listedFight)
    const open = this.session.openFightId()
    const openListed = open != null && listed.some((fight) => fight.id === open)
    let selected: number | "session" = "session"
    if (this.pin === "session") selected = "session"
    else if (typeof this.pin === "number" && listed.some((fight) => fight.id === this.pin)) selected = this.pin
    else if (this.fileIsLive && openListed && open != null) selected = open
    else if (listed.length) selected = listed[listed.length - 1].id
    const meterRaw = this.session.detail(selected)
    const whole = selected === "session" ? meterRaw : this.session.detail("session")
    const activeMs = summaries.filter(combatFight).reduce((sum, fight) => sum + fight.duration, 0)
    const activeDps = activeMs > 0 ? whole.damage / (activeMs / 1000) : 0
    const meter = selected === "session" ? { ...meterRaw, dps: activeDps, duration: activeMs, label: "Active combat" } : meterRaw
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
    const logs = listLogs(this.settings.logDir)
    return {
      theme: this.settings.theme,
      character: this.character,
      server: this.server,
      logPath: this.logPath,
      logDir: this.settings.logDir,
      logs,
      followNewest: this.settings.followNewest,
      reading: this.reading,
      progress: this.progress,
      truncated: this.truncated,
      zone: zone ? zoneLabel(zone) : "No zone yet",
      zoneNote: zone ? [zone.kind === "unknown" ? "This zone is not in the bundled list." : zone.source, zone.note].filter(Boolean).join(" ") : "",
      kunark: zone?.kunark ?? false,
      stance: this.session.stance,
      invocation: this.session.invocation,
      level: this.session.level,
      levelUsed: this.levelUsed(),
      reincarnated: this.session.reincarnated,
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
      alerts: [...this.alerts, ...(this.readError ? [this.readError] : []), ...this.session.alerts].slice(0, 8),
      inventoryPath: this.inventoryPath,
      inventoryName: this.inventoryPath ? inventoryFileLabel(this.inventoryPath, this.character, this.server) : null,
      inventoryWhen: this.inventoryUpdated ? formatExportStamp(this.inventoryUpdated) : null,
      inventoryAgeHours: age,
      inventoryStale: !this.inventoryPath || (age !== null && age > STALE_HOURS),
      inventoryCount: this.inventoryItems.length,
      inventoryPrompt: inventoryPrompt(this.inventoryPath, age),
      spellbooks: this.spellbookFiles.map((file) => path.basename(file)),
      live: openListed && selected === open,
      fileLive: this.fileIsLive,
      berserk: this.berserk,
      selected,
      meter,
      session: {
        dps: activeDps,
        damage: whole.damage,
        healing: whole.healing,
        duration: activeMs,
        kills: whole.kills,
        xpPct: whole.xpPct
      },
      fights: listed.slice(-40).reverse(),
      fightCount: listed.length,
      logProcs: whole.procs,
      buffs,
      loot: this.session.loot.slice(-80).reverse(),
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
      procTypes: ["weapon", "item", "invocation", "stance", "arte", "buff", "other", "unclassified"]
    }
  }

  async command(cmd: Command): Promise<Snapshot> {
    switch (cmd.type) {
      case "theme":
        this.settings.theme = cmd.theme
        break
      case "select-fight":
        this.pin = cmd.id === "live" ? null : cmd.id
        break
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
        this.settings.logDir = cmd.dir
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
      case "toggle-epic": {
        const bag = this.settings.epicDone[cmd.className] || {}
        bag[String(cmd.step)] = cmd.done
        this.settings.epicDone[cmd.className] = bag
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
        void this.patches.refresh(false, () => undefined).finally(() => this.publish())
        break
      case "seen-patches": {
        const max = this.patches.cards.reduce((m, card) => Math.max(m, card.startDateEpoch), 0)
        if (max) this.settings.lastSeenPatchEpoch = max
        break
      }
      case "refresh-epic":
        await this.refreshEpic(cmd.className)
        break
      case "open-external":
      case "overlays":
      case "snapshot":
        break
      default:
        break
    }
    this.saveSoon()
    this.publish()
    return this.snapshot()
  }

  private async refreshEpic(className: string) {
    const guide = this.guides.find((g) => g.class === className)
    if (!guide) return
    const page = guide.source_urls.map((url) => url.match(/eqlwiki\.com\/([^/?#]+)/)?.[1]).find(Boolean)
    if (!page) {
      this.epicNote = "No wiki page is listed for that class."
      return
    }
    try {
      const raw = await getText(`https://eqlwiki.com/api.php?action=parse&page=${encodeURIComponent(page)}&prop=wikitext&format=json`)
      const parsedJson = JSON.parse(raw) as { parse?: { wikitext?: { "*"?: string } } }
      const text = parsedJson.parse?.wikitext?.["*"] || ""
      const checklist = parseWikiChecklist(text)
      if (!checklist.length) {
        this.epicNote = "The wiki page had no Checklist section. The bundled steps are unchanged."
        return
      }
      const merged = mergeWikiRefresh(guide, checklist)
      this.guides = this.guides.map((g) => (g.class === className ? merged.guide : g))
      this.epicNote = merged.note
      writeFileSync(path.join(this.opts.userData, "epics-refresh.json"), JSON.stringify(this.guides))
    } catch (err) {
      this.epicNote = err instanceof Error ? err.message : "The wiki refresh failed. The bundled steps are unchanged."
    }
  }

  private bindLog(force = false) {
    const logs = listLogs(this.settings.logDir)
    if (this.settings.followNewest && logs[0] && !this.opts.logPath) this.settings.logPath = logs[0].path
    const next = this.settings.logPath && existsSync(this.settings.logPath) ? this.settings.logPath : null
    const same = next === this.logPath
    this.logPath = next
    if (same && !force) return
    const parsed = next ? parseLogName(path.basename(next)) : null
    this.character = parsed?.character || "You"
    this.server = parsed?.server || null
    this.offset = 0
    this.truncated = false
    this.lastT = 0
    this.settings.observed = this.book.all()
    this.book = new DurationBook()
    this.book.load(this.settings.observed)
    this.timers = this.makeTimers()
    this.session = new Session(this.character, this.mergedRules(), this.links, this.catalog.notProcs)
    this.recentLines = []
    this.recentCasts = []
    this.castCounts = new Map()
    this.berserk = null
    this.pin = null
    this.armWatch()
    this.loadSideFiles()
  }

  private makeTimers(): BuffTimerBook {
    const timers = new BuffTimerBook(this.book, this.links, this.buffNames, this.petNames)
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
        const parsed = parseInventory(readFileSync(inv, "utf8"), st.mtimeMs)
        this.inventoryPath = inv
        this.inventoryItems = parsed.items
        this.inventoryUpdated = st.mtimeMs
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
    this.noteReady()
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

  private async readFile(reset: boolean) {
    if (this.reading) {
      this.readQueued = reset ? "reset" : this.readQueued === "reset" ? "reset" : "tail"
      return
    }
    if (!this.logPath) {
      this.reading = false
      this.publish()
      return
    }
    if (reset) this.offset = 0
    this.reading = true
    this.readError = null
    this.publish()
    try {
      const st = statSync(this.logPath)
      this.fileIsLive = Date.now() - st.mtimeMs < 120_000
      let start = this.offset
      if (st.size < start) {
        this.reading = false
        this.bindLog(true)
        await this.readFile(true)
        return
      }
      if (start === 0 && st.size > MAX_READ) {
        start = st.size - MAX_READ
        this.truncated = true
      }
      if (st.size <= start) {
        this.offset = st.size
        this.reading = false
        this.wallAtLast = Date.now()
        this.finishIdle()
        this.publish()
        return
      }
      const fh = await open(this.logPath, "r")
      const length = st.size - start
      const buf = Buffer.alloc(length)
      await fh.read(buf, 0, length, start)
      await fh.close()
      let text = buf.toString("utf8")
      if (start > 0 && reset) {
        const nl = text.indexOf("\n")
        if (nl >= 0) text = text.slice(nl + 1)
      }
      const lines = text.split(/\n/)
      for (let i = 0; i < lines.length; i++) {
        this.ingestLine(lines[i])
        if (i > 0 && i % 5000 === 0) {
          this.progress = Math.round((i / lines.length) * 100)
          await new Promise((resolve) => setImmediate(resolve))
          this.publish()
        }
      }
      this.offset = st.size
      this.wallAtLast = Date.now()
      this.settings.observed = this.book.all()
      this.saveSoon()
    } catch (err) {
      this.readError = err instanceof Error ? `Could not read the log. ${err.message}` : "Could not read the log."
    } finally {
      this.reading = false
      this.progress = 100
      this.finishIdle()
      this.publish()
      const queued = this.readQueued
      this.readQueued = null
      if (queued) void this.readFile(queued === "reset")
    }
  }

  private ingestLine(line: string) {
    const trimmed = line.replace(/\r$/, "")
    if (!trimmed) return
    const ev = parseLine(trimmed)
    if (!ev) {
      const body = stripStamp(trimmed)
      const t = stampTime(trimmed) || this.lastT
      if (t) this.lastT = t
      this.timers.onFadeLine(body, t)
      this.timers.onLandLine(body, t)
      this.onBerserkLine(body, t)
      if (/loot|you have gained|you receive|you give|you gave/i.test(body)) this.pushRecent(trimmed)
      return
    }
    if (ev.t) this.lastT = ev.t
    if (ev.kind === "zone") this.berserk = null
    this.session.apply(ev)
    this.feed(ev)
    if (ev.kind === "loot") this.pushRecent(ev.raw)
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
    if (/is no longer berserk\.$/i.test(body) || /goes into a berserker frenzy/i.test(body)) {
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
    if (this.recentLines.length > 400) this.recentLines.splice(0, this.recentLines.length - 400)
  }

  private armWatch() {
    this.watcher?.close()
    this.watcher = null
    if (!this.logPath) return
    try {
      this.watcher = watch(this.logPath, () => void this.readFile(false))
    } catch {
      this.watcher = null
    }
  }

  private kickPoll() {
    this.armWatch()
    this.pollTimer = setInterval(() => {
      if (this.settings.followNewest && !this.opts.logPath) {
        const newest = listLogs(this.settings.logDir)[0]
        if (newest && newest.path !== this.logPath) {
          this.settings.logPath = newest.path
          this.bindLog(true)
          void this.readFile(true)
          return
        }
      }
      if (this.inventoryPath && existsSync(this.inventoryPath)) {
        const mtime = statSync(this.inventoryPath).mtimeMs
        if (this.inventoryUpdated && mtime > this.inventoryUpdated + 500) this.loadSideFiles()
      }
      if (!this.reading && this.logPath && existsSync(this.logPath)) {
        const size = statSync(this.logPath).size
        if (size > this.offset) void this.readFile(false)
        else if (size < this.offset) {
          this.bindLog(true)
          void this.readFile(true)
        } else if (this.fileIsLive) this.publish()
      }
    }, 1000)
  }

  private clock(): number {
    if (!this.lastT) return Date.now()
    if (this.fileIsLive && Date.now() - this.wallAtLast < 120_000) return this.lastT + (Date.now() - this.wallAtLast)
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

  private activeClasses(): [string, string, string] {
    if (this.settings.classSource === "manual") return this.settings.classes
    const found = this.detectedClassList()
    if (!found.length) return this.settings.classes
    return [found[0] || "", found[1] || "", found[2] || ""]
  }

  private detectedClassList(): string[] {
    const evidence: { name: string; weight: number }[] = []
    for (const [name, weight] of this.castCounts) evidence.push({ name, weight })
    for (const name of this.spellbookNames) {
      if (!this.castCounts.has(name)) evidence.push({ name, weight: 1 })
    }
    const who = this.session.whoClasses
    return detectClasses(this.spellOwners, evidence, who.length ? who : null)
  }

  private leveling(): Snapshot["leveling"] {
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

  private epics(): Snapshot["epics"] {
    this.noteReady()
    const classes: EpicClassView[] = []
    for (const className of this.activeClasses()) {
      if (!className) continue
      const guide = this.guides.find((g) => g.class === className)
      if (!guide) continue
      const done = this.settings.epicDone[className] || {}
      const steps = progressFor(guide, this.inventoryItems, done, this.recentLines)
      classes.push({
        className,
        epicName: guide.epic_name,
        reward: guide.final_reward,
        unverified: steps.filter((s) => !s.step.verified).length,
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
            how: item.how
          }))
        }))
      })
    }
    return { credit: EPIC_CREDIT, note: this.epicNote, classes }
  }

  private noteReady() {
    for (const className of this.activeClasses()) {
      if (!className) continue
      const guide = this.guides.find((g) => g.class === className)
      if (!guide) continue
      const done = this.settings.epicDone[className] || {}
      for (const row of progressFor(guide, this.inventoryItems, done, [])) {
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

  private publish() {
    if (this.dirtyTimer) return
    this.dirtyTimer = setTimeout(() => {
      this.dirtyTimer = null
      this.onChange?.()
    }, 200)
  }

  private saveSoon() {
    this.settingsDirty = true
    if (this.saveTimer) return
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null
      if (!this.settingsDirty) return
      this.settings.observed = this.book.all()
      this.settings.overlays = this.overlays
      writeFileSync(path.join(this.opts.userData, "settings.json"), JSON.stringify(this.settings, null, 2))
      this.settingsDirty = false
    }, 800)
  }

  private finishIdle() {
    const wait = this.idleWait.splice(0)
    for (const fn of wait) fn()
  }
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

function parseLogName(base: string): { character: string; server: string } | null {
  const m = base.match(/^eqlog_(.+)_([^_]+)\.txt$/i)
  if (!m) return null
  return { character: m[1], server: m[2] }
}

function listLogs(dir: string): LogChoice[] {
  if (!dir || !existsSync(dir)) return []
  const out: LogChoice[] = []
  let names: string[] = []
  try {
    names = readdirSync(dir)
  } catch {
    return []
  }
  for (const name of names) {
    const parsed = parseLogName(name)
    if (!parsed) continue
    try {
      const full = path.join(dir, name)
      const st = statSync(full)
      out.push({ path: full, character: parsed.character, server: parsed.server, mtime: st.mtimeMs })
    } catch {
      // Skip a file that disappears mid-scan.
    }
  }
  out.sort((a, b) => b.mtime - a.mtime)
  return out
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

function loadSettings(file: string): Persisted {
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
    procRules: [],
    observed: [],
    overlays: true
  }
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as Partial<Persisted>
    return {
      ...base,
      ...raw,
      classes: normalizeTrio(raw.classes) || base.classes,
      classSource: raw.classSource === "manual" ? "manual" : "auto"
    }
  } catch {
    return base
  }
}

function normalizeTrio(value: unknown): [string, string, string] | null {
  if (!Array.isArray(value) || value.length < 3) return null
  const names = value.map((v) => (typeof v === "string" ? normalizeClass(v) : null))
  if (names.some((n) => !n)) return null
  return [names[0]!, names[1]!, names[2]!]
}

function loadGuides(dataDir: string, userData: string): EpicGuide[] {
  const bundled = JSON.parse(readFileSync(path.join(dataDir, "epics.json"), "utf8")) as EpicGuide[]
  try {
    const saved = JSON.parse(readFileSync(path.join(userData, "epics-refresh.json"), "utf8")) as EpicGuide[]
    if (Array.isArray(saved) && saved.length >= bundled.length) return saved
  } catch {
    // The bundled quest file is the source until a refresh is saved.
  }
  return bundled
}

function loadCatalog(dataDir: string): ProcCatalog {
  try {
    return procCatalogFromJson(JSON.parse(readFileSync(path.join(dataDir, "procs.json"), "utf8")))
  } catch {
    return { rules: [], notProcs: [], links: [] }
  }
}
