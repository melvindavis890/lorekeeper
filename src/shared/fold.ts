import { activeAaTemplates, classKey, parseAaText, type AaMark, type LevelMark } from "./aa"
import { interpretEvent, linkForProc, procAttribution, type BuffProcIndex } from "./buffprocs"
import { charmBreakFromWorn, emitCharmBreak } from "./charm"
import { specialLane, type LogEvent, type ProcSourceType } from "./parse"
import { knownRaidName, raidKey, type RaidMention, type ZoneMark } from "./raids"
import { spellBase, spellKey, splitRank } from "./text"
import { describeZone, namedMatch, preferZone, zoneLabel, type ZoneHit } from "./zones"

export interface HistorySlice {
  fights: FightSummary[]
  damage: number
  healing: number
  incoming: number
  xpPct: number
  kills: number
  coinCopper: number
  loot: LootRow[]
  procs: ProcRow[]
  whoClasses: string[]
  level: number | null
  race: string | null
  zone: ZoneHit | null
  stance: string | null
  invocation: string | null
  casts: string[]
  buffRanks: [string, number][]
  zoneMarks: ZoneMark[]
  raidMentions: RaidMention[]
  levelMarks: LevelMark[]
  aaMarks: AaMark[]
  /** Last timestamped line in this pass, so a play session can continue across a prepend. */
  lastEventT: number
  /** Play session open at the end of this pass. */
  playSessionId: number
  playSessionStart: number
  /** How the first play session in this pass began. */
  playOpenedBy: "start" | "login"
}

export interface ProcRule {
  name: string
  sourceType: ProcSourceType
  trigger: string | null
  note: string
  /** The log never says "proc". Weapon hits with no cast stay inferred. */
  inferred?: boolean
}

export interface AbilityRow {
  name: string
  lane: string
  damage: number
  healing: number
  hits: number
  crits: number
  misses: number
  max: number
  min: number
  resists: number
  /** Damage from a damage-shield line (non-melee thorns, flames, frost, and the like). */
  shield: number
}

export interface TimelineMark {
  t: number
  lane: string
  pet: boolean
  kind: "hit" | "miss" | "resist"
  amount: number
  /** The log line, timestamp included. */
  raw: string
}

export interface FightLine {
  t: number
  raw: string
  who: "you" | "pet" | "incoming" | "other"
}

export interface PetSlice {
  name: string
  damage: number
  healing: number
  hits: number
  abilities: AbilityRow[]
}

export interface ActorRow {
  name: string
  damage: number
  healing: number
  hits: number
  crits: number
  misses: number
  pet: boolean
  you: boolean
  abilities: AbilityRow[]
  pets: PetSlice[]
}

/** A fight that dealt or took something, including a one-second hit. */
export function combatFight(fight: FightSummary): boolean {
  return fight.damage > 0 || fight.healing > 0 || fight.kills > 0
}

/** The fight list hides scraps under 3 seconds. Their damage still counts in session DPS. */
export function listedFight(fight: FightSummary): boolean {
  return fight.duration >= 3000 && combatFight(fight)
}

export interface FightSummary {
  id: number
  label: string
  zone: string
  kunark: boolean
  named: string | null
  namedNote: string | null
  start: number
  end: number
  duration: number
  dps: number
  damage: number
  healing: number
  incoming: number
  kills: number
}

export interface ProcRow {
  name: string
  sourceType: ProcSourceType
  trigger: string | null
  note: string
  count: number
  /** Ranks seen on the proc spell itself, not the buff that grants it. */
  ranks: number[]
  inferred: boolean
  damage: number
  healing: number
  ppm: number
  damageShare: number
  healShare: number
  editable: boolean
}

export interface LootRow {
  item: string
  count: number
  disposition: "kept" | "sold" | "depot" | "collections"
  from: string
  t: number
  /** Zone label at the moment the drop was logged. Empty when the log had not entered a zone yet. */
  zone: string
  /** Play session this drop belongs to. Older history is renumbered so ids do not collide. */
  sessionId: number
  /** Epoch ms when that play session began. */
  sessionStart: number
}

export interface Detail {
  scope: "fight" | "session" | "zone"
  label: string
  zone: string
  kunark: boolean
  duration: number
  dps: number
  damage: number
  healing: number
  incoming: number
  overheal: number
  absorbs: number
  xpPct: number
  kills: number
  actors: ActorRow[]
  incomingActors: ActorRow[]
  abilities: AbilityRow[]
  targets: { name: string; damage: number; named: string | null }[]
  procs: ProcRow[]
  recent: string[]
  timeline: { t: number; dps: number }[]
  /** Damage-shield damage dealt by you and your pets in this view. */
  shield: number
  marks: TimelineMark[]
  lines: FightLine[]
}

interface Bucket {
  damage: number
  healing: number
  hits: number
  crits: number
  misses: number
  max: number
  min: number
  resists: number
  shield: number
  lane: string
}

interface Actor {
  name: string
  damage: number
  healing: number
  hits: number
  crits: number
  misses: number
  pet: boolean
  abilities: Map<string, Bucket>
}

interface TargetInfo {
  name: string
  playerDamage: number
  dead: boolean
}

class Tally {
  actors = new Map<string, Actor>()
  incoming = new Map<string, Actor>()
  procs = new Map<string, ProcRow>()
  targets = new Map<string, TargetInfo>()
  overheal = 0
  absorbs = 0
  xpPct = 0
  kills = 0
  start = 0
  end = 0
  timeline = new Map<number, number>()
  recent: string[] = []
  marks: TimelineMark[] = []
  lines: FightLine[] = []
  shield = 0

  touch(t: number) {
    if (!this.start) this.start = t
    this.end = t
  }
}

const QUIET_MS = 12000
const PET_LOOKBACK_MS = 5000
const MAX_RECENT = 40
/** A new play session starts after this much silence between timestamped log lines. */
const PLAY_GAP_MS = 30 * 60 * 1000
const LOOT_CAP = 5000

function keyOf(name: string): string {
  return name.toLowerCase()
}

export class Session {
  readonly character: string
  zone: ZoneHit | null = null
  stance: string | null = null
  invocation: string | null = null
  strikeSkill: string | null = null
  kickSkill: string | null = null
  selfSkill: string | null = null
  level: number | null = null
  previousLevel: number | null = null
  reincarnated = false
  race: string | null = null
  whoClasses: string[] = []
  coinCopper = 0
  loot: LootRow[] = []
  private playId = 1
  private nextPlayId = 2
  private playStart = 0
  private lastEventT = 0
  private firstEventT = 0
  private openedBy: "start" | "login" = "start"
  /** Play sessions that began on a login line. Leading zone backfill stops at these. */
  private loginSessions = new Set<number>()
  private sawEvent = false
  alerts: string[] = []
  zoneMarks: ZoneMark[] = []
  raidMentions: RaidMention[] = []
  private raidSeen = new Set<string>()
  levelMarks: LevelMark[] = []
  aaMarks: AaMark[] = []
  casts = new Set<string>()
  /** Highest rank the player has cast for a buff, keyed by spellKey. */
  buffRanks = new Map<string, number>()
  readonly pets = new Set<string>()
  /** Charm breaks seen in this log. Wording is unverified; see src/shared/charm.ts. */
  charmBreaks: { t: number; name: string | null; raw: string }[] = []
  private links: BuffProcIndex
  /** NPCs currently charmed. Damage they deal counts for the owner. */
  private charmed = new Set<string>()
  /** Charmed at least once. Never an enemy target after that, including after the break. */
  private charmedEver = new Set<string>()

  private session = new Tally()
  private zoneTally = new Tally()
  private fights: Tally[] = []
  private fight: Tally | null = null
  private fightId = 0
  private pendingXp: { pct: number; t: number } | null = null
  private recentEvents: { t: number; ev: LogEvent; inFight: boolean }[] = []
  private recentStart = 0
  private rules: Map<string, ProcRule>
  private compact = false
  private prefixFights: FightSummary[] = []
  private extraDamage = 0
  private extraHealing = 0
  private extraIncoming = 0

  private youKey: string
  private warderRe: RegExp
  private rev = 0

  /** Changes when the log mutates this session. Snapshot sections key off it. */
  get revision(): number {
    return this.rev
  }

  private bumpRevision() {
    this.rev += 1
  }

  constructor(character: string, rules: ProcRule[], links?: BuffProcIndex, notProcs?: Iterable<string>) {
    this.character = character || "You"
    this.youKey = this.character.toLowerCase()
    this.warderRe = new RegExp(`^${escapeReg(this.character)}\`s warder$`, "i")
    this.rules = new Map()
    for (const rule of rules) this.rememberRule(rule)
    this.links = links ?? { byProc: new Map(), byBuff: new Map(), fades: new Map(), castable: new Set() }
    this.notProcs = new Set([...(notProcs || [])].map((name) => spellKey(name)))
  }

  /** Drop each fight's raw lines once it closes. Session totals stay as numbers. */
  useCompact() {
    this.compact = true
  }

  get playSessionId(): number {
    return this.playId
  }

  get playSessionStart(): number {
    return this.playStart
  }

  /** A timestamped line that is not a parsed event. Idle gaps count these too. */
  noteStamp(t: number) {
    this.bumpRevision()
    this.touchClock(t, false)
  }

  setLinks(links: BuffProcIndex) {
    this.bumpRevision()
    this.links = links
  }

  exportHistory(): HistorySlice {
    this.closeFight()
    return {
      fights: this.prefixFights.map((fight) => ({ ...fight })),
      damage: this.extraDamage,
      healing: this.extraHealing,
      incoming: this.extraIncoming,
      xpPct: this.session.xpPct,
      kills: this.session.kills,
      coinCopper: this.coinCopper,
      loot: this.loot.map((row) => ({ ...row })),
      procs: [...this.session.procs.values()].map((row) => ({ ...row, ranks: [...row.ranks] })),
      whoClasses: [...this.whoClasses],
      level: this.level,
      race: this.race,
      zone: this.zone,
      stance: this.stance,
      invocation: this.invocation,
      casts: [...this.casts],
      buffRanks: [...this.buffRanks.entries()],
      zoneMarks: this.zoneMarks.map((mark) => ({ ...mark })),
      raidMentions: this.raidMentions.map((mark) => ({ ...mark })),
      levelMarks: this.levelMarks.map((mark) => ({ ...mark, classes: [...mark.classes] })),
      aaMarks: this.aaMarks.map((mark) => ({ ...mark })),
      lastEventT: this.lastEventT,
      playSessionId: this.playId,
      playSessionStart: this.playStart,
      playOpenedBy: this.openedBy
    }
  }

  /** Merge an older pass. A newer /who, level, or zone already on this session is left as it is. */
  absorbHistory(slice: HistorySlice) {
    this.bumpRevision()
    const base = this.prefixFights.length
    const older = slice.fights.map((fight, i) => ({ ...fight, id: -(base + i + 1) }))
    this.prefixFights = [...this.prefixFights, ...older]
    this.extraDamage += slice.damage
    this.extraHealing += slice.healing
    this.extraIncoming += slice.incoming
    this.session.xpPct += slice.xpPct
    this.session.kills += slice.kills
    this.coinCopper += slice.coinCopper
    this.takeOlderLoot(slice)
    for (const proc of slice.procs) this.mergeProc(proc)
    for (const cast of slice.casts) this.casts.add(cast)
    for (const [key, rank] of slice.buffRanks) {
      if (rank > (this.buffRanks.get(key) ?? 0)) this.buffRanks.set(key, rank)
    }
    if (!this.whoClasses.length && slice.whoClasses.length) this.whoClasses = [...slice.whoClasses]
    if (this.level == null && slice.level != null) this.level = slice.level
    if (!this.race && slice.race) this.race = slice.race
    if (!this.zone && slice.zone) this.zone = slice.zone
    if (!this.stance && slice.stance) this.stance = slice.stance
    if (!this.invocation && slice.invocation) this.invocation = slice.invocation
    if (slice.zoneMarks?.length) this.zoneMarks = [...slice.zoneMarks, ...this.zoneMarks]
    if (slice.raidMentions?.length) {
      const older: RaidMention[] = []
      for (const mark of slice.raidMentions) {
        if (this.takeRaidMention(mark)) older.push(mark)
      }
      if (older.length) {
        this.raidMentions = [...older, ...this.raidMentions]
        this.trimRaidMentions()
      }
    }
    if (slice.levelMarks?.length) this.levelMarks = [...slice.levelMarks, ...this.levelMarks]
    if (slice.aaMarks?.length) this.aaMarks = [...slice.aaMarks, ...this.aaMarks]
  }

  /**
   * Prepend loot from an older pass. A play session that runs across the cut keeps one id
   * and the earlier start. Other older sessions are renumbered so they never share an id
   * with loot already on this session. Zone labels stay on the row they were stamped on.
   */
  private takeOlderLoot(slice: HistorySlice) {
    const olderLast = slice.lastEventT || 0
    const liveFirst = this.firstEventT
    const continuous =
      olderLast > 0 &&
      liveFirst > 0 &&
      liveFirst >= olderLast &&
      liveFirst - olderLast < PLAY_GAP_MS &&
      this.openedBy !== "login" &&
      slice.playSessionStart > 0

    if (continuous) {
      for (const row of this.loot) {
        if (row.sessionId === 1) row.sessionStart = slice.playSessionStart
      }
      if (this.playId === 1) this.playStart = slice.playSessionStart
    }
    this.backfillLeadingZones(slice)
    if (!slice.loot.length) return

    const map = this.remapOlderSessions(slice, continuous)
    const olderRows: LootRow[] = slice.loot.map((row) => ({
      item: row.item,
      count: row.count,
      disposition: row.disposition,
      from: row.from,
      t: row.t,
      zone: row.zone || "",
      sessionId: map.get(row.sessionId) ?? row.sessionId,
      sessionStart: row.sessionStart || 0
    }))
    this.loot = [...olderRows, ...this.loot]
    this.trimLoot()
  }

  private remapOlderSessions(slice: HistorySlice, continuous: boolean): Map<number, number> {
    const order: number[] = []
    for (const row of slice.loot) {
      if (!order.includes(row.sessionId)) order.push(row.sessionId)
    }
    const used = new Set<number>([this.playId])
    for (const row of this.loot) used.add(row.sessionId)
    const map = new Map<number, number>()
    if (continuous) {
      map.set(slice.playSessionId, 1)
      used.add(1)
    }
    const fresh = order.filter((id) => !map.has(id))
    let cursor = Math.min(0, ...used) - fresh.length
    for (const id of fresh) {
      while (used.has(cursor)) cursor++
      map.set(id, cursor)
      used.add(cursor)
      cursor++
    }
    return map
  }

  /**
   * The live tail is read before older history, so drops before its first zone line
   * have an empty zone. Fill those from the zone the older pass ended in, and stop
   * at the first drop that already has a zone or belongs to a session opened by login.
   */
  private backfillLeadingZones(slice: HistorySlice) {
    const label = slice.zone ? zoneLabel(slice.zone) : ""
    if (!label) return
    for (const row of this.loot) {
      if (this.loginSessions.has(row.sessionId)) break
      if (row.zone) break
      row.zone = label
    }
  }

  private trimLoot() {
    if (this.loot.length > LOOT_CAP) this.loot.splice(0, this.loot.length - LOOT_CAP)
  }

  private touchClock(t: number, login: boolean) {
    if (!t || t < 0) return
    if (!this.sawEvent) {
      this.sawEvent = true
      this.firstEventT = t
      this.playId = 1
      this.nextPlayId = 2
      this.playStart = t
      this.openedBy = login ? "login" : "start"
      if (login) this.loginSessions.add(this.playId)
      this.lastEventT = t
      return
    }
    if (t === this.lastEventT && this.playStart === t) {
      if (login && this.openedBy === "start" && this.playId === 1 && this.firstEventT === t) {
        this.openedBy = "login"
        this.loginSessions.add(this.playId)
      }
      return
    }
    const gap = t > this.lastEventT && t - this.lastEventT >= PLAY_GAP_MS
    if (login || gap) {
      this.playId = this.nextPlayId++
      this.playStart = t
      if (login) this.loginSessions.add(this.playId)
    }
    if (t >= this.lastEventT) this.lastEventT = t
  }

  private takeRaidMention(mark: RaidMention): boolean {
    const key = `${raidKey(mark.victim)}|${mark.t}`
    if (this.raidSeen.has(key)) return false
    this.raidSeen.add(key)
    return true
  }

  private trimRaidMentions() {
    if (this.raidMentions.length <= 8000) return
    const dropped = this.raidMentions.splice(0, this.raidMentions.length - 8000)
    for (const mark of dropped) this.raidSeen.delete(`${raidKey(mark.victim)}|${mark.t}`)
  }

  private notProcs: Set<string>

  /** "Over Channel" also matches the log's one-word "overchannel". */
  private rememberRule(rule: ProcRule) {
    this.rules.set(spellKey(rule.name), rule)
    const compact = spellKey(rule.name).replace(/ /g, "")
    if (!this.rules.has(compact)) this.rules.set(compact, rule)
  }

  private ruleFor(name: string): ProcRule | undefined {
    return this.rules.get(spellKey(name)) || this.rules.get(spellKey(name).replace(/ /g, ""))
  }

  setProcRule(rule: ProcRule) {
    this.bumpRevision()
    this.rememberRule(rule)
    for (const tally of [this.session, ...this.fights]) {
      const row = tally.procs.get(spellKey(rule.name))
      if (row) {
        row.sourceType = rule.sourceType
        row.trigger = rule.trigger
        row.note = rule.note
      }
    }
  }

  ingest(events: LogEvent[]) {
    for (const ev of events) this.apply(ev)
  }

  apply(ev: LogEvent) {
    this.bumpRevision()
    ev = interpretEvent(ev, this.links, this.buffRanks)
    this.touchClock(ev.t, ev.kind === "login")
    if (ev.kind === "login") return
    if (ev.kind === "zone") {
      this.closeFight()
      this.dropCharmsOnZone()
      this.zone = ev.zone
      if (!this.compact) this.zoneTally = new Tally()
      this.noteZone(ev.t, ev.zone)
      return
    }
    if (ev.kind === "stance") {
      this.stance = ev.name
      return
    }
    if (ev.kind === "invocation") {
      this.invocation = ev.name
      const rule = this.ruleFor(ev.name)
      const note = rule?.note || "Invocation. The log records the recitation, not a separate proc hit."
      this.addBoth(this.fight, rule?.name || ev.name, "invocation", rule?.trigger ?? null, note, 0, 0, null, false)
      return
    }
    if (ev.kind === "special") {
      const lane = specialLane(ev.skill)
      if (lane === "strike") this.strikeSkill = ev.skill
      else if (lane === "kick") this.kickSkill = ev.skill
      else this.selfSkill = ev.skill
      return
    }
    if (ev.kind === "level") {
      if (this.level !== null && ev.level < this.level) {
        this.reincarnated = true
        this.alerts.push(`Reincarnation: level is ${ev.level}. Buff suggestions follow the new level.`)
      }
      this.previousLevel = this.level
      this.level = ev.level
      this.noteLevel(ev.t, ev.level, this.whoClasses)
      return
    }
    if (ev.kind === "who" && this.isYou(ev.name)) {
      if (!ev.anonymous && ev.classes.length) {
        if (ev.level) this.level = ev.level
        if (ev.race) this.race = ev.race
        this.whoClasses = ev.classes
        const nextZone = preferZone(ev.zone, ev.shortName)
        if (nextZone) this.zone = nextZone
        if (ev.level) this.noteLevel(ev.t, ev.level, ev.classes)
      }
      return
    }
    if (ev.kind === "pet") {
      this.claimPet(ev.name, ev.t)
      return
    }
    if (ev.kind === "proc-fire") return
    if (ev.kind === "cast" && this.isYou(ev.source)) {
      this.casts.add(spellKey(ev.base))
      if (ev.rank) {
        const prev = this.buffRanks.get(spellKey(ev.base)) ?? 0
        if (ev.rank > prev) this.buffRanks.set(spellKey(ev.base), ev.rank)
      }
      return
    }
    if (ev.kind === "exaltation") {
      this.addBoth(this.fight, ev.item, "item", ev.item, "Exaltation line. Possibly a focus effect, unverified. It does not include a damage number.", 0, 0, null, true)
      this.noteRecent(ev.t, ev, true)
      return
    }
    if (ev.kind === "absorb") {
      if (this.isYou(ev.owner) || ev.owner.toUpperCase() === "YOUR") {
        this.session.absorbs++
        if (this.fight) this.fight.absorbs++
      }
      return
    }
    if (ev.kind === "coin") {
      this.coinCopper += ev.copper
      return
    }
    if (ev.kind === "loot") {
      this.loot.push({
        item: ev.item,
        count: ev.count,
        disposition: ev.disposition,
        from: ev.from,
        t: ev.t,
        zone: this.zone ? zoneLabel(this.zone) : "",
        sessionId: this.playId,
        sessionStart: this.playStart || ev.t
      })
      this.trimLoot()
      return
    }
    if (ev.kind === "xp") {
      if (ev.pct) {
        this.pendingXp = { pct: ev.pct, t: ev.t }
        this.session.xpPct += ev.pct
        if (this.fight) this.fight.xpPct += ev.pct
      }
      return
    }
    if (ev.kind === "aa") {
      const effect = parseAaText(ev.text, activeAaTemplates())
      if (effect && ev.t) {
        this.aaMarks.push({ t: ev.t, gained: effect.gained, spent: effect.spent, unspent: effect.unspent })
        if (this.aaMarks.length > 8000) this.aaMarks.splice(0, this.aaMarks.length - 8000)
      }
      return
    }
    if (ev.kind === "death") {
      const k = keyOf(ev.victim)
      const fight = this.fight
      if (fight) {
        const target = fight.targets.get(k)
        if (target) target.dead = true
      }
      if (this.isYou(ev.killer) || this.isPetName(ev.killer)) {
        this.session.kills++
        if (fight) fight.kills++
      }
      if (this.pendingXp && ev.t - this.pendingXp.t <= 4000 && fight) {
        this.pendingXp = null
      }
      if (ev.t && knownRaidName(ev.victim)) {
        const mark = { t: ev.t, victim: ev.victim }
        if (this.takeRaidMention(mark)) {
          this.raidMentions.push(mark)
          this.trimRaidMentions()
        }
      }
      return
    }
    if (ev.kind === "charm") {
      this.beginCharm(ev.name, ev.t, ev.raw, ev.stamp)
      return
    }
    if (ev.kind === "charmBreak") {
      this.endCharm(ev.name, ev.t, ev.raw, ev.stamp)
      return
    }
    if (ev.kind === "worn") {
      const broken = charmBreakFromWorn(ev.spell, ev.target)
      if (broken) this.endCharm(broken.name, ev.t, ev.raw, ev.stamp)
      return
    }
    if (ev.kind === "resist") {
      this.addResist(ev)
      return
    }
    if (ev.kind === "miss") {
      this.addMiss(ev)
      return
    }
    if (ev.kind === "heal") {
      this.addHeal(ev)
      return
    }
    if (ev.kind === "damage") {
      this.addDamage(ev)
    }
  }

  fightSummaries(): FightSummary[] {
    const live = this.fights.map((f, i) => this.summarize(f, i + 1))
    return this.prefixFights.length ? [...this.prefixFights, ...live] : live
  }

  /** The fight that is still open, if the last hit has not gone quiet. */
  openFightId(): number | null {
    if (!this.fight) return null
    const idx = this.fights.indexOf(this.fight)
    return idx < 0 ? null : idx + 1
  }

  detail(id: number | "session" | "zone"): Detail {
    if (id === "zone") {
      const name = this.zone ? zoneLabel(this.zone) : "This zone"
      return this.toDetail(this.zoneTally, "zone", `Zone overall · ${name}`)
    }
    if (id === "session") return this.toDetail(this.session, "session", "Whole log")
    if (id < 0) {
      const older = this.prefixFights.find((fight) => fight.id === id)
      if (older) return detailFromSummary(older)
      return this.toDetail(this.session, "session", "Whole log")
    }
    const fight = this.fights[id - 1]
    if (!fight) return this.toDetail(this.session, "session", "Whole log")
    return this.toDetail(fight, "fight", this.summarize(fight, id).label)
  }

  private noteZone(t: number, zone: ZoneHit) {
    if (!t) return
    this.zoneMarks.push({ t, base: zone.base, tier: zone.tier, difficulty: zone.difficulty, scope: zone.scope })
    if (this.zoneMarks.length > 8000) this.zoneMarks.splice(0, this.zoneMarks.length - 8000)
  }

  private noteLevel(t: number, level: number, classes: string[]) {
    if (!t || !level) return
    const last = this.levelMarks[this.levelMarks.length - 1]
    const key = classKey(classes)
    if (last && last.level === level && classKey(last.classes) === key) return
    this.levelMarks.push({ t, level, classes: [...classes] })
    if (this.levelMarks.length > 4000) this.levelMarks.splice(0, this.levelMarks.length - 4000)
  }

  private claimPet(name: string, t: number) {
    const k = keyOf(name)
    this.pets.add(k)
    const mark = (tally: Tally) => {
      const actor = tally.actors.get(k)
      if (actor) actor.pet = true
    }
    mark(this.session)
    if (this.fight) mark(this.fight)
    for (let i = this.recentStart; i < this.recentEvents.length; i++) {
      const row = this.recentEvents[i]
      if (row.t < t - PET_LOOKBACK_MS || row.inFight) continue
      if (row.ev.kind === "damage" && keyOf(row.ev.source) === k) {
        this.ensureFight(row.ev.t, row.ev.target, true)
        this.recordDamage(this.fight, row.ev, true)
        row.inFight = true
      } else if (row.ev.kind === "heal" && keyOf(row.ev.source) === k) {
        if (this.fight) this.recordHeal(this.fight, row.ev, true)
        row.inFight = true
      }
    }
  }

  private isPetName(name: string): boolean {
    const k = keyOf(name)
    if (this.pets.has(k) || this.charmed.has(k)) return true
    return this.warderRe.test(name)
  }

  /** While charmed, keep that NPC's hits on their own actor so a later break does not keep counting. */
  private sourceKey(name: string): string {
    const k = keyOf(name)
    if (this.charmed.has(k)) return `charm:${k}`
    return k
  }

  private classify(source: string, incomingHit: boolean): FightLine["who"] {
    if (this.isYou(source)) return "you"
    if (this.isPetName(source)) return "pet"
    if (incomingHit) return "incoming"
    return "other"
  }

  private beginCharm(name: string, t: number, raw: string, stamp: string) {
    const k = keyOf(name)
    if (!k || this.isYou(name)) return
    this.charmed.add(k)
    this.charmedEver.add(k)
    this.forgetTarget(name)
    const fight = this.compact ? null : this.ensureFight(t, null, true)
    fight?.touch(t)
    this.noteCharmLine(t, raw, stamp)
  }

  private endCharm(name: string | null, t: number, raw: string, stamp: string) {
    if (name) {
      const k = keyOf(name)
      this.charmed.delete(k)
      this.charmedEver.add(k)
    } else {
      for (const k of this.charmed) this.charmedEver.add(k)
      this.charmed.clear()
    }
    const row = { t, name, raw: fullLine({ stamp, raw }) }
    this.charmBreaks.push(row)
    if (this.charmBreaks.length > 40) this.charmBreaks.shift()
    if (!this.compact) emitCharmBreak(row)
    this.noteCharmLine(t, raw, stamp)
  }

  /** A zone line is not a logged charm break. Active charms stop; they stay ineligible as targets. */
  private dropCharmsOnZone() {
    for (const k of this.charmed) this.charmedEver.add(k)
    this.charmed.clear()
  }

  private forgetTarget(name: string) {
    const k = keyOf(name)
    for (const tally of [this.session, this.zoneTally, this.fight]) tally?.targets.delete(k)
  }

  private noteCharmLine(t: number, raw: string, stamp: string) {
    if (this.compact) return
    const line = { t, raw: fullLine({ stamp, raw }), who: "pet" as const }
    this.pushLine(this.session, line)
    this.pushLine(this.zoneTally, line)
    if (this.fight) this.pushLine(this.fight, line)
  }

  private isYou(name: string): boolean {
    const n = name.toLowerCase()
    return n === "you" || n === "your" || n === this.youKey
  }

  private isYouTarget(name: string): boolean {
    const n = name.toLowerCase()
    return n === "you" || n === "your" || n === "yourself" || n === this.youKey
  }

  private friendly(name: string): boolean {
    return this.isYou(name) || this.isPetName(name)
  }

  private closeFight() {
    if (this.compact && this.fight) {
      this.prefixFights.push(this.summarize(this.fight, this.prefixFights.length + 1))
      if (this.prefixFights.length > 4000) this.prefixFights.splice(0, this.prefixFights.length - 4000)
      const idx = this.fights.lastIndexOf(this.fight)
      if (idx >= 0) this.fights.splice(idx, 1)
    }
    this.fight = null
    if (!this.compact) this.pruneFights()
  }

  /** Keep a bounded set of full fights. Older ones stay as summaries. */
  private pruneFights() {
    const cap = 48
    while (this.fights.length > cap) {
      const old = this.fights[0]
      if (!old || old === this.fight) break
      this.fights.shift()
      this.prefixFights.push(this.summarize(old, -(this.prefixFights.length + 1)))
      if (this.prefixFights.length > 4000) this.prefixFights.splice(0, this.prefixFights.length - 4000)
    }
  }

  private ensureFight(t: number, target: string | null, fromFriendly: boolean): Tally | null {
    if (this.fight && t - this.fight.end > QUIET_MS) this.closeFight()
    if (this.fight && fromFriendly && target && this.allDead(this.fight) && !this.fight.targets.has(keyOf(target))) {
      this.closeFight()
    }
    if (!fromFriendly) {
      if (this.fight && target && this.fight.targets.has(keyOf(target))) return this.fight
      return null
    }
    if (!this.fight) {
      this.fight = new Tally()
      this.fight.start = t
      this.fights.push(this.fight)
      this.fightId++
    }
    return this.fight
  }

  private allDead(fight: Tally): boolean {
    if (fight.targets.size === 0) return false
    for (const t of fight.targets.values()) if (!t.dead) return false
    return true
  }

  private actor(map: Map<string, Actor>, name: string, pet: boolean, key = keyOf(name)): Actor {
    let row = map.get(key)
    if (!row) {
      row = { name, damage: 0, healing: 0, hits: 0, crits: 0, misses: 0, pet, abilities: new Map() }
      map.set(key, row)
    } else if (pet) row.pet = true
    return row
  }

  private ability(actor: Actor, name: string, lane: string): Bucket {
    let row = actor.abilities.get(name)
    if (!row) {
      row = { damage: 0, healing: 0, hits: 0, crits: 0, misses: 0, max: 0, min: 0, resists: 0, shield: 0, lane }
      actor.abilities.set(name, row)
    }
    return row
  }

  private addDamage(ev: Extract<LogEvent, { kind: "damage" }>) {
    const self = this.isYou(ev.source) && this.isYouTarget(ev.target)
    const friendly = this.friendly(ev.source)
    const incoming = this.isYouTarget(ev.target) || this.isPetName(ev.target)
    if (self) {
      this.session.touch(ev.t)
      this.noteRecent(ev.t, ev, false)
      return
    }
    let ability = ev.ability
    if (this.isYou(ev.source) && ev.lane === "melee") {
      if (ability === "Strike" && this.strikeSkill) ability = this.strikeSkill
      else if (ability === "Kick" && this.kickSkill) ability = this.kickSkill
    }
    const stamped = { ...ev, ability }
    const opens = (friendly && !incoming) || (incoming && !friendly)
    const fight = this.ensureFight(ev.t, incoming ? null : ev.target, opens)
    this.recordDamage(this.session, stamped, friendly)
    if (!this.compact) this.recordDamage(this.zoneTally, stamped, friendly)
    if (incoming && !friendly) this.recordIncoming(this.session, stamped)
    if (incoming && !friendly && !this.compact) this.recordIncoming(this.zoneTally, stamped)
    if (fight) {
      this.recordDamage(fight, stamped, friendly)
      if (incoming && !friendly) this.recordIncoming(fight, stamped)
    }
    if (friendly && ev.lane !== "melee") this.considerProc(stamped, fight)
    this.noteRecent(ev.t, stamped, Boolean(fight))
    if (!this.compact) {
      const line = { t: ev.t, raw: fullLine(ev), who: this.classify(stamped.source, incoming && !friendly) }
      this.pushLine(this.session, line)
      this.pushLine(this.zoneTally, line)
      if (fight) this.pushLine(fight, line)
    }
  }

  private recordDamage(tally: Tally | null, ev: Extract<LogEvent, { kind: "damage" }>, friendly: boolean) {
    if (!tally) return
    if (this.compact && tally === this.session) {
      tally.touch(ev.t)
      if (friendly) this.extraDamage += ev.amount
      return
    }
    tally.touch(ev.t)
    const pet = this.isPetName(ev.source)
    const actor = this.actor(tally.actors, ev.source, pet, this.sourceKey(ev.source))
    actor.damage += ev.amount
    actor.hits++
    if (ev.crit) actor.crits++
    const ab = this.ability(actor, ev.ability, ev.lane)
    ab.damage += ev.amount
    if (ab.hits === 0 || ev.amount < ab.min) ab.min = ev.amount
    ab.hits++
    if (ev.crit) ab.crits++
    ab.max = Math.max(ab.max, ev.amount)
    if (friendly && shieldHit(ev.lane, ev.ability)) {
      ab.shield += ev.amount
      tally.shield += ev.amount
    }
    if (friendly && !this.compact) {
      const sec = Math.floor(ev.t / 1000)
      tally.timeline.set(sec, (tally.timeline.get(sec) || 0) + ev.amount)
      if (tally !== this.session) {
        this.pushMark(tally, { t: ev.t, lane: ev.ability, pet, kind: "hit", amount: ev.amount, raw: fullLine(ev) })
      }
      if (!this.charmedEver.has(keyOf(ev.target))) {
        const tk = keyOf(ev.target)
        let target = tally.targets.get(tk)
        if (!target) {
          target = { name: ev.target, playerDamage: 0, dead: false }
          tally.targets.set(tk, target)
        }
        target.playerDamage += ev.amount
      }
    }
  }

  private recordIncoming(tally: Tally, ev: Extract<LogEvent, { kind: "damage" }>) {
    if (this.compact && tally === this.session) {
      this.extraIncoming += ev.amount
      return
    }
    const actor = this.actor(tally.incoming, ev.source, false)
    actor.damage += ev.amount
    actor.hits++
    const ab = this.ability(actor, ev.ability, ev.lane)
    ab.damage += ev.amount
    ab.hits++
    ab.max = Math.max(ab.max, ev.amount)
  }

  private addHeal(ev: Extract<LogEvent, { kind: "heal" }>) {
    const friendly = this.friendly(ev.source)
    const fight = friendly ? this.fight && ev.t - this.fight.end <= QUIET_MS ? this.fight : null : null
    this.recordHeal(this.session, ev, friendly)
    if (!this.compact) this.recordHeal(this.zoneTally, ev, friendly)
    if (fight) this.recordHeal(fight, ev, friendly)
    if (friendly && ev.ability !== "Heal") this.considerProcHeal(ev, fight)
    this.noteRecent(ev.t, ev, Boolean(fight))
    if (!this.compact) {
      const line = { t: ev.t, raw: fullLine(ev), who: this.classify(ev.source, false) }
      this.pushLine(this.session, line)
      this.pushLine(this.zoneTally, line)
      if (fight) this.pushLine(fight, line)
    }
  }

  private recordHeal(tally: Tally | null, ev: Extract<LogEvent, { kind: "heal" }>, _friendly: boolean) {
    if (!tally) return
    if (this.compact && tally === this.session) {
      tally.touch(ev.t)
      tally.overheal += ev.overheal
      this.extraHealing += ev.amount
      return
    }
    tally.touch(ev.t)
    tally.overheal += ev.overheal
    const actor = this.actor(tally.actors, ev.source, this.isPetName(ev.source), this.sourceKey(ev.source))
    actor.healing += ev.amount
    const ab = this.ability(actor, ev.ability, ev.overTime ? "hot" : "heal")
    ab.healing += ev.amount
    if (ab.hits === 0 || ev.amount < ab.min) ab.min = ev.amount
    ab.hits++
    if (ev.crit) ab.crits++
    ab.max = Math.max(ab.max, ev.amount)
  }

  private addMiss(ev: Extract<LogEvent, { kind: "miss" }>) {
    let ability = titleAbility(ev.ability)
    if (this.isYou(ev.source)) {
      if (ability === "Strike" && this.strikeSkill) ability = this.strikeSkill
      else if (ability === "Kick" && this.kickSkill) ability = this.kickSkill
    }
    const friendly = this.friendly(ev.source)
    const incoming = this.isYouTarget(ev.target) || this.isPetName(ev.target)
    const fight = this.ensureFight(ev.t, ev.target, friendly)
    this.session.touch(ev.t)
    fight?.touch(ev.t)
    if (!this.compact) this.zoneTally.touch(ev.t)
    const apply = (tally: Tally | null) => {
      if (!tally) return
      if (this.compact && tally === this.session) return
      const pet = this.isPetName(ev.source)
      const actor = this.actor(tally.actors, ev.source, pet, this.sourceKey(ev.source))
      actor.misses++
      const ab = this.ability(actor, ability, "melee")
      ab.misses++
      if (!this.compact && tally !== this.session && friendly) {
        this.pushMark(tally, { t: ev.t, lane: ability, pet, kind: "miss", amount: 0, raw: fullLine(ev) })
      }
    }
    apply(this.session)
    if (!this.compact) apply(this.zoneTally)
    apply(fight)
    if (!this.compact) {
      const line = { t: ev.t, raw: fullLine(ev), who: this.classify(ev.source, incoming && !friendly) }
      this.pushLine(this.session, line)
      this.pushLine(this.zoneTally, line)
      if (fight) this.pushLine(fight, line)
    }
  }

  private addResist(ev: Extract<LogEvent, { kind: "resist" }>) {
    const yours = this.isYou(ev.target)
    const fight = yours ? this.ensureFight(ev.t, ev.source, true) : this.fight && ev.t - this.fight.end <= QUIET_MS ? this.fight : null
    this.session.touch(ev.t)
    fight?.touch(ev.t)
    if (!this.compact) this.zoneTally.touch(ev.t)
    const apply = (tally: Tally | null) => {
      if (!tally || !yours || this.compact) return
      const actor = this.actor(tally.actors, "You", false)
      const ab = this.ability(actor, ev.spell, "spell")
      ab.resists++
      if (tally !== this.session) {
        this.pushMark(tally, { t: ev.t, lane: ev.spell, pet: false, kind: "resist", amount: 0, raw: fullLine(ev) })
      }
    }
    if (!this.compact) {
      apply(this.session)
      apply(this.zoneTally)
      apply(fight)
      const line = { t: ev.t, raw: fullLine(ev), who: yours ? "you" as const : "incoming" as const }
      this.pushLine(this.session, line)
      this.pushLine(this.zoneTally, line)
      if (fight) this.pushLine(fight, line)
    }
  }

  private pushMark(tally: Tally, mark: TimelineMark) {
    if (tally.marks.length >= 20000) return
    tally.marks.push(mark)
  }

  private pushLine(tally: Tally | null, line: FightLine) {
    if (!tally || this.compact) return
    const cap = tally === this.session ? 800 : tally === this.zoneTally ? 20000 : 12000
    const lines = tally.lines
    lines.push(line)
    // Dropping one row at a time shifts the whole array. Trim in chunks.
    if (lines.length >= cap + 256) lines.splice(0, lines.length - cap)
  }

  private considerProc(ev: Extract<LogEvent, { kind: "damage" }>, fight: Tally | null) {
    if (ev.lane !== "spell" && ev.lane !== "dot") return
    const base = spellBase(ev.ability)
    const key = spellKey(base)
    const yours = this.isYou(ev.source)
    const pet = this.isPetName(ev.source)
    const link = linkForProc(this.links, base)
    const rule = this.ruleFor(base)
    if (!yours && !(pet && (link || rule))) return
    if (this.notProcs.has(key) && !rule) return
    const procRank = splitRank(ev.ability).rank
    if (yours && this.casts.has(key) && !sameNameProc(link, this.buffRanks, procRank) && !link?.strikeHeal) return
    const linked = procAttribution(link, link ? this.buffRanks.get(spellKey(link.buff)) ?? null : null, procRank)
    const sourceType = link ? linked.sourceType : rule?.sourceType ?? "unclassified"
    const trigger = link ? linked.trigger : rule?.trigger ?? null
    const note = link ? linked.note : rule?.note ?? "No cast of this name was seen. It stays unclassified until you map it."
    const inferred = Boolean(rule?.inferred || link?.inferred)
    this.addBoth(fight, base, sourceType, trigger, note, ev.amount, 0, procRank, inferred)
  }

  private considerProcHeal(ev: Extract<LogEvent, { kind: "heal" }>, fight: Tally | null) {
    const base = spellBase(ev.ability)
    const rule = this.ruleFor(base)
    const link = linkForProc(this.links, base)
    const fromYou = this.isYou(ev.source)
    const fromPet = this.isPetName(ev.source)
    if (!fromYou && !(fromPet && (rule || link))) return
    const procRank = splitRank(ev.ability).rank
    if (fromYou && this.casts.has(spellKey(base)) && !sameNameProc(link, this.buffRanks, procRank) && !link?.strikeHeal) return
    const linked = procAttribution(link, link ? this.buffRanks.get(spellKey(link.buff)) ?? null : null, procRank)
    const sourceType = link ? linked.sourceType : rule?.sourceType ?? "unclassified"
    const trigger = link ? linked.trigger : rule?.trigger ?? null
    const note = link ? linked.note : rule?.note ?? "A heal with no cast of this name."
    const inferred = Boolean(rule?.inferred || link?.inferred)
    this.addBoth(fight, base, sourceType, trigger, note, 0, ev.amount, procRank, inferred)
  }

  private addBoth(
    fight: Tally | null,
    name: string,
    sourceType: ProcSourceType,
    trigger: string | null,
    note: string,
    damage: number,
    healing: number,
    rank: number | null,
    inferred: boolean
  ) {
    this.addProc(this.session, name, sourceType, trigger, note, damage, healing, rank, inferred)
    if (fight && !this.compact) this.addProc(fight, name, sourceType, trigger, note, damage, healing, rank, inferred)
  }

  private mergeProc(row: ProcRow) {
    const key = spellKey(row.name)
    const existing = this.session.procs.get(key)
    if (!existing) {
      this.session.procs.set(key, { ...row, ranks: [...row.ranks] })
      return
    }
    existing.count += row.count
    existing.damage += row.damage
    existing.healing += row.healing
    for (const rank of row.ranks) if (!existing.ranks.includes(rank)) existing.ranks.push(rank)
  }

  private addProc(
    tally: Tally,
    name: string,
    sourceType: ProcSourceType,
    trigger: string | null,
    note: string,
    damage: number,
    healing: number,
    rank: number | null = null,
    inferred = false
  ) {
    const k = spellKey(name)
    let row = tally.procs.get(k)
    if (!row) {
      row = {
        name,
        sourceType,
        trigger,
        note,
        count: 0,
        damage: 0,
        healing: 0,
        ppm: 0,
        damageShare: 0,
        healShare: 0,
        editable: sourceType !== "buff" && sourceType !== "weapon",
        ranks: [],
        inferred
      }
      tally.procs.set(k, row)
    }
    if (inferred) row.inferred = true
    if (rank && !row.ranks.includes(rank)) row.ranks.push(rank)
    row.count++
    row.damage += damage
    row.healing += healing
    row.sourceType = sourceType
    row.trigger = trigger
    row.note = note
  }

  private noteRecent(t: number, ev: LogEvent, inFight: boolean) {
    this.recentEvents.push({ t, ev, inFight })
    const cutoff = t - PET_LOOKBACK_MS
    let index = this.recentStart
    const recent = this.recentEvents
    while (index < recent.length && recent[index].t < cutoff) index++
    // A stuck timestamp must not keep every line. 20k covers 5s at raid spam.
    const live = recent.length - index
    if (live > 20000) index = recent.length - 20000
    this.recentStart = index
    if (index > 512 && index * 2 > recent.length) {
      this.recentEvents = recent.slice(index)
      this.recentStart = 0
    }
    if (!this.compact && (ev.kind === "damage" || ev.kind === "heal" || ev.kind === "death")) {
      this.session.recent.push(ev.raw)
      if (this.session.recent.length > MAX_RECENT) this.session.recent.shift()
      if (this.fight) {
        this.fight.recent.push(ev.raw)
        if (this.fight.recent.length > MAX_RECENT) this.fight.recent.shift()
      }
    }
  }

  private playerDamage(tally: Tally): number {
    let n = 0
    for (const [k, a] of tally.actors) {
      if (this.isYou(a.name) || a.pet || this.pets.has(k)) n += a.damage
    }
    if (tally === this.session) n += this.extraDamage
    return n
  }

  private playerHealing(tally: Tally): number {
    let n = 0
    for (const [k, a] of tally.actors) {
      if (this.isYou(a.name) || a.pet || this.pets.has(k)) n += a.healing
    }
    if (tally === this.session) n += this.extraHealing
    return n
  }

  private incomingDamage(tally: Tally): number {
    let n = 0
    for (const a of tally.incoming.values()) n += a.damage
    if (tally === this.session) n += this.extraIncoming
    return n
  }

  private summarize(tally: Tally, id: number): FightSummary {
    const targets = [...tally.targets.values()].sort((a, b) => b.playerDamage - a.playerDamage)
    const top = targets[0]
    const named = top ? namedMatch(top.name) : null
    const damage = this.playerDamage(tally)
    const duration = Math.max(1000, tally.end - tally.start)
    const zone = this.zone
    return {
      id,
      label: top?.name || "Combat",
      zone: zone ? zoneLabel(zone) : "Unknown zone",
      kunark: zone?.kunark ?? false,
      named: named?.name ?? null,
      namedNote: named ? `${named.role}. ${named.source}` : null,
      start: tally.start,
      end: tally.end,
      duration,
      dps: damage / (duration / 1000),
      damage,
      healing: this.playerHealing(tally),
      incoming: this.incomingDamage(tally),
      kills: tally.kills
    }
  }

  private toDetail(tally: Tally, scope: "fight" | "session" | "zone", label: string): Detail {
    const damage = this.playerDamage(tally)
    const healing = this.playerHealing(tally)
    const duration = Math.max(1000, (tally.end || tally.start) - (tally.start || tally.end))
    const minutes = duration / 60000
    const actors = this.presentActors(tally)
    const you = actors.find((a) => a.you)
    const abilities = you ? you.abilities : []
    const procs = [...tally.procs.values()].map((p) => ({
      ...p,
      ppm: minutes > 0 ? p.count / minutes : p.count,
      damageShare: damage > 0 ? p.damage / damage : 0,
      healShare: healing > 0 ? p.healing / healing : 0
    })).sort((a, b) => b.damage + b.healing - (a.damage + a.healing))
    const targets = [...tally.targets.values()]
      .sort((a, b) => b.playerDamage - a.playerDamage)
      .slice(0, 8)
      .map((t) => ({ name: t.name, damage: t.playerDamage, named: namedMatch(t.name)?.name ?? null }))
    const zone = this.zone
    const seconds = [...tally.timeline.entries()].sort((a, b) => a[0] - b[0])
    const timeline = seconds.slice(-90).map(([sec, dmg]) => ({ t: sec * 1000, dps: dmg }))
    return {
      scope,
      label,
      zone: zone ? zoneLabel(zone) : "Unknown zone",
      kunark: zone?.kunark ?? false,
      duration,
      dps: damage / (duration / 1000),
      damage,
      healing,
      incoming: this.incomingDamage(tally),
      overheal: tally.overheal,
      absorbs: tally.absorbs,
      xpPct: tally.xpPct,
      kills: tally.kills,
      actors,
      incomingActors: [...tally.incoming.values()].map((a) => this.actorRow(a)).sort((a, b) => b.damage - a.damage).slice(0, 8),
      abilities,
      targets,
      procs,
      recent: tally.recent.slice(-12),
      timeline,
      shield: tally.shield,
      marks: tally === this.session ? [] : tally.marks.slice(),
      lines: tally.lines.slice()
    }
  }

  private presentActors(tally: Tally): ActorRow[] {
    const rows = [...tally.actors.values()].map((a) => this.actorRow(a))
    const pets = rows.filter((a) => a.pet && !a.you)
    const you = rows.find((a) => a.you)
    const others = rows.filter((a) => !a.you && !a.pet)
    const merged = this.mergeOwner(you, pets)
    const list = merged ? [merged, ...others] : others
    return list.sort((a, b) => b.damage - a.damage || b.healing - a.healing).slice(0, 12)
  }

  private mergeOwner(you: ActorRow | undefined, pets: ActorRow[]): ActorRow | null {
    if (!you && !pets.length) return null
    const base: ActorRow = you
      ? { ...you, pets: [] }
      : {
          name: this.character,
          damage: 0,
          healing: 0,
          hits: 0,
          crits: 0,
          misses: 0,
          pet: false,
          you: true,
          abilities: [],
          pets: []
        }
    for (const pet of pets) {
      base.damage += pet.damage
      base.healing += pet.healing
      base.hits += pet.hits
      base.crits += pet.crits
      base.misses += pet.misses
    }
    base.pets = pets
      .map((pet) => ({
        name: pet.name,
        damage: pet.damage,
        healing: pet.healing,
        hits: pet.hits,
        abilities: pet.abilities
      }))
      .sort((a, b) => b.damage - a.damage)
    return base
  }

  private actorRow(a: Actor): ActorRow {
    return {
      name: a.name,
      damage: a.damage,
      healing: a.healing,
      hits: a.hits,
      crits: a.crits,
      misses: a.misses,
      pet: a.pet || this.pets.has(keyOf(a.name)),
      you: this.isYou(a.name),
      pets: [],
      abilities: [...a.abilities.entries()]
        .map(([name, b]) => ({ name, ...b }))
        .sort((x, y) => y.damage + y.healing - (x.damage + x.healing) || y.resists + y.misses - (x.resists + x.misses))
        .slice(0, 24)
    }
  }
}

function detailFromSummary(fight: FightSummary): Detail {
  return {
    scope: "fight",
    label: fight.label,
    zone: fight.zone,
    kunark: fight.kunark,
    duration: fight.duration,
    dps: fight.dps,
    damage: fight.damage,
    healing: fight.healing,
    incoming: fight.incoming,
    overheal: 0,
    absorbs: 0,
    xpPct: 0,
    kills: fight.kills,
    actors: [],
    incomingActors: [],
    abilities: [],
    targets: fight.label && fight.label !== "Combat" ? [{ name: fight.label, damage: fight.damage, named: fight.named }] : [],
    procs: [],
    recent: [],
    timeline: [],
    shield: 0,
    marks: [],
    lines: []
  }
}

function sameNameProc(
  link: { sameName?: boolean; buff: string } | null,
  buffRanks: Map<string, number>,
  procRank: number | null
): boolean {
  if (!link?.sameName || procRank == null) return false
  const buffRank = buffRanks.get(spellKey(link.buff)) ?? null
  if (buffRank == null) return false
  return procRank < buffRank && procRank === Math.floor(buffRank / 2)
}

function escapeReg(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

function fullLine(ev: { stamp: string; raw: string }): string {
  return `[${ev.stamp}] ${ev.raw}`
}

function titleAbility(name: string): string {
  if (!name) return name
  return name.charAt(0).toUpperCase() + name.slice(1)
}

/** Non-melee lines in the sample logs are damage shields (thorns, flames, frost). Kicks stay skills. */
const NOT_SHIELD = new Set(["Kick", "Bash", "Slam", "Backstab", "Strike", "Frenzy", "Round Kick", "Flying Kick"])

function shieldHit(lane: string, ability: string): boolean {
  return lane === "nonmelee" && !NOT_SHIELD.has(ability)
}

export function formatCoin(copper: number): string {
  const plat = Math.floor(copper / 1000)
  const gold = Math.floor((copper % 1000) / 100)
  const silver = Math.floor((copper % 100) / 10)
  const rest = copper % 10
  const bits = []
  if (plat) bits.push(`${plat}p`)
  if (gold) bits.push(`${gold}g`)
  if (silver) bits.push(`${silver}s`)
  if (rest || bits.length === 0) bits.push(`${rest}c`)
  return bits.join(" ")
}
