import { activeAaTemplates, classKey, parseAaText, type AaMark, type LevelMark } from "./aa"
import { ARROW, BowWatch, addBow, bowFromSaved, bowSizes, cloneBow, copyBow, emptyBow, takeBow, type BowCount, type BowTally } from "./archery"
import { OldFights, type OldFight } from "./oldFights"
import { interpretEvent, linkForProc, procAttribution, type BuffProcIndex } from "./buffprocs"
import { charmBreakFromWorn, emitCharmBreak } from "./charm"
import type { ExaltCatalog } from "./exaltations"
import {
  EXALT_PAIR_MS,
  exaltAccepts,
  exaltCastLookbackMs,
  exaltFallsBackToCast,
  focusNote,
  lookupFocusEffect,
  type ExaltPairKind,
  type SpellHint
} from "./focusLookup"
import { looksLikePlayerName, possessivePetOwner, specialLane, type LogEvent, type ProcSourceType } from "./parse"
import { knownRaidName, raidKey, type RaidMention, type ZoneMark } from "./raids"
import { spellBase, spellKey, splitRank } from "./text"
import { keepInstance, namedMatch, preferZone, zoneLabel, type ZoneHit } from "./zones"
import { isWeaponAffinityStance } from "./weaponAffinity"
import { swingFromSecond, type ProcSwing } from "./procSwing"

/** Session or zone totals kept as numbers, so older history can merge without the raw lines. */
export interface TallySlice {
  actors: [string, ActorSnap][]
  incoming: [string, ActorSnap][]
  bow: BowTally | null
  bowSizes: [number, number][]
  procs: ProcRow[]
  procDamage: number
  procFires: number
  kills: number
  overheal: number
  absorbs: number
  shield: number
  xpPct: number
}

export interface ActorSnap {
  name: string
  damage: number
  healing: number
  hits: number
  crits: number
  misses: number
  pet: boolean
  sided: boolean
  charm: boolean
  abilities: [string, { damage: number; healing: number; hits: number; crits: number; misses: number; max: number; min: number; resists: number; shield: number; lands: number; lane: string; bossLands: number; bossResists: number }][]
}

export interface HistorySlice {
  fights: FightSummary[]
  /** Bow counts for those fights, keyed by the summary id in this slice. */
  fightBows?: Record<string, { bow: BowTally; sizes: [number, number][] }>
  /** The same stretch as 1.1.11 drew it. Only while old edits still need matching. */
  oldFights?: OldFight[]
  damage: number
  healing: number
  incoming: number
  sessionTally?: TallySlice
  zoneTally?: TallySlice
  procDamage?: number
  procFires?: number
  /** Combat time of the oldest fights, whose summaries were dropped at the cap. */
  droppedMs?: number
  droppedAffinityWith?: number
  droppedAffinityWithout?: number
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
  /** Pet ownership learned in this pass, so Tells can hide short names after older history merges. */
  petOwners?: [string, string][]
  pets?: string[]
  toldYours?: string[]
}

/** A one-level death ding is not Reincarnation. A reset to 1–2, or a drop of 5+, is. */
export function looksLikeReincarnation(previous: number, next: number): boolean {
  if (next >= previous) return false
  return next <= 2 || previous - next >= 5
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
  /** Times it landed. A run of DoT ticks on one mob is one landing. */
  lands: number
  /** The part of `lands` and `resists` that was on a raid boss. */
  bossLands: number
  bossResists: number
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

export type ActorRole = "player" | "pet" | "npc"

export interface ActorRow {
  name: string
  damage: number
  healing: number
  hits: number
  crits: number
  misses: number
  pet: boolean
  you: boolean
  /** Player, their pet, or an NPC. `you` and `pet` stay for older callers. */
  role: ActorRole
  abilities: AbilityRow[]
  pets: PetSlice[]
  /** True when this row is damage dealt while the NPC was charmed. */
  charm?: boolean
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
  /** The same after a restart: when the fight opened, and on what. Merges and deletes are saved under it. */
  key: string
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
  /** Arrows you shot, misses included. Kept on a pruned or history summary so Bows can still list the fight. */
  arrows: number
  /** In-combat milliseconds with Weapon Affinity. Kept when the fight is pruned or exported. */
  affinityWithMs?: number
  affinityWithoutMs?: number
}

/** How many recent hits each proc row keeps for its detail list. */
export const PROC_RECENT_CAP = 20

export interface ProcHit {
  t: number
  target: string
  /** Damage or healing. Zero for a resist or an invocation line. */
  amount: number
  crit: boolean
  kind: "damage" | "heal" | "resist" | "line"
  /** A damage or heal over time tick. Later ticks of one landing are not new fires. */
  tick?: boolean
  /** Paired spell for an exaltation line. Kept off `target` so the recent table stays a target. */
  spell?: string
}

export interface SpellTries {
  name: string
  lands: number
  resists: number
  /** The part of each that was on a raid boss. */
  bossLands: number
  bossResists: number
}

export interface ProcRow {
  name: string
  /** Who the proc came from: your character's name, or a pet's name. */
  owner: string
  ownerKind: "you" | "pet"
  sourceType: ProcSourceType
  trigger: string | null
  note: string
  /** Log lines for it: every hit and tick, resists, and lines with no number. */
  count: number
  /** Damage or heal lines that landed. */
  hits: number
  /** Times it went off, landed or resisted. A run of DoT ticks is one, and lines with no number are left out. */
  fires: number
  /** "Target resisted your …" lines for this proc. Only your own spells use that wording, so pet rows stay at zero. */
  resists: number
  /** The part of `fires`, `resists`, and `damage` that was on a raid boss. */
  bossFires: number
  bossResists: number
  bossDamage: number
  crits: number
  /** Largest single damage or heal. */
  max: number
  /** Newest last, at most PROC_RECENT_CAP. */
  recent: ProcHit[]
  /** Ranks seen on the proc spell itself, not the buff that grants it. */
  ranks: number[]
  inferred: boolean
  damage: number
  healing: number
  /** Catalog focus effect for an exaltation item, when the lookup found one. */
  effect?: string | null
  /** Fires per minute. */
  ppm: number
  damageShare: number
  healShare: number
  editable: boolean
  /** Fires while Weapon Affinity was the active stance. */
  affinityWithFires?: number
  affinityWithoutFires?: number
  affinityWithDamage?: number
  affinityWithoutDamage?: number
  affinityWithHealing?: number
  affinityWithoutHealing?: number
  meleeFires?: number
  rangedFires?: number
  unknownSwingFires?: number
  swing?: "melee" | "ranged" | "mixed" | "unknown"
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

/** Your damage and your pets', split by where it came from. */
export interface DamageLanes {
  melee: number
  archery: number
  /** Spells and DoTs you cast. Procs are taken out. */
  spells: number
  procs: number
  shields: number
  other: number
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
  lanes: DamageLanes
  procFires: number
  /** Your damage spells that landed or were resisted. A slow or a mez has no landing line, so it is left out. */
  spellLands: number
  spellResists: number
  /** Your damage spells one by one, procs included. */
  spells: SpellTries[]
  /** Your arrows and the procs that came with them. Null when you shot none. */
  bow: BowTally | null
  /** Fights in this view, and how many still have their lines. Older ones keep totals only. */
  coverage: { fights: number; detailed: number; duration: number }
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
  lands: number
  lane: string
  bossLands: number
  bossResists: number
}

interface Actor {
  name: string
  damage: number
  healing: number
  hits: number
  crits: number
  misses: number
  pet: boolean
  /** Hit a mob or healed someone. Used only to tell a player name from a mob. */
  sided: boolean
  /** Damage recorded while this NPC was charmed. Kept off later fights against the same name. */
  charm: boolean
  abilities: Map<string, Bucket>
}

interface TargetInfo {
  name: string
  playerDamage: number
  dead: boolean
  /** Last hit or swing by or at this name. A mob that left without a death line goes stale. */
  last: number
}

class Tally {
  id = 0
  zone: ZoneHit | null = null
  opener = ""
  /** Same-second fights on the same opener. 1 for the first pull of that name in that second. */
  seq = 1
  procDamage = 0
  procFires = 0
  /** Last tick or hit per ability and target, to tell a new landing from the next tick. */
  private landed = new Map<string, number>()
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
  /** In-combat milliseconds with Weapon Affinity as the active stance. */
  affinityWithMs = 0
  /** In-combat milliseconds without Weapon Affinity, including time before the first stance line. */
  affinityWithoutMs = 0
  timeline = new Map<number, number>()
  recent: string[] = []
  marks: TimelineMark[] = []
  lines: FightLine[] = []
  shield = 0
  bow: BowCount | null = null

  touch(t: number) {
    if (!this.start || t < this.start) this.start = t
    if (t > this.end) this.end = t
  }

  /** A direct hit is always a landing. A tick is one only when the last was too long ago to be the same DoT. */
  landing(key: string, t: number, tick: boolean): boolean {
    const last = this.landed.get(key)
    this.landed.set(key, t)
    return !tick || last === undefined || t - last > TICK_RUN_MS
  }
}

/** Ticks come every 6 seconds. The slack covers a late line. */
const TICK_RUN_MS = 9000
/** Pruned fights keep a negative id that still points back at the live one. */
const PRUNED_ID = 10_000_000

const QUIET_MS = 12000
/** An engaged mob nobody has traded blows with for this long no longer holds the fight open. */
/**
 * A living target holds its fight open this long after its last swing. The log never says a mob fled,
 * reset, or was left behind, so some limit is needed or one of those joins pulls for the rest of the
 * session. A minute covers a mesmerized or ignored add. One left alone for longer starts a new fight.
 */
const TARGET_STALE_MS = 60_000
/** Older fights than this keep only their damage and combat time. */
const FIGHT_SUMMARY_CAP = 4000
const PET_LOOKBACK_MS = 5000
const MAX_RECENT = 40
/** A new play session starts after this much silence between timestamped log lines. */
export const PLAY_GAP_MS = 30 * 60 * 1000
const LOOT_CAP = 5000

function keyOf(name: string): string {
  return name.toLowerCase()
}

/** A charm and the mob it is on. Names are lowercase, and an empty target means none is known. */
interface Charm {
  target: string
  /** It names its targets in tells, so an unannounced one is not taken on trust. */
  told: boolean
  /** Its last swing at the target. */
  t: number
}

/** What one fight had counted when Reset fight was pressed. */
interface FightBase {
  procs: Map<string, ProcRow>
  affinity: { with: number; without: number }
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
  /** Bumps whenever a loot row is added, trimmed, or rewritten in place. */
  lootRevision = 0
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
  /** Pets that told you they are attacking. That tell is only yours, and a later leader line cannot undo it. */
  private readonly toldYours = new Set<string>()
  /** Lowercased pet name -> "You" or the other player's name. */
  private readonly petOwners = new Map<string, string>()
  /** Lowercased player names from you, /who, group and raid, tells, and pet owners. */
  private readonly knownPlayers = new Set<string>()
  /** Players seen in /who, the group, or as a pet owner. A tell alone does not confirm one. */
  private readonly confirmedPlayers = new Set<string>()
  /** Lowercased names that own at least one pet. */
  private readonly ownerKeys = new Set<string>()
  /** Lowercased names that were fought. A one-word name in here is a mob. */
  private readonly mobTargets = new Set<string>()
  /** Charm breaks seen in this log. Wording is unverified; see src/shared/charm.ts. */
  charmBreaks: { t: number; name: string | null; raw: string }[] = []
  private links: BuffProcIndex
  /** NPCs currently charmed. Damage they deal counts for the owner. */
  private charmed = new Map<string, Charm>()
  /** When you, a summoned pet, or another ally last traded blows with each mob. Charms do not count. */
  private engaged = new Map<string, number>()
  /** The last death line, so callers can ask about it after the charm that made the kill has ended. */
  private lastDeath: { victim: string; killer: string; credited: boolean } | null = null
  private oldFights: OldFights | null = null
  private olderFights: OldFight[] = []
  /** Bumps when a pet is claimed or released, so tell hiding can refresh without scanning combat. */
  petRevision = 0

  private session = new Tally()
  private zoneTally = new Tally()
  /** Proc-window Zone totals. Reset Zone clears these and leaves Breakdown's zone tally alone. */
  private zoneWindow = new Tally()
  /** Proc-window Session totals. Reset Session clears these and leaves the whole-log session alone. */
  private sessionWindow = new Tally()
  private zoneWindowMs = 0
  private sessionWindowMs = 0
  private zoneWindowFrom = 0
  private sessionWindowFrom = 0
  /** Reset fight: the totals each part of the selected fight had then. Kept until another fight is reset. */
  private fightWindowReset: { id: number; t: number; parts: Map<number, FightBase> } | null = null
  private fights: Tally[] = []
  private fight: Tally | null = null
  private fightId = 0
  /** Combat time of fights whose lines were dropped but whose hits are still in the session tables. */
  private prunedMs = 0
  private pendingXp: { pct: number; t: number } | null = null
  private recentEvents: { t: number; ev: LogEvent; inFight: boolean }[] = []
  private recentStart = 0
  private rules: Map<string, ProcRule>
  private compact = false
  private prefixFights: FightSummary[] = []
  /** Bow counts for fights whose lines were dropped. */
  private prefixBow = new Map<number, BowCount>()
  /** Combat time of summaries dropped at the cap. Their damage stays in the totals, so the clock must too. */
  private droppedMs = 0
  /** Compact passes keep no session actors, so a pet's hits wait here until something claims it. */
  private unclaimed = new Map<string, number>()
  private extraDamage = 0
  private extraHealing = 0
  private extraIncoming = 0
  private exaltCatalog: ExaltCatalog | null = null
  private spellTypes = new Map<string, SpellHint>()
  private spellbladeSpells = new Set<string>()
  private affinityOn = false
  private affinitySliceFrom = 0
  private zoneAffinity = { with: 0, without: 0 }
  private droppedAffinity = { with: 0, without: 0 }
  private sessionAffinity = { with: 0, without: 0 }
  private swingT = -1
  private swingMelee = false
  private swingArrow = false
  private pendingSwings: { t: number; key: string; tallies: Tally[] }[] = []
  /** After the launch read, Session counts only procs from live play. Zone keeps the current visit. */
  private sessionLive = true
  private lastYouCast: { t: number; spell: string } | null = null
  private pendingExalt: PendingExalt[] = []
  private bowWatch = new BowWatch()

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

  constructor(character: string, rules: ProcRule[], links?: BuffProcIndex, notProcs?: Iterable<string>, exaltCatalog?: ExaltCatalog | null) {
    this.character = character || "You"
    this.youKey = this.character.toLowerCase()
    this.warderRe = new RegExp(`^${escapeReg(this.character)}\`s warder$`, "i")
    this.knownPlayers.add("you")
    this.knownPlayers.add(this.youKey)
    this.confirmedPlayers.add("you")
    this.confirmedPlayers.add(this.youKey)
    this.rules = new Map()
    for (const rule of rules) this.rememberRule(rule)
    this.links = links ?? { byProc: new Map(), byBuff: new Map(), fades: new Map(), castable: new Set() }
    this.notProcs = new Set([...(notProcs || [])].map((name) => spellKey(name)))
    this.exaltCatalog = exaltCatalog ?? null
  }

  setExaltCatalog(catalog: ExaltCatalog | null) {
    this.exaltCatalog = catalog
  }

  setSpellTypes(types: Map<string, SpellHint> | null) {
    this.spellTypes = types ?? new Map()
  }

  /** Wiki Spellblade-compatible spell names. Used only while that invocation is active. */
  setSpellbladeSpells(names: Iterable<string>) {
    this.spellbladeSpells = new Set([...names].map((name) => spellKey(name)))
  }

  /** Hold Session empty until the launch read finishes. Zone still follows the log's current visit. */
  pauseSessionWindow() {
    this.sessionLive = false
  }

  /** Launch read is done. Session starts empty and counts from here. */
  beginLiveProcWindow() {
    this.sessionLive = true
    this.sessionWindow = new Tally()
    this.sessionWindowMs = 0
    this.sessionAffinity = { with: 0, without: 0 }
    this.sessionWindowFrom = this.fight ? (this.lastEventT || this.fight.end || this.fight.start) : 0
    this.bumpRevision()
  }

  /** Test hook: unsettled same-second proc fires still waiting for the second to end. */
  pendingSwingCount(): number {
    return this.pendingSwings.length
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
    this.expirePendingExaltations(t)
  }

  setLinks(links: BuffProcIndex) {
    this.bumpRevision()
    this.links = links
  }

  exportHistory(): HistorySlice {
    this.expirePendingExaltations(this.lastEventT, true)
    this.closeFight()
    return {
      fights: this.prefixFights.map((fight) => ({ ...fight })),
      fightBows: Object.fromEntries([...this.prefixBow.entries()].map(([id, bow]) => [String(id), { bow: copyBow(bow), sizes: bowSizes(bow) }])),
      oldFights: this.tracedFights(),
      damage: this.playerDamage(this.session),
      healing: this.playerHealing(this.session),
      incoming: this.incomingDamage(this.session),
      sessionTally: this.exportTally(this.session),
      zoneTally: this.exportTally(this.zoneTally),
      procDamage: this.session.procDamage,
      procFires: this.session.procFires,
      droppedMs: this.droppedMs,
      droppedAffinityWith: this.droppedAffinity.with,
      droppedAffinityWithout: this.droppedAffinity.without,
      xpPct: this.session.xpPct,
      kills: this.session.kills,
      coinCopper: this.coinCopper,
      loot: this.loot.map((row) => ({ ...row })),
      procs: [...this.session.procs.values()].map(copyProc),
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
      playOpenedBy: this.openedBy,
      petOwners: [...this.petOwners.entries()],
      pets: [...this.pets],
      toldYours: [...this.toldYours]
    }
  }

  /** Merge an older pass. A newer /who, level, or zone already on this session is left as it is. */
  absorbHistory(slice: HistorySlice) {
    this.bumpRevision()
    const base = this.prefixFights.length
    const used = new Set(this.fightSummaries().map((fight) => fight.key))
    const older = slice.fights.map((fight, i) => {
      const key = this.freeFightKey(fight.key, fight.start, used)
      used.add(key)
      return { ...fight, id: -(base + i + 1), key }
    })
    this.prefixFights = [...older, ...this.prefixFights]
    if (slice.fightBows) {
      for (const [i, fight] of older.entries()) {
        const saved = slice.fightBows[String(slice.fights[i].id)]
        if (saved) this.prefixBow.set(fight.id, bowFromSaved(saved.bow, saved.sizes))
      }
    }
    if (slice.oldFights) this.olderFights = [...slice.oldFights, ...this.olderFights]
    if (slice.sessionTally) this.absorbTally(this.session, slice.sessionTally)
    else {
      this.extraDamage += slice.damage
      this.extraHealing += slice.healing
      this.extraIncoming += slice.incoming
    }
    if (slice.zoneTally && !this.zoneMarks.length) this.absorbTally(this.zoneTally, slice.zoneTally)
    this.droppedMs += slice.droppedMs ?? 0
    this.droppedAffinity.with += slice.droppedAffinityWith ?? 0
    this.droppedAffinity.without += slice.droppedAffinityWithout ?? 0
    this.session.xpPct += slice.xpPct
    this.session.kills += slice.kills
    this.coinCopper += slice.coinCopper
    this.takeOlderLoot(slice)
    if (!slice.sessionTally) for (const proc of slice.procs) this.mergeProc(proc)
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
    this.absorbPetNames(slice)
  }

  /** Older history can be the only place a short pet announced itself. Newer ownership wins. */
  private absorbPetNames(slice: HistorySlice) {
    let changed = false
    for (const [name, owner] of slice.petOwners || []) {
      if (!name || this.petOwners.has(name)) continue
      this.petOwners.set(name, owner)
      changed = true
    }
    const claimedByOther = (name: string) => {
      const owner = this.petOwners.get(name)
      return Boolean(owner && owner !== "You")
    }
    for (const name of slice.pets || []) {
      if (!name || this.pets.has(name) || claimedByOther(name)) continue
      this.pets.add(name)
      changed = true
    }
    for (const name of slice.toldYours || []) {
      if (!name || this.toldYours.has(name) || claimedByOther(name)) continue
      this.toldYours.add(name)
      changed = true
    }
    if (changed) this.petRevision += 1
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
      let rewritten = false
      for (const row of this.loot) {
        if (row.sessionId === 1 && row.sessionStart !== slice.playSessionStart) {
          row.sessionStart = slice.playSessionStart
          rewritten = true
        }
      }
      if (rewritten) this.lootRevision++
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
    this.lootRevision++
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
    let filled = false
    for (const row of this.loot) {
      if (this.loginSessions.has(row.sessionId)) break
      if (row.zone) break
      row.zone = label
      filled = true
    }
    if (filled) this.lootRevision++
  }

  private trimLoot() {
    if (this.loot.length > LOOT_CAP) {
      this.loot.splice(0, this.loot.length - LOOT_CAP)
      this.lootRevision++
    }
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
      this.closeFight()
      this.dropCharms()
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
    const key = spellKey(rule.name)
    for (const tally of [this.session, this.zoneTally, this.zoneWindow, this.sessionWindow, ...this.fights]) {
      for (const row of tally.procs.values()) {
        if (spellKey(row.name) !== key) continue
        row.sourceType = rule.sourceType
        row.trigger = rule.trigger
        row.note = rule.note
      }
    }
  }

  ingest(events: LogEvent[]) {
    for (const ev of events) this.apply(ev)
  }

  /** Also work out the fights as 1.1.11 drew them, to match edits saved back then. Call before any line. */
  traceOldFights() {
    this.oldFights = new OldFights((name) => this.friendly(name), (name) => this.isYouTarget(name), this.compact)
  }

  /** The old fights read so far, oldest first. Empty when they are not being traced. */
  tracedFights(): OldFight[] {
    return [...this.olderFights, ...(this.oldFights?.fights ?? [])]
  }

  get tracingOldFights(): boolean {
    return this.oldFights !== null
  }

  endOldFights() {
    this.oldFights = null
    this.olderFights = []
  }

  apply(ev: LogEvent) {
    this.bumpRevision()
    ev = interpretEvent(ev, this.links, this.buffRanks)
    this.fold(ev)
    this.oldFights?.note(ev)
  }

  private fold(ev: LogEvent) {
    this.touchClock(ev.t, ev.kind === "login")
    this.advanceSwingSecond(ev.t)
    this.capAffinityIdle(ev.t)
    this.expirePendingExaltations(ev.t)
    if (ev.kind === "login") {
      this.expirePendingExaltations(ev.t, true)
      this.closeFight()
      this.dropCharms()
      return
    }
    if (ev.kind === "instance-create" || ev.kind === "instance-add" || ev.kind === "instance-remove" || ev.kind === "instance-invite" || ev.kind === "crawl-complete" || ev.kind === "raid-instance") {
      return
    }
    if (ev.kind === "zone") {
      this.expirePendingExaltations(ev.t, true)
      this.closeFight()
      this.dropCharms()
      this.zone = ev.zone
      this.zoneTally = new Tally()
      this.clearZoneWindow()
      this.noteZone(ev.t, ev.zone)
      return
    }
    if (ev.kind === "stance") {
      this.noteAffinity(ev.t, isWeaponAffinityStance(ev.name))
      this.stance = ev.name
      return
    }
    if (ev.kind === "invocation") {
      this.invocation = ev.name
      const rule = this.ruleFor(ev.name)
      const note = rule?.note || "Invocation. The log records the recitation, not a separate proc hit."
      this.addBoth(this.fight, rule?.name || ev.name, "invocation", rule?.trigger ?? null, note, 0, 0, null, false, this.youFire(ev.t, "", "line"))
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
      if (this.level !== null && looksLikeReincarnation(this.level, ev.level)) {
        this.reincarnated = true
      }
      this.previousLevel = this.level
      this.level = ev.level
      this.noteLevel(ev.t, ev.level, this.whoClasses)
      return
    }
    if (ev.kind === "who") {
      if (ev.name) this.notePlayer(ev.name)
      if (this.isYou(ev.name) && !ev.anonymous && ev.classes.length) {
        if (ev.level) this.level = ev.level
        if (ev.race) this.race = ev.race
        this.whoClasses = ev.classes
        const nextZone = preferZone(ev.zone, ev.shortName)
        if (nextZone) this.zone = keepInstance(this.zone, nextZone)
        if (ev.level) this.noteLevel(ev.t, ev.level, ev.classes)
      }
      return
    }
    if (ev.kind === "player-seen") {
      this.notePlayer(ev.name)
      return
    }
    if (ev.kind === "tell") {
      const other = ev.direction === "out" ? ev.to : ev.from
      if (looksLikePlayerName(other)) this.notePlayer(other, false)
      return
    }
    if (ev.kind === "pet") {
      this.assignPet(ev.name, ev.owner, ev.via, ev.t, ev.target)
      return
    }
    if (ev.kind === "proc-fire") return
    if (ev.kind === "cast" && this.isYou(ev.source)) {
      this.casts.add(spellKey(ev.base))
      if (ev.rank) {
        const prev = this.buffRanks.get(spellKey(ev.base)) ?? 0
        if (ev.rank > prev) this.buffRanks.set(spellKey(ev.base), ev.rank)
      }
      this.lastYouCast = { t: ev.t, spell: ev.spell }
      this.pairPendingExaltations({ t: ev.t, kind: "cast", spell: ev.spell })
      return
    }
    if (ev.kind === "exaltation") {
      this.recordExaltation(ev)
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
      this.lootRevision++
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
      const credited = this.friendlyKill(ev.killer, k, ev.t)
      this.lastDeath = { victim: ev.victim, killer: ev.killer, credited }
      if (credited) {
        this.session.kills++
        if (fight) fight.kills++
      }
      // Your charm sent at a mob with its own name: the one your side killed is the other one.
      const other = this.charmed.get(k)?.target === k && this.killedByYourSide(ev.killer, k)
      this.engaged.delete(k)
      for (const charm of this.charmed.values()) if (charm.target === k) charm.target = ""
      if (this.isYou(ev.victim) || this.isYouTarget(ev.victim)) {
        this.closeFight()
        this.dropCharms()
      } else if (this.charmed.has(k) && !other) {
        // It may be another mob like it, but a charm that lives tells you again at its next target.
        this.releaseCharm(k)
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
      if (this.isYou(ev.source)) this.pairPendingExaltations({ t: ev.t, kind: "heal", spell: ev.ability })
      return
    }
    if (ev.kind === "level-down") {
      this.previousLevel = this.level
      if (ev.level != null) this.level = ev.level
      else if (this.level !== null && this.level > 1) this.level = this.level - 1
      if (this.level != null) this.noteLevel(ev.t, this.level, this.whoClasses)
      return
    }
    if (ev.kind === "damage") {
      this.addDamage(ev)
      if (this.isYou(ev.source) && (ev.lane === "spell" || ev.lane === "dot")) {
        this.pairPendingExaltations({ t: ev.t, kind: "damage", spell: ev.ability, lane: ev.lane })
      }
    }
  }

  fightSummaries(): FightSummary[] {
    this.expirePendingExaltations(this.lastEventT)
    const live = this.fights.map((f) => this.summarize(f, f.id))
    return this.prefixFights.length ? [...this.prefixFights, ...live] : live
  }

  /** The fight that is still open, if the last hit has not gone quiet. */
  /** Combat time of fights too old to list. Add it to the listed fights before dividing whole-log damage. */
  get droppedFightMs(): number {
    return this.droppedMs
  }

  openFightId(): number | null {
    if (!this.fight) return null
    return this.fight.id || null
  }

  /** Keep a history fight key from colliding with a same-second pull already numbered in the tail. */
  private freeFightKey(key: string, start: number, used: Set<string>): string {
    if (!used.has(key)) return key
    const opener = legacyOpener(key)
    let seq = 1
    while (used.has(`${start}|${opener}|${seq}`)) seq++
    return `${start}|${opener}|${seq}`
  }

  private nextFightSeq(start: number, opener: string): number {
    let n = 0
    for (const fight of this.prefixFights) {
      if (fight.start === start && legacyOpener(fight.key) === opener) n++
    }
    for (const fight of this.fights) {
      if (fight.start === start && fight.opener === opener) n++
    }
    return n + 1
  }

  private exportTally(tally: Tally): TallySlice {
    return {
      actors: [...tally.actors.entries()].map(([key, actor]) => [key, snapActor(actor)]),
      incoming: [...tally.incoming.entries()].map(([key, actor]) => [key, snapActor(actor)]),
      bow: tally.bow ? copyBow(tally.bow) : null,
      bowSizes: tally.bow ? bowSizes(tally.bow) : [],
      procs: [...tally.procs.values()].map(copyProc),
      procDamage: tally.procDamage,
      procFires: tally.procFires,
      kills: tally.kills,
      overheal: tally.overheal,
      absorbs: tally.absorbs,
      shield: tally.shield,
      xpPct: tally.xpPct
    }
  }

  private absorbTally(tally: Tally, slice: TallySlice) {
    joinActors(tally.actors, actorsFromSnap(slice.actors))
    joinActors(tally.incoming, actorsFromSnap(slice.incoming))
    if (slice.bow) addBow((tally.bow ??= emptyBow()), bowFromSaved(slice.bow, slice.bowSizes))
    tally.procDamage += slice.procDamage
    tally.procFires += slice.procFires
    tally.overheal += slice.overheal
    tally.absorbs += slice.absorbs
    tally.shield += slice.shield
    for (const proc of slice.procs) {
      const key = procKey(proc.ownerKind, proc.owner, proc.name)
      const existing = tally.procs.get(key)
      if (!existing) tally.procs.set(key, copyProc(proc))
      else addProcRow(existing, proc, true)
    }
  }

  private addSummaryBow(detail: Detail, fight: FightSummary) {
    const bow = this.prefixBow.get(fight.id)
    if (!bow) return
    const have = detail.bow ? bowFromSaved(detail.bow, []) : emptyBow()
    addBow(have, bow)
    detail.bow = copyBow(have)
  }

  private takeSummaryBow(detail: Detail, fight: FightSummary) {
    const bow = this.prefixBow.get(fight.id)
    if (!detail.bow || !bow) return
    const have = bowFromSaved(detail.bow, [])
    takeBow(have, bow)
    detail.bow = have.hits || have.misses ? copyBow(have) : null
  }

  /** Pruned summaries drop arrow sizes, so min/max come back from the fights that remain. */
  private restoreBowRange(detail: Detail, gone: ReadonlySet<number>) {
    if (!detail.bow?.hits) return
    let min = Infinity
    let max = 0
    const consider = (bow: BowCount | null | undefined) => {
      if (!bow?.hits) return
      min = Math.min(min, bow.min)
      max = Math.max(max, bow.max)
    }
    for (const [id, bow] of this.prefixBow) if (!gone.has(id)) consider(bow)
    for (const fight of this.fights) if (!gone.has(fight.id)) consider(fight.bow)
    if (min !== Infinity) {
      detail.bow.min = min
      detail.bow.max = max
    }
  }

  private detailFromKept(fight: FightSummary): Detail {
    const detail = detailFromSummary(fight)
    const bow = this.prefixBow.get(fight.id)
    if (bow) {
      detail.bow = copyBow(bow)
      detail.lanes = { ...detail.lanes, archery: bow.damage }
    }
    return detail
  }

  /** The id a fight has now. Its lines may have been dropped since the id was handed out. */
  resolveId(id: number): number {
    if (id <= 0 || this.fights.some((fight) => fight.id === id)) return id
    const pruned = -(PRUNED_ID + id)
    return this.prefixFights.some((fight) => fight.id === pruned) ? pruned : id
  }

  /** Several fights as one. The clock is their combat time added up, so the gaps between them do not count. */
  detailOf(ids: readonly number[], label: string, lean = false): Detail {
    const tallies: Tally[] = []
    const older: FightSummary[] = []
    for (const id of new Set(ids.map((row) => this.resolveId(row)))) {
      const live = this.fights.find((fight) => fight.id === id)
      const past = live ? null : this.prefixFights.find((fight) => fight.id === id)
      if (live) tallies.push(live)
      else if (past) older.push(past)
    }
    const spans = tallies.map((tally) => Math.max(1000, tally.end - tally.start))
    const detailed = spans.reduce((sum, ms) => sum + ms, 0)
    const detail = this.toDetail(joinTallies(tallies, lean), "fight", label)
    detail.duration = Math.max(1000, detailed + older.reduce((sum, fight) => sum + fight.duration, 0))
    for (const fight of older) {
      detail.damage += fight.damage
      detail.healing += fight.healing
      detail.incoming += fight.incoming
      detail.kills += fight.kills
      this.addSummaryBow(detail, fight)
    }
    detail.dps = detail.damage / (detail.duration / 1000)
    detail.coverage = { fights: tallies.length + older.length, detailed: tallies.length, duration: detailed }
    for (const proc of detail.procs) proc.ppm = detailed > 0 ? proc.fires / (detailed / 60000) : 0
    const zones = [...new Set([...tallies.map((tally) => (tally.zone ? zoneLabel(tally.zone) : "Unknown zone")), ...older.map((fight) => fight.zone)])]
    if (zones.length) detail.zone = zones.length === 1 ? zones[0] : `${zones.length} zones`
    return detail
  }

  /** The whole log with some fights taken out of every total. Highest hits stay as they were, except for arrows. */
  sessionWithout(ids: readonly number[]): Detail {
    const gone = new Set(ids.map((id) => this.resolveId(id)))
    const cut = this.fights.filter((fight) => gone.has(fight.id))
    const older = this.prefixFights.filter((fight) => gone.has(fight.id))
    const tally = joinTallies([this.session], true)
    for (const fight of cut) takeOut(tally, fight)
    const detail = this.toDetail(tally, "session", "Whole log")
    for (const fight of older) {
      detail.damage = Math.max(0, detail.damage - fight.damage)
      detail.healing = Math.max(0, detail.healing - fight.healing)
      detail.incoming = Math.max(0, detail.incoming - fight.incoming)
      detail.kills = Math.max(0, detail.kills - fight.kills)
      this.takeSummaryBow(detail, fight)
    }
    this.restoreBowRange(detail, gone)
    detail.dps = detail.damage / (detail.duration / 1000)
    detail.coverage.fights -= cut.length + older.length
    detail.coverage.detailed -= cut.length
    detail.coverage.duration -= cut.reduce((sum, fight) => sum + Math.max(1000, fight.end - fight.start), 0)
    return detail
  }

  detail(id: number | "session" | "zone"): Detail {
    this.expirePendingExaltations(this.lastEventT)
    if (id === "zone") {
      const name = this.zone ? zoneLabel(this.zone) : "This zone"
      return this.toDetail(this.zoneTally, "zone", `Zone overall · ${name}`)
    }
    if (id === "session") return this.toDetail(this.session, "session", "Whole log")
    if (id < 0) {
      const older = this.prefixFights.find((fight) => fight.id === id)
      if (older) return this.detailFromKept(older)
      return this.toDetail(this.session, "session", "Whole log")
    }
    const fight = this.fights.find((row) => row.id === id)
    if (!fight && this.resolveId(id) !== id) return this.detail(this.resolveId(id))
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
    mark(this.zoneTally)
    if (this.fight) mark(this.fight)
    this.extraDamage += this.unclaimed.get(k) ?? 0
    this.unclaimed.delete(k)
    for (let i = this.recentStart; i < this.recentEvents.length; i++) {
      const row = this.recentEvents[i]
      if (row.t < t - PET_LOOKBACK_MS || row.inFight) continue
      if (row.ev.kind === "damage" && keyOf(row.ev.source) === k) {
        this.ensureFight(row.ev.t, row.ev.target, true)
        this.recordDamage(this.fight, row.ev, true)
        row.inFight = true
      } else if (row.ev.kind === "heal" && keyOf(row.ev.source) === k) {
        if (this.fight) this.recordHeal(this.fight, row.ev, true, false)
        row.inFight = true
      }
    }
  }

  /** A death line counts as your kill when you or your pet landed the killing blow. */
  creditsKill(killer: string, victim: string): boolean {
    const last = this.lastDeath
    if (last && last.killer === killer && last.victim === victim) return last.credited
    return this.friendlyKill(killer, keyOf(victim), this.lastEventT)
  }

  private friendlyKill(killer: string, victim: string, t: number): boolean {
    if (this.isYou(killer)) return true
    const charm = this.charmed.get(keyOf(killer))
    return charm ? this.charmFights(charm, keyOf(killer), victim, t) : this.isPetName(killer)
  }

  /** Your pet, a charm, or your own warder. Other players' pets stay false so they do not count as your DPS. */
  private isPetName(name: string): boolean {
    const k = keyOf(name)
    if (this.pets.has(k) || this.charmed.has(k)) return true
    if (this.warderRe.test(name)) return true
    if (this.petOwners.get(k) === "You" || this.toldYours.has(k)) return true
    const poss = this.playerPossessive(name)
    return Boolean(poss && this.canonicalOwner(poss.owner) === "You")
  }

  private canonicalOwner(owner: string | undefined, via?: "tell" | "leader"): string {
    if (via === "tell") return "You"
    const name = (owner || "").trim()
    if (!name || this.isYou(name)) return "You"
    return name
  }

  /** The log filename did not yield a character, so Session was built as "You". */
  private characterUnknown(): boolean {
    return this.character.trim().toLowerCase() === "you"
  }

  /** A group, raid, /who, or pet-owner name. A tell by itself is not enough. */
  private isKnownOtherPlayer(name: string): boolean {
    if (!name || this.isYou(name)) return false
    return this.confirmedPlayers.has(keyOf(name))
  }

  /** Named bosses and mobs you have fought are not player pet owners. */
  private isBlockedOwner(name: string): boolean {
    if (!name || name === "You" || this.isYou(name)) return false
    return this.looksLikeMob(name) || this.isExactNamedMob(name) || this.mobTargets.has(keyOf(name))
  }

  /** Possessive pet whose owner is a real player, not a named or fought mob. */
  private playerPossessive(name: string): { owner: string; pet: string } | null {
    const poss = possessivePetOwner(name)
    if (!poss || this.isBlockedOwner(poss.owner)) return null
    return poss
  }

  /**
   * Summoned pets have one-word names. Anything else that calls you Master is a mob under a charm,
   * and its name belongs to every other mob like it, so it must never be remembered as your pet.
   */
  private isCharmName(name: string): boolean {
    const k = keyOf(name)
    if (this.warderRe.test(name) || this.playerPossessive(name)) return false
    if (!looksLikePlayerName(name) || this.isExactNamedMob(name)) return true
    return this.mobTargets.has(k) && this.petOwners.get(k) !== "You" && !this.pets.has(k)
  }

  private assignPet(name: string, owner: string | undefined, via: "tell" | "leader", t: number, target?: string) {
    const k = keyOf(name)
    if ((via === "tell" || this.isYou(owner || "")) && this.isCharmName(name)) {
      this.holdCharm(k, t, target)
      return
    }
    if (via === "tell" || this.toldYours.has(k)) {
      this.toldYours.add(k)
      this.rememberPetOwner(name, "You")
      this.claimPet(name, t)
      return
    }
    let canon = this.canonicalOwner(owner, via)
    if (this.characterUnknown() && !this.isKnownOtherPlayer(canon) && !this.isBlockedOwner(canon)) canon = "You"
    if (canon !== "You" && this.isBlockedOwner(canon)) {
      this.forgetYourPet(name)
      return
    }
    this.rememberPetOwner(name, canon)
    if (canon === "You") this.claimPet(name, t)
    else this.forgetYourPet(name)
  }

  private rememberPetOwner(name: string, owner: string) {
    const canon = !owner || this.isYou(owner) ? "You" : owner.trim()
    if (!canon || (canon !== "You" && this.isBlockedOwner(canon))) return
    const key = keyOf(name)
    if (this.petOwners.get(key) !== canon) this.petRevision += 1
    this.petOwners.set(key, canon)
    this.notePlayer(canon)
    this.ownerKeys.add(keyOf(canon))
  }

  /** Drop a pet that was briefly counted as yours and then tied to someone else. Tell-confirmed pets never reach here. */
  private forgetYourPet(name: string) {
    const k = keyOf(name)
    if (this.toldYours.has(k)) return
    if (this.pets.delete(k) || this.petOwners.get(k) === "You") this.petRevision += 1
    for (const tally of [this.session, this.zoneTally, this.fight]) {
      const actor = tally?.actors.get(k)
      if (actor) actor.pet = false
    }
  }

  /** Lowercased names of pets currently claimed as yours, for tell hiding. */
  yourPetTellNames(): string[] {
    const names = new Set<string>()
    for (const [name, owner] of this.petOwners) if (owner === "You") names.add(name)
    for (const name of this.pets) names.add(name)
    for (const name of this.toldYours) names.add(name)
    for (const name of this.charmed.keys()) names.add(name)
    return [...names]
  }

  private notePlayer(name: string, confirmed = true) {
    const trimmed = name.trim()
    if (!trimmed || this.isExactNamedMob(trimmed)) return
    if (this.isYou(trimmed)) {
      this.knownPlayers.add("you")
      this.knownPlayers.add(this.youKey)
      this.confirmedPlayers.add("you")
      this.confirmedPlayers.add(this.youKey)
      return
    }
    const key = keyOf(trimmed)
    this.knownPlayers.add(key)
    if (confirmed) this.confirmedPlayers.add(key)
  }

  private observeName(name: string) {
    const poss = this.playerPossessive(name)
    if (!poss) return
    this.rememberPetOwner(name, this.canonicalOwner(poss.owner))
  }

  private looksLikeMob(name: string): boolean {
    return /^(?:a|an|the)\s/i.test(name.trim())
  }

  private isExactNamedMob(name: string): boolean {
    const named = namedMatch(name)
    return Boolean(named && named.name.toLowerCase() === name.trim().toLowerCase())
  }

  private noteMobTarget(friendly: boolean, target: string) {
    if (!target || this.isYouTarget(target)) return
    const tk = keyOf(target)
    if (this.confirmedPlayers.has(tk) && !this.looksLikeMob(target) && !this.isExactNamedMob(target)) return
    if (this.looksLikeMob(target) || !looksLikePlayerName(target) || this.isExactNamedMob(target)) {
      this.mobTargets.add(tk)
      return
    }
    if (friendly) this.mobTargets.add(tk)
  }

  private markSided(actor: Actor, source: string, target: string) {
    if (this.isYouTarget(target)) return
    if (this.knownPlayers.has(keyOf(target)) && !this.looksLikeMob(target) && !this.mobTargets.has(keyOf(target))) return
    const mobLike =
      this.looksLikeMob(target) ||
      this.isExactNamedMob(target) ||
      this.mobTargets.has(keyOf(target)) ||
      !looksLikePlayerName(target)
    if (!mobLike) return
    if (this.isYou(source) || this.knownPlayers.has(keyOf(source)) || looksLikePlayerName(source)) actor.sided = true
  }

  private markHealer(actor: Actor, source: string) {
    if (this.isYou(source) || this.knownPlayers.has(keyOf(source)) || looksLikePlayerName(source)) actor.sided = true
  }

  /** Other players and their pets join the open fight without counting as your DPS. */
  private trackAlongside(name: string): boolean {
    if (this.petOwners.has(keyOf(name)) || this.playerPossessive(name)) return true
    if (this.knownPlayers.has(keyOf(name))) return true
    if (this.isExactNamedMob(name) || this.looksLikeMob(name) || this.mobTargets.has(keyOf(name))) return false
    return looksLikePlayerName(name)
  }

  /** Damage and healing that belong on your meter. Other players and their pets do not. */
  private yours(a: Actor): boolean {
    if (this.isYou(a.name)) return true
    if (this.toldYours.has(keyOf(a.name))) return true
    const owner = this.petOwners.get(keyOf(a.name))
    if (owner) return owner === "You"
    const poss = this.playerPossessive(a.name)
    if (poss) return this.canonicalOwner(poss.owner) === "You"
    return a.pet || this.pets.has(keyOf(a.name)) || this.warderRe.test(a.name)
  }

  /** While charmed, keep that NPC's hits on their own actor so a later break does not keep counting. */
  private sourceKey(name: string, friendly = true): string {
    const k = keyOf(name)
    if (friendly && this.charmed.has(k)) return `charm:${k}`
    return k
  }

  private classify(source: string, incomingHit: boolean, friendly = this.friendly(source)): FightLine["who"] {
    if (this.isYou(source)) return "you"
    if (friendly) return "pet"
    if (incomingHit) return "incoming"
    return "other"
  }

  private beginCharm(name: string, t: number, raw: string, stamp: string) {
    const k = keyOf(name)
    if (!k || this.isYou(name)) return
    this.holdCharm(k, t)
    this.forgetTarget(name)
    const fight = this.compact ? null : this.ensureFight(t, null, true)
    fight?.touch(t)
    this.noteCharmLine(t, raw, stamp)
  }

  private endCharm(name: string | null, t: number, raw: string, stamp: string) {
    if (name) {
      this.releaseCharm(keyOf(name))
    } else {
      this.dropCharms()
    }
    const row = { t, name, raw: fullLine({ stamp, raw }) }
    this.charmBreaks.push(row)
    if (this.charmBreaks.length > 40) this.charmBreaks.shift()
    if (!this.compact) emitCharmBreak(row)
    this.noteCharmLine(t, raw, stamp)
  }

  /** Zone, login, death, and a long gap end charms. The same names can be enemy targets again. */
  private dropCharms() {
    if (this.charmed.size) this.petRevision += 1
    this.charmed.clear()
    this.engaged.clear()
  }

  /**
   * Hits from here on count for you. Nothing earlier does: the same name was an enemy until now.
   * The mob also stops being a target, unless another one like it is still being fought.
   */
  private holdCharm(k: string, t: number, told?: string) {
    const aim = told ? keyOf(told) : ""
    const charm = this.charmed.get(k)
    if (charm) {
      if (aim) Object.assign(charm, { target: aim, told: true, t })
      return
    }
    this.charmed.set(k, { target: aim, told: Boolean(aim), t })
    this.petRevision += 1
    // The mob you were fighting is probably the one now charmed, so it soon stops holding the fight open.
    // Sent at its own name, there is another one, and that one is still in the fight.
    const target = aim === k ? undefined : this.fight?.targets.get(k)
    if (target) target.last = Math.min(target.last, t - TARGET_STALE_MS + QUIET_MS)
  }

  /**
   * Is this swing your charm's, or that of another mob with its name? The log has no mob ids. Your charm
   * fights the target it told you about, or one your side is already fighting. A swing at anything else is
   * the other mob's. A charm that never tells you its target keeps the one it hits first.
   */
  private charmFights(charm: Charm, k: string, target: string, t: number): boolean {
    if (target === charm.target) {
      charm.t = t
      return true
    }
    // One of them hit the other, and your charm was not sent at its own kind.
    if (target === k) return false
    if (t - (this.engaged.get(target) ?? -Infinity) <= QUIET_MS) return true
    if (charm.told || (charm.target && t - charm.t <= QUIET_MS)) return false
    charm.target = target
    charm.t = t
    return true
  }

  /** Remember which mobs your side is really fighting, so a charm can be told apart from others like it. */
  private noteEngaged(ev: { source: string; target: string; t: number }, friendly: boolean, incoming: boolean) {
    if (friendly && !incoming && !this.charmed.has(keyOf(ev.source))) this.engaged.set(keyOf(ev.target), ev.t)
    else if (incoming && !friendly && !this.charmed.has(keyOf(ev.target))) this.engaged.set(keyOf(ev.source), ev.t)
  }

  private releaseCharm(k: string) {
    if (this.charmed.delete(k)) this.petRevision += 1
  }

  /** A death under your charm's name is another mob like it when your side made the kill. */
  private killedByYourSide(killer: string, victimKey: string): boolean {
    const k = keyOf(killer)
    return k !== victimKey && (this.friendly(killer) || this.knownPlayers.has(k))
  }

  /** You, your summoned pets, and other players or their pets. A charmed mob does not attack these. */
  private isAlly(name: string): boolean {
    const k = keyOf(name)
    if (this.isYouTarget(name) || this.knownPlayers.has(k)) return true
    if (this.charmed.has(k)) return false
    if (this.isPetName(name) || this.playerPossessive(name)) return true
    return looksLikePlayerName(name) && !this.isExactNamedMob(name) && !this.mobTargets.has(k)
  }

  /** Your side made this swing. A mob with your charm's name that hits an ally is another one like it. */
  private friendlySwing(source: string, target: string, t: number): boolean {
    if (this.isYou(source)) return true
    const charm = this.charmed.get(keyOf(source))
    if (charm) return !this.isAlly(target) && this.charmFights(charm, keyOf(source), keyOf(target), t)
    return this.isPetName(source)
  }

  /** This swing landed on your side. You do not hit your own charm, so that is another mob like it. */
  private incomingSwing(target: string, friendly: boolean): boolean {
    if (this.isYouTarget(target)) return true
    return this.isPetName(target) && !(friendly && this.charmed.has(keyOf(target)))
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
    if (this.fight) this.noteWindowFightClosed(this.fight)
    if (this.compact && this.fight) {
      this.keepSummary(this.summarize(this.fight, this.prefixFights.length + 1), this.fight.bow)
      const idx = this.fights.lastIndexOf(this.fight)
      if (idx >= 0) this.fights.splice(idx, 1)
    }
    this.fight = null
    if (!this.compact) this.pruneFights()
  }

  private noteWindowFightClosed(fight: Tally) {
    const end = fight.end || fight.start
    const zoneStart = Math.max(fight.start, this.zoneWindowFrom || fight.start)
    const sessionStart = Math.max(fight.start, this.sessionWindowFrom || fight.start)
    this.zoneWindowMs += Math.max(0, end - zoneStart)
    this.sessionWindowMs += Math.max(0, end - sessionStart)
    this.closeAffinitySlice(end)
    this.affinitySliceFrom = 0
    this.zoneWindowFrom = 0
    this.sessionWindowFrom = 0
  }

  /** Keep a bounded set of full fights. Older ones stay as summaries. */
  private pruneFights() {
    const cap = 48
    while (this.fights.length > cap) {
      const old = this.fights[0]
      if (!old || old === this.fight) break
      this.fights.shift()
      const summary = this.summarize(old, -(PRUNED_ID + old.id))
      this.prunedMs += summary.duration
      this.keepSummary(summary, old.bow)
    }
  }

  private keepSummary(summary: FightSummary, bow: BowCount | null = null) {
    const kept: FightSummary = { ...summary }
    if (bow) {
      kept.arrows = bow.hits + bow.misses
      this.prefixBow.set(kept.id, cloneBow(bow))
    }
    this.prefixFights.push(kept)
    if (this.prefixFights.length <= FIGHT_SUMMARY_CAP) return
    for (const row of this.prefixFights.splice(0, this.prefixFights.length - FIGHT_SUMMARY_CAP)) {
      this.prefixBow.delete(row.id)
      if (combatFight(row)) this.droppedMs += row.duration
      this.droppedAffinity.with += row.affinityWithMs || 0
      this.droppedAffinity.without += row.affinityWithoutMs || 0
    }
  }

  private ensureFight(t: number, target: string | null, fromFriendly: boolean, foe = target): Tally | null {
    if (this.fight && t - this.fight.end > QUIET_MS) this.closeFight()
    // Once every engaged target is dead, the next swing starts a new fight, even against the same name.
    // The log has no mob ids, so two copies of one name share a row. If both are pulled together,
    // the fight splits when the first copy dies. A split fight is a smaller error than a merged one,
    // which stretches duration and drops DPS.
    if (!fromFriendly) {
      if (this.fight && target && this.fight.targets.has(keyOf(target)) && !this.allDead(this.fight, t)) return this.fight
      return null
    }
    if (this.fight && this.allDead(this.fight, t) && !this.finishingPet(this.fight, foe, t)) this.closeFight()
    if (!this.fight) {
      this.fight = new Tally()
      this.fight.start = t
      this.fight.id = ++this.fightId
      this.fight.zone = this.zone
      this.fight.opener = target ? keyOf(target) : ""
      this.fight.seq = this.nextFightSeq(t, this.fight.opener)
      this.fights.push(this.fight)
      this.zoneWindowFrom = t
      if (this.sessionLive) this.sessionWindowFrom = t
      this.affinitySliceFrom = t
    }
    return this.fight
  }

  /**
   * Nothing real is left to fight. A mob's pet vanishes with its owner and gets no death line,
   * and a player or their pet is never a pull, so neither can hold a fight open.
   */
  private allDead(fight: Tally, t: number): boolean {
    let real = 0
    for (const target of fight.targets.values()) {
      if (this.passiveTarget(target.name)) continue
      real++
      if (!target.dead && t - target.last <= TARGET_STALE_MS) return false
    }
    return real > 0
  }

  private passiveTarget(name: string): boolean {
    return /\spet$/i.test(name) || this.isYouTarget(name) || this.knownPlayers.has(keyOf(name)) || this.isPlayerPet(name)
  }

  private isPlayerPet(name: string): boolean {
    return this.petOwners.has(keyOf(name)) || this.playerPossessive(name) !== null
  }

  /** The owner died first and its pet is still fighting your side. That is the same fight, whoever swings. */
  private finishingPet(fight: Tally, name: string | null, t: number): boolean {
    const target = name && /\spet$/i.test(name) ? fight.targets.get(keyOf(name)) : undefined
    return Boolean(target && !target.dead && t - target.last <= TARGET_STALE_MS)
  }

  /** A swing by or at an engaged mob shows it is still in the fight. */
  private keepEngaged(fight: Tally | null, ...ends: { name: string; t: number }[]) {
    for (const end of ends) {
      const target = fight?.targets.get(keyOf(end.name))
      if (target) target.last = end.t
    }
  }

  private actor(map: Map<string, Actor>, name: string, pet: boolean, key = keyOf(name)): Actor {
    let row = map.get(key)
    if (!row) {
      row = { name, damage: 0, healing: 0, hits: 0, crits: 0, misses: 0, pet, sided: false, charm: key.startsWith("charm:"), abilities: new Map() }
      map.set(key, row)
    } else if (pet) row.pet = true
    if (key.startsWith("charm:")) row.charm = true
    return row
  }

  private ability(actor: Actor, name: string, lane: string): Bucket {
    let row = actor.abilities.get(name)
    if (!row) {
      row = { damage: 0, healing: 0, hits: 0, crits: 0, misses: 0, max: 0, min: 0, resists: 0, shield: 0, lands: 0, bossLands: 0, bossResists: 0, lane }
      actor.abilities.set(name, row)
    }
    return row
  }

  private addDamage(ev: Extract<LogEvent, { kind: "damage" }>) {
    this.observeName(ev.source)
    const self = this.isYou(ev.source) && this.isYouTarget(ev.target)
    const friendly = this.friendlySwing(ev.source, ev.target, ev.t)
    if (!self) this.noteMobTarget(friendly, ev.target)
    const incoming = this.incomingSwing(ev.target, friendly)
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
    this.noteEngaged(ev, friendly, incoming)
    const fight = this.ensureFight(ev.t, incoming ? null : ev.target, opens, incoming ? ev.source : ev.target)
    this.recordDamage(this.session, stamped, friendly)
    this.recordDamage(this.zoneTally, stamped, friendly)
    if (incoming && !friendly) this.recordIncoming(this.session, stamped)
    if (incoming && !friendly) this.recordIncoming(this.zoneTally, stamped)
    if (fight) {
      this.recordDamage(fight, stamped, friendly)
      if (incoming && !friendly) this.recordIncoming(fight, stamped)
      if (!friendly) this.keepEngaged(fight, { name: ev.source, t: ev.t })
    }
    if (friendly && ev.lane !== "melee") this.considerProc(stamped, fight)
    if (this.isYou(ev.source)) {
      this.noteSwingSecond(ev.t, ev.lane === "melee" && ability === ARROW ? "arrow" : ev.lane === "melee" ? "melee" : null)
      if (ev.lane === "melee") this.noteSwing(ev.t, ev.target, ability, ev, fight)
      else if (ev.lane === "spell") this.noteBowProc(ev.t, ev.target, ev.ability, ev.amount, false, fight)
    }
    this.noteRecent(ev.t, stamped, Boolean(fight))
    if (!this.compact) {
      const line = { t: ev.t, raw: fullLine(ev), who: this.classify(stamped.source, incoming && !friendly, friendly) }
      this.pushLine(this.session, line)
      this.pushLine(this.zoneTally, line)
      if (fight) this.pushLine(fight, line)
    }
  }

  private recordDamage(tally: Tally | null, ev: Extract<LogEvent, { kind: "damage" }>, friendly: boolean) {
    if (!tally) return
    tally.touch(ev.t)
    const pet = friendly && !this.isYou(ev.source)
    const actor = this.actor(tally.actors, ev.source, pet, this.sourceKey(ev.source, friendly))
    this.markSided(actor, ev.source, ev.target)
    actor.damage += ev.amount
    actor.hits++
    if (ev.crit) actor.crits++
    const ab = this.ability(actor, ev.ability, ev.lane)
    ab.damage += ev.amount
    if (ab.hits === 0 || ev.amount < ab.min) ab.min = ev.amount
    ab.hits++
    if (tally.landing(`${actor.name}|${ev.ability}|${keyOf(ev.target)}`, ev.t, ev.lane === "dot")) {
      ab.lands++
      if (knownRaidName(ev.target)) ab.bossLands++
    }
    if (ev.crit) ab.crits++
    ab.max = Math.max(ab.max, ev.amount)
    if (friendly && shieldHit(ev.lane, ev.ability)) {
      ab.shield += ev.amount
      tally.shield += ev.amount
    }
    if (friendly) {
      const tk = keyOf(ev.target)
      let target = tally.targets.get(tk)
      if (!target) {
        target = { name: ev.target, playerDamage: 0, dead: false, last: ev.t }
        tally.targets.set(tk, target)
      }
      target.last = ev.t
      target.playerDamage += ev.amount
    }
    if (friendly && !this.compact) {
      const sec = Math.floor(ev.t / 1000)
      tally.timeline.set(sec, (tally.timeline.get(sec) || 0) + ev.amount)
      if (tally !== this.session) {
        this.pushMark(tally, { t: ev.t, lane: ev.ability, pet, kind: "hit", amount: ev.amount, raw: fullLine(ev) })
      }
    }
  }

  private recordIncoming(tally: Tally, ev: Extract<LogEvent, { kind: "damage" }>) {
    const actor = this.actor(tally.incoming, ev.source, false)
    actor.damage += ev.amount
    actor.hits++
    const ab = this.ability(actor, ev.ability, ev.lane)
    ab.damage += ev.amount
    ab.hits++
    ab.max = Math.max(ab.max, ev.amount)
  }

  private addHeal(ev: Extract<LogEvent, { kind: "heal" }>) {
    this.observeName(ev.source)
    const friendly = this.friendly(ev.source)
    const open = this.fight && !this.allDead(this.fight, ev.t) && ev.t - this.fight.end <= QUIET_MS ? this.fight : null
    const fight = open && (friendly || this.trackAlongside(ev.source)) ? open : null
    this.recordHeal(this.session, ev, friendly)
    this.recordHeal(this.zoneTally, ev, friendly)
    if (fight) this.recordHeal(fight, ev, friendly, false)
    if (friendly && ev.ability !== "Heal") this.considerProcHeal(ev, fight)
    this.noteRecent(ev.t, ev, Boolean(fight))
    if (!this.compact) {
      const line = { t: ev.t, raw: fullLine(ev), who: this.classify(ev.source, false) }
      this.pushLine(this.session, line)
      this.pushLine(this.zoneTally, line)
      if (fight) this.pushLine(fight, line)
    }
  }

  private recordHeal(tally: Tally | null, ev: Extract<LogEvent, { kind: "heal" }>, _friendly: boolean, touchClock = true) {
    if (!tally) return
    // HoT and regen ticks must not stretch fight duration or DPS.
    if (touchClock) tally.touch(ev.t)
    tally.overheal += ev.overheal
    const actor = this.actor(tally.actors, ev.source, this.isPetName(ev.source), this.sourceKey(ev.source))
    this.markHealer(actor, ev.source)
    actor.healing += ev.amount
    const ab = this.ability(actor, ev.ability, ev.overTime ? "hot" : "heal")
    ab.healing += ev.amount
    if (ab.hits === 0 || ev.amount < ab.min) ab.min = ev.amount
    ab.hits++
    if (ev.crit) ab.crits++
    ab.max = Math.max(ab.max, ev.amount)
  }

  /** The open fight, when this mob's swing at your side belongs in it. */
  private fightFor(source: string, t: number): Tally | null {
    const fight = this.fight
    if (!fight || t - fight.end > QUIET_MS || this.allDead(fight, t)) return null
    return fight.targets.has(keyOf(source)) || fight.incoming.has(keyOf(source)) ? fight : null
  }

  private addMiss(ev: Extract<LogEvent, { kind: "miss" }>) {
    this.observeName(ev.source)
    const friendly = this.friendlySwing(ev.source, ev.target, ev.t)
    this.noteMobTarget(friendly, ev.target)
    let ability = titleAbility(ev.ability)
    if (this.isYou(ev.source)) {
      if (ability === "Strike" && this.strikeSkill) ability = this.strikeSkill
      else if (ability === "Kick" && this.kickSkill) ability = this.kickSkill
      this.noteSwingSecond(ev.t, ability === ARROW || /^shoot$/i.test(ev.ability) ? "arrow" : "melee")
    }
    const incoming = this.incomingSwing(ev.target, friendly)
    this.noteEngaged(ev, friendly, incoming)
    // Enemy misses do not start a fight. A landed hit or a swing from your side does.
    const fight = incoming && !friendly ? this.fightFor(ev.source, ev.t) : this.ensureFight(ev.t, ev.target, friendly)
    this.keepEngaged(fight, { name: friendly ? ev.target : ev.source, t: ev.t })
    this.session.touch(ev.t)
    fight?.touch(ev.t)
    this.zoneTally.touch(ev.t)
    const apply = (tally: Tally | null) => {
      if (!tally) return
      const pet = friendly && !this.isYou(ev.source)
      const actor = this.actor(tally.actors, ev.source, pet, this.sourceKey(ev.source, friendly))
      this.markSided(actor, ev.source, ev.target)
      actor.misses++
      const ab = this.ability(actor, ability, "melee")
      ab.misses++
      if (!this.compact && tally !== this.session && friendly) {
        this.pushMark(tally, { t: ev.t, lane: ability, pet, kind: "miss", amount: 0, raw: fullLine(ev) })
      }
    }
    apply(this.session)
    apply(this.zoneTally)
    apply(fight)
    if (this.isYou(ev.source)) this.noteSwing(ev.t, ev.target, ability, null, fight)
    if (!this.compact) {
      const line = { t: ev.t, raw: fullLine(ev), who: this.classify(ev.source, incoming && !friendly, friendly) }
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
    this.zoneTally.touch(ev.t)
    if (yours) this.considerProcResist(ev, fight)
    if (yours) this.noteBowProc(ev.t, ev.source, ev.spell, 0, true, fight)
    const apply = (tally: Tally | null) => {
      if (!tally || !yours) return
      const actor = this.actor(tally.actors, "You", false)
      const ab = this.ability(actor, ev.spell, "spell")
      ab.resists++
      if (knownRaidName(ev.source)) ab.bossResists++
      if (!this.compact && tally !== this.session) {
        this.pushMark(tally, { t: ev.t, lane: ev.spell, pet: false, kind: "resist", amount: 0, raw: fullLine(ev) })
      }
    }
    apply(this.session)
    apply(this.zoneTally)
    apply(fight)
    if (!this.compact) {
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

  private bowTallies(fight: Tally | null): Tally[] {
    return fight ? [this.session, this.zoneTally, fight] : [this.session, this.zoneTally]
  }

  /** Your own swing: an arrow, or a melee swing that could have set off the same second's proc. */
  private noteSwing(t: number, target: string, ability: string, hit: { amount: number; crit: boolean; tags: string[] } | null, fight: Tally | null) {
    if (ability === ARROW) this.bowWatch.arrow(t, target, hit, fight, this.bowTallies(fight))
    else this.bowWatch.swing(t)
  }

  /**
   * A spell line of yours that nothing else is known to set off. A spell you have cast by hand never counts:
   * its hits can land long after the cast line, or without one, so the log cannot tell them from a proc.
   */
  private noteBowProc(t: number, target: string, spell: string, damage: number, resisted: boolean, fight: Tally | null) {
    const base = spellBase(spell)
    if (this.casts.has(spellKey(base))) return
    if (linkForProc(this.links, base)) return
    const rule = this.ruleFor(base)
    if (rule && rule.sourceType !== "weapon" && rule.sourceType !== "item" && rule.sourceType !== "unclassified") return
    if (this.notProcs.has(spellKey(base)) && !rule) return
    this.bowWatch.proc(t, target, base, damage, resisted, this.bowTallies(fight))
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
    if (yours && this.casts.has(key) && !sameNameProc(link) && !link?.strikeHeal) return
    const linked = procAttribution(link, link ? this.buffRanks.get(spellKey(link.buff)) ?? null : null, procRank)
    const spellblade = this.spellbladeHit(base, link, rule)
    const overlap = this.spellbladeWeaponOverlap(base, rule)
    const sourceType = link ? linked.sourceType : overlap ? "weapon" : spellblade ? "invocation" : rule?.sourceType ?? "unclassified"
    const trigger = link ? linked.trigger : spellblade || overlap ? "Spellblade" : rule?.trigger ?? null
    const note = link ? linked.note : overlap
      ? "Catalog lists this as a weapon proc. Spellblade was active, and the wiki also lists this spell as Spellblade-compatible. The log does not say which one fired."
      : spellblade
      ? "Spellblade was active. The wiki lists this spell as Spellblade-compatible. The log shows the spell's own lines, not a Spellblade hit. Inferred."
      : rule?.note ?? "No cast of this name was seen. It stays unclassified until you map it."
    const inferred = Boolean(rule?.inferred || link?.inferred || spellblade || overlap)
    const hit: ProcHit = { t: ev.t, target: ev.target, amount: ev.amount, crit: ev.crit, kind: "damage", tick: ev.lane === "dot" }
    this.addBoth(fight, base, sourceType, trigger, note, ev.amount, 0, procRank, inferred, this.fireFrom(ev.source, yours, hit))
  }

  private considerProcHeal(ev: Extract<LogEvent, { kind: "heal" }>, fight: Tally | null) {
    const base = spellBase(ev.ability)
    const rule = this.ruleFor(base)
    const link = linkForProc(this.links, base)
    const fromYou = this.isYou(ev.source)
    const fromPet = this.isPetName(ev.source)
    if (!fromYou && !(fromPet && (rule || link))) return
    const procRank = splitRank(ev.ability).rank
    if (fromYou && this.casts.has(spellKey(base)) && !sameNameProc(link) && !link?.strikeHeal) return
    const linked = procAttribution(link, link ? this.buffRanks.get(spellKey(link.buff)) ?? null : null, procRank)
    const spellblade = this.spellbladeHit(base, link, rule)
    const overlap = this.spellbladeWeaponOverlap(base, rule)
    const sourceType = link ? linked.sourceType : overlap ? "weapon" : spellblade ? "invocation" : rule?.sourceType ?? "unclassified"
    const trigger = link ? linked.trigger : spellblade || overlap ? "Spellblade" : rule?.trigger ?? null
    const note = link ? linked.note : overlap
      ? "Catalog lists this as a weapon proc. Spellblade was active, and the wiki also lists this spell as Spellblade-compatible. The log does not say which one fired."
      : spellblade
      ? "Spellblade was active. The wiki lists this spell as Spellblade-compatible. The log shows the spell's own lines, not a Spellblade hit. Inferred."
      : rule?.note ?? "A heal with no cast of this name."
    const inferred = Boolean(rule?.inferred || link?.inferred || spellblade || overlap)
    const hit: ProcHit = { t: ev.t, target: ev.target, amount: ev.amount, crit: ev.crit, kind: "heal", tick: ev.overTime }
    this.addBoth(fight, base, sourceType, trigger, note, 0, ev.amount, procRank, inferred, this.fireFrom(ev.source, fromYou, hit))
  }

  /** A "resisted your …" line for a spell that is a proc, not one you cast by hand. */
  private considerProcResist(ev: Extract<LogEvent, { kind: "resist" }>, fight: Tally | null) {
    const spell = splitRank(ev.spell)
    const base = spellBase(ev.spell)
    const key = spellKey(base)
    const seen = this.session.procs.get(procKey("you", this.character, base))
    const link = linkForProc(this.links, base)
    const rule = this.ruleFor(base)
    if (!seen && !link && !rule) return
    if (this.notProcs.has(key) && !rule) return
    if (!seen && this.casts.has(key) && !sameNameProc(link) && !link?.strikeHeal) return
    const linked = procAttribution(link, link ? this.buffRanks.get(spellKey(link.buff)) ?? null : null, spell.rank)
    const sourceType = link ? linked.sourceType : rule?.sourceType ?? seen?.sourceType ?? "unclassified"
    const trigger = link ? linked.trigger : rule?.trigger ?? seen?.trigger ?? null
    const note = link ? linked.note : rule?.note ?? seen?.note ?? "No cast of this name was seen. It stays unclassified until you map it."
    const inferred = Boolean(rule?.inferred || link?.inferred || seen?.inferred)
    // The resisted line names the mob first: "a gnoll resisted your Tail Rake!"
    this.addBoth(fight, base, sourceType, trigger, note, 0, 0, spell.rank, inferred, this.youFire(ev.t, ev.source, "resist"))
  }

  private youFire(t: number, target: string, kind: ProcHit["kind"]): ProcFire {
    return { owner: this.character, ownerKind: "you", hit: { t, target, amount: 0, crit: false, kind } }
  }

  private recordExaltation(ev: Extract<LogEvent, { kind: "exaltation" }>) {
    const lookup = lookupFocusEffect(this.exaltCatalog, ev.item, ev.phrase)
    const fire = this.youFire(ev.t, "", "line")
    const fight = this.fight
    this.addBoth(fight, ev.item, "item", ev.item, lookup.note, 0, 0, null, true, fire)
    this.markExaltEffect(ev.item, lookup.effect)
    this.pendingExalt.push({
      t: ev.t,
      item: ev.item,
      phrase: ev.phrase,
      effect: lookup.effect,
      fight,
      fire
    })
    this.noteRecent(ev.t, ev, true)
  }

  private markExaltEffect(item: string, effect: string | null) {
    const key = procKey("you", this.character, item)
    for (const tally of [this.session, this.zoneTally, this.zoneWindow, this.sessionWindow, this.fight]) {
      const row = tally?.procs.get(key)
      if (row) row.effect = effect
    }
  }

  private pairPendingExaltations(event: { t: number; kind: ExaltPairKind; spell: string; lane?: "spell" | "dot" | "melee" | "nonmelee" | "environment" }) {
    if (!this.pendingExalt.length) return
    const pair = { kind: event.kind, spell: event.spell, lane: event.lane, hint: this.spellHint(event.spell) }
    const keep: PendingExalt[] = []
    for (const pending of this.pendingExalt) {
      if (event.t < pending.t || event.t - pending.t > EXALT_PAIR_MS || !exaltAccepts(pending.phrase, pending.effect, pair)) {
        keep.push(pending)
        continue
      }
      this.applyExaltPair(pending, event.spell)
    }
    this.pendingExalt = keep
  }

  private expirePendingExaltations(now: number, force = false) {
    if (!this.pendingExalt.length || !now) return
    const keep: PendingExalt[] = []
    for (const pending of this.pendingExalt) {
      if (!force && now - pending.t <= EXALT_PAIR_MS) {
        keep.push(pending)
        continue
      }
      const spell = this.fallbackCast(pending)
      if (spell) this.applyExaltPair(pending, spell)
    }
    this.pendingExalt = keep
  }

  private fallbackCast(pending: PendingExalt): string | null {
    if (!exaltFallsBackToCast(pending.phrase, pending.effect) || !this.lastYouCast) return null
    const lookback = exaltCastLookbackMs(pending.phrase)
    if (this.lastYouCast.t > pending.t + EXALT_PAIR_MS) return null
    if (pending.t - this.lastYouCast.t > lookback) return null
    const pair = { kind: "cast" as const, spell: this.lastYouCast.spell, hint: this.spellHint(this.lastYouCast.spell) }
    if (!exaltAccepts(pending.phrase, pending.effect, pair)) return null
    return this.lastYouCast.spell
  }

  private spellHint(spell: string): SpellHint | null {
    return this.spellTypes.get(spellKey(spell)) || null
  }

  private applyExaltPair(pending: PendingExalt, spell: string) {
    const note = focusNote(pending.effect, spell)
    this.patchExaltRow(this.session, pending, note, spell)
    this.patchExaltRow(this.zoneTally, pending, note, spell)
    this.patchExaltRow(this.zoneWindow, pending, note, spell)
    if (this.sessionLive) this.patchExaltRow(this.sessionWindow, pending, note, spell)
    if (pending.fight && !this.compact) this.patchExaltRow(pending.fight, pending, note, spell)
    else if (this.fight && !this.compact) {
      this.addProc(this.fight, pending.item, "item", pending.item, note, 0, 0, null, true, pending.fire)
      const row = this.fight.procs.get(procKey("you", this.character, pending.item))
      if (row) {
        row.effect = pending.effect
        this.stampExaltHit(row, pending.t, spell)
      }
    }
  }

  private patchExaltRow(tally: Tally, pending: PendingExalt, note: string, spell: string) {
    const row = tally.procs.get(procKey("you", this.character, pending.item))
    if (!row) return
    row.note = note
    row.trigger = pending.item
    row.effect = pending.effect
    this.stampExaltHit(row, pending.t, spell)
  }

  private stampExaltHit(row: ProcRow, t: number, spell: string) {
    for (const hit of row.recent) {
      if (hit.t === t && hit.kind === "line" && !hit.spell) {
        hit.spell = spell
        break
      }
    }
  }

  private fireFrom(source: string, yours: boolean, hit: ProcHit): ProcFire {
    if (yours) return { owner: this.character, ownerKind: "you", hit }
    return { owner: source.trim(), ownerKind: "pet", hit }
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
    inferred: boolean,
    fire: ProcFire
  ) {
    this.addProc(this.session, name, sourceType, trigger, note, damage, healing, rank, inferred, fire)
    this.addProc(this.zoneTally, name, sourceType, trigger, note, damage, healing, rank, inferred, fire)
    this.addProc(this.zoneWindow, name, sourceType, trigger, note, damage, healing, rank, inferred, fire)
    if (this.sessionLive) this.addProc(this.sessionWindow, name, sourceType, trigger, note, damage, healing, rank, inferred, fire)
    if (fight) this.addProc(fight, name, sourceType, trigger, note, damage, healing, rank, inferred, fire)
  }

  /**
   * Proc-window rows for Zone and Session, plus a fight delta after Reset fight.
   * `parts` are the fights a combined row stands for. `hidden` fights were deleted from the whole log.
   */
  procWindow(fightId: number | "session" | null, parts: readonly number[] = [], hidden: readonly number[] = []): {
    zone: ProcRow[]
    session: ProcRow[]
    fight: ProcRow[] | null
    zoneCombatMs: number
    sessionCombatMs: number
    fightCombatMs: number
    zoneAffinity: { with: number; without: number }
    sessionAffinity: { with: number; without: number }
    fightAffinity: { with: number; without: number }
  } {
    const zoneCombatMs = this.windowCombatMs("zone")
    const sessionCombatMs = this.windowCombatMs("session")
    const fightCombatMs = this.fightCombatMs(fightId, parts, hidden)
    return {
      zone: this.windowRows(this.zoneWindow, zoneCombatMs),
      session: this.windowRows(this.sessionWindow, sessionCombatMs),
      fight: this.fightWindowRows(fightId, parts),
      zoneCombatMs,
      sessionCombatMs,
      fightCombatMs,
      zoneAffinity: this.liveAffinity("zone"),
      sessionAffinity: this.liveAffinity("session"),
      fightAffinity: this.fightAffinityOf(fightId, parts, hidden)
    }
  }

  resetProcWindow(view: "fight" | "zone" | "session", fightId: number | null, parts: readonly number[] = []) {
    this.bumpRevision()
    this.closeOpenAffinity()
    if (view === "zone") {
      this.clearZoneWindow()
      if (this.fight) {
        this.zoneWindowFrom = this.lastEventT || this.fight.end || this.fight.start
      }
      return
    }
    if (view === "session") {
      this.sessionWindow = new Tally()
      this.sessionWindowMs = 0
      this.sessionAffinity = { with: 0, without: 0 }
      this.sessionWindowFrom = this.fight ? (this.lastEventT || this.fight.end || this.fight.start) : 0
      this.sessionLive = true
      return
    }
    if (fightId == null) return
    const tallies = this.partTallies(fightId, parts)
    if (!tallies.length) return
    const base = new Map<number, FightBase>()
    for (const fight of tallies) {
      const rows = this.withProvisionalSwings([...fight.procs.values()].map((row) => copyProc(row)), fight)
      base.set(fight.id, {
        procs: new Map(rows.map((row) => [procKey(row.ownerKind, row.owner, row.name), row])),
        affinity: this.tallyAffinity(fight)
      })
    }
    this.fightWindowReset = { id: fightId, t: this.lastEventT || Math.max(...tallies.map((fight) => fight.end || fight.start)), parts: base }
  }

  /** The fights behind one row of the fight list, while their rows are still in memory. */
  private partTallies(fightId: number, parts: readonly number[]): Tally[] {
    const ids = new Set(parts.length ? parts : [fightId])
    return this.fights.filter((fight) => ids.has(fight.id))
  }

  /** The reset that applies to this fight, with the parts that can have counted something since. */
  private sinceReset(fightId: number, parts: readonly number[]) {
    const reset = this.fightWindowReset
    if (!reset || reset.id !== fightId) return null
    const held = this.partTallies(fightId, parts)
    const ids = parts.length ? parts : [fightId]
    // Joined ids are reused after a split. A part from before the reset that was not in that group is a different fight.
    const belongs = (id: number) => reset.parts.has(id) || held.some((fight) => fight.id === id && fight.start >= reset.t)
    if (!ids.every(belongs)) return null
    const tallies = held.filter((fight) => reset.parts.has(fight.id) || fight.start >= reset.t)
    return tallies.length ? { reset, tallies } : null
  }

  private clearZoneWindow() {
    this.zoneWindow = new Tally()
    this.zoneWindowMs = 0
    this.zoneWindowFrom = 0
    this.zoneAffinity = { with: 0, without: 0 }
  }

  private windowCombatMs(kind: "zone" | "session"): number {
    const closed = kind === "zone" ? this.zoneWindowMs : this.sessionWindowMs
    if (!this.fight) return closed
    if (kind === "session" && !this.sessionLive) return closed
    const from = kind === "zone" ? this.zoneWindowFrom : this.sessionWindowFrom
    const start = Math.max(this.fight.start, from || this.fight.start)
    return closed + Math.max(0, (this.fight.end || start) - start)
  }

  private fightCombatMs(fightId: number | "session" | null, parts: readonly number[], hidden: readonly number[]): number {
    const span = (fight: Tally, from = 0) => Math.max(0, (fight.end || fight.start) - Math.max(fight.start, from))
    if (fightId === "session") {
      const gone = new Set(hidden)
      const live = this.fights.reduce((sum, fight) => sum + (gone.has(fight.id) ? 0 : span(fight)), 0)
      const kept = this.prefixFights.reduce((sum, fight) => sum + (gone.has(fight.id) ? 0 : Math.max(0, fight.duration)), 0)
      return live + kept + this.droppedMs
    }
    if (fightId == null) return this.fight ? span(this.fight) : 0
    const since = this.sinceReset(fightId, parts)
    if (since) return since.tallies.reduce((sum, fight) => sum + span(fight, since.reset.t), 0)
    const tallies = this.partTallies(fightId, parts)
    if (tallies.length) return tallies.reduce((sum, fight) => sum + span(fight), 0)
    return Math.max(0, this.prefixFights.find((row) => row.id === this.resolveId(fightId))?.duration ?? 0)
  }

  private windowRows(tally: Tally, combatMs: number): ProcRow[] {
    const minutes = combatMs / 60000
    return this.withProvisionalSwings([...tally.procs.values()].map((row) => copyProc(row)), tally).map((copy) => {
      copy.ppm = minutes > 0 ? copy.fires / minutes : 0
      return copy
    }).sort((a, b) => b.damage + b.healing - (a.damage + a.healing) || b.count - a.count || a.name.localeCompare(b.name))
  }

  private spellbladeHit(base: string, link: unknown, rule: ProcRule | undefined): boolean {
    if (link || (rule && rule.sourceType !== "unclassified")) return false
    if (!this.invocation || !/spellblade/i.test(this.invocation)) return false
    return this.spellbladeSpells.has(spellKey(base))
  }

  private spellbladeWeaponOverlap(base: string, rule: ProcRule | undefined): boolean {
    if (!this.invocation || !/spellblade/i.test(this.invocation)) return false
    if (!this.spellbladeSpells.has(spellKey(base))) return false
    return rule?.sourceType === "weapon"
  }

  private noteAffinity(t: number, on: boolean) {
    if (this.fight) {
      const end = this.fight.end || t
      this.closeAffinitySlice(Math.min(t, end))
      // Park at the fight end so a later swing can still add the quiet gap to combat time.
      this.affinitySliceFrom = end
    }
    this.affinityOn = on
  }

  private capAffinityIdle(t: number) {
    if (!this.fight || !this.affinitySliceFrom) return
    const end = this.fight.end || this.fight.start
    if (t > end) {
      this.closeAffinitySlice(end)
      this.affinitySliceFrom = end
    }
  }

  private closeOpenAffinity() {
    if (this.fight && this.affinitySliceFrom) this.closeAffinitySlice(this.fight.end || this.affinitySliceFrom)
  }

  private closeAffinitySlice(t: number) {
    if (!this.fight || !this.affinitySliceFrom) return
    const cap = this.fight.end || t
    const end = Math.min(t, cap)
    const from = this.affinitySliceFrom
    const state = this.affinityOn ? "with" : "without"
    // Each window counts only the part of the slice after its own reset, as its combat time does.
    const after = (windowFrom: number) => Math.max(0, end - Math.max(from, windowFrom))
    if (this.affinityOn) this.fight.affinityWithMs += after(0)
    else this.fight.affinityWithoutMs += after(0)
    this.zoneAffinity[state] += after(this.zoneWindowFrom)
    if (this.sessionLive) this.sessionAffinity[state] += after(this.sessionWindowFrom)
    const reset = this.fightWindowReset
    const base = reset?.parts.get(this.fight.id)
    if (reset && base) base.affinity[state] += after(0) - after(reset.t)
    this.affinitySliceFrom = Math.max(from, end)
  }

  private liveSlice(from = 0): { with: number; without: number } {
    if (!this.fight || !this.affinitySliceFrom) return { with: 0, without: 0 }
    const start = Math.max(this.affinitySliceFrom, from || this.affinitySliceFrom)
    const end = this.fight.end || start
    const extra = Math.max(0, end - start)
    return this.affinityOn ? { with: extra, without: 0 } : { with: 0, without: extra }
  }

  private liveAffinity(kind: "zone" | "session"): { with: number; without: number } {
    if (kind === "session" && !this.sessionLive && !this.sessionWindow.procs.size) return { with: 0, without: 0 }
    const closed = kind === "zone" ? this.zoneAffinity : this.sessionAffinity
    const from = kind === "zone" ? this.zoneWindowFrom : this.sessionWindowFrom
    const slice = this.fight ? this.liveSlice(from) : { with: 0, without: 0 }
    return { with: closed.with + slice.with, without: closed.without + slice.without }
  }

  private tallyAffinity(fight: Tally): { with: number; without: number } {
    const live = fight === this.fight ? this.liveSlice() : { with: 0, without: 0 }
    return { with: fight.affinityWithMs + live.with, without: fight.affinityWithoutMs + live.without }
  }

  private fightAffinityOf(fightId: number | "session" | null, parts: readonly number[], hidden: readonly number[]): { with: number; without: number } {
    const sum = { with: 0, without: 0 }
    const add = (row: { with: number; without: number }) => {
      sum.with += row.with
      sum.without += row.without
    }
    const kept = (fight: FightSummary) => ({ with: fight.affinityWithMs || 0, without: fight.affinityWithoutMs || 0 })
    if (fightId === "session") {
      const gone = new Set(hidden)
      add(this.droppedAffinity)
      for (const fight of this.prefixFights) if (!gone.has(fight.id)) add(kept(fight))
      for (const fight of this.fights) if (!gone.has(fight.id)) add(this.tallyAffinity(fight))
      return sum
    }
    if (fightId == null) return this.fight ? this.tallyAffinity(this.fight) : sum
    const since = this.sinceReset(fightId, parts)
    if (since) {
      for (const fight of since.tallies) {
        const base = since.reset.parts.get(fight.id)?.affinity ?? { with: 0, without: 0 }
        const closed = { with: fight.affinityWithMs - base.with, without: fight.affinityWithoutMs - base.without }
        const live = fight === this.fight ? this.liveSlice(since.reset.t) : { with: 0, without: 0 }
        add({ with: Math.max(0, closed.with) + live.with, without: Math.max(0, closed.without) + live.without })
      }
      return sum
    }
    // Procs of a dropped part are gone, so its time must not thin the rate of the others.
    const tallies = this.partTallies(fightId, parts)
    for (const fight of tallies) add(this.tallyAffinity(fight))
    if (tallies.length) return sum
    const older = this.prefixFights.find((row) => row.id === this.resolveId(fightId))
    return older ? kept(older) : sum
  }

  private noteSwingSecond(t: number, kind: "melee" | "arrow" | null) {
    this.advanceSwingSecond(t)
    if (kind === "melee") this.swingMelee = true
    if (kind === "arrow") this.swingArrow = true
  }

  private advanceSwingSecond(t: number) {
    if (!t) return
    if (this.swingT >= 0 && t !== this.swingT) {
      this.settlePendingSwings()
      this.pendingSwings = []
      this.swingMelee = false
      this.swingArrow = false
    }
    this.swingT = t
  }

  private settlePendingSwings() {
    const swing = swingFromSecond(this.swingMelee, this.swingArrow)
    for (const pending of this.pendingSwings) {
      for (const tally of pending.tallies) {
        const row = tally.procs.get(pending.key)
        if (!row) continue
        if (swing === "melee") row.meleeFires = (row.meleeFires || 0) + 1
        else if (swing === "ranged") row.rangedFires = (row.rangedFires || 0) + 1
        else row.unknownSwingFires = (row.unknownSwingFires || 0) + 1
        row.swing = swingSummary(row)
      }
    }
  }

  private withProvisionalSwings(rows: ProcRow[], tally: Tally): ProcRow[] {
    if (!this.pendingSwings.length) return rows
    const swing = swingFromSecond(this.swingMelee, this.swingArrow)
    const byKey = new Map(rows.map((row) => [procKey(row.ownerKind, row.owner, row.name), row]))
    for (const pending of this.pendingSwings) {
      if (!pending.tallies.includes(tally)) continue
      const row = byKey.get(pending.key)
      if (!row) continue
      if (swing === "melee") row.meleeFires = (row.meleeFires || 0) + 1
      else if (swing === "ranged") row.rangedFires = (row.rangedFires || 0) + 1
      else row.unknownSwingFires = (row.unknownSwingFires || 0) + 1
      row.swing = swingSummary(row)
    }
    return rows
  }

  private fightWindowRows(fightId: number | "session" | null, parts: readonly number[]): ProcRow[] | null {
    if (typeof fightId !== "number") return null
    const since = this.sinceReset(fightId, parts)
    if (!since) return null
    const rows = new Map<string, ProcRow>()
    for (const fight of since.tallies) {
      const base = since.reset.parts.get(fight.id)
      for (const row of this.withProvisionalSwings([...fight.procs.values()].map((proc) => copyProc(proc)), fight)) {
        const key = procKey(row.ownerKind, row.owner, row.name)
        const delta = deltaProc(row, base?.procs.get(key), since.reset.t)
        if (!delta) continue
        const have = rows.get(key)
        if (have) {
          // Zero means that part's kept hits cannot name the biggest hit since the reset.
          const unknown = Boolean((have.hits && !have.max) || (delta.hits && !delta.max))
          addProcRow(have, delta, false)
          if (unknown) have.max = 0
        } else rows.set(key, delta)
      }
    }
    const minutes = this.fightCombatMs(fightId, parts, []) / 60000
    for (const row of rows.values()) row.ppm = minutes > 0 ? row.fires / minutes : 0
    return [...rows.values()].sort((a, b) => b.damage + b.healing - (a.damage + a.healing) || b.count - a.count || a.name.localeCompare(b.name))
  }

  private mergeProc(row: ProcRow) {
    const key = procKey(row.ownerKind, row.owner, row.name)
    const existing = this.session.procs.get(key)
    if (!existing) {
      this.session.procs.set(key, copyProc(row))
      return
    }
    addProcRow(existing, row, true)
  }

  private addProc(
    tally: Tally,
    name: string,
    sourceType: ProcSourceType,
    trigger: string | null,
    note: string,
    damage: number,
    healing: number,
    rank: number | null,
    inferred: boolean,
    fire: ProcFire
  ) {
    const k = procKey(fire.ownerKind, fire.owner, name)
    let row = tally.procs.get(k)
    if (!row) {
      row = {
        name,
        owner: fire.owner,
        ownerKind: fire.ownerKind,
        hits: 0,
        fires: 0,
        resists: 0,
        bossFires: 0,
        bossResists: 0,
        bossDamage: 0,
        crits: 0,
        max: 0,
        recent: [],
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
        inferred,
        effect: null,
        affinityWithFires: 0,
        affinityWithoutFires: 0,
        affinityWithDamage: 0,
        affinityWithoutDamage: 0,
        affinityWithHealing: 0,
        affinityWithoutHealing: 0,
        meleeFires: 0,
        rangedFires: 0,
        unknownSwingFires: 0,
        swing: "unknown"
      }
      tally.procs.set(k, row)
    }
    if (inferred) row.inferred = true
    if (rank && !row.ranks.includes(rank)) row.ranks.push(rank)
    row.count++
    const { hit } = fire
    const boss = knownRaidName(hit.target)
    const landed = hit.kind === "resist" || (hit.kind !== "line" && tally.landing(`proc|${k}|${keyOf(hit.target)}`, hit.t, Boolean(hit.tick)))
    if (landed) {
      row.fires++
      if (boss) row.bossFires++
      tally.procFires++
    }
    if (landed || hit.kind === "line") {
      if (this.affinityOn) {
        row.affinityWithFires = (row.affinityWithFires || 0) + 1
        row.affinityWithDamage = (row.affinityWithDamage || 0) + damage
        row.affinityWithHealing = (row.affinityWithHealing || 0) + healing
      } else {
        row.affinityWithoutFires = (row.affinityWithoutFires || 0) + 1
        row.affinityWithoutDamage = (row.affinityWithoutDamage || 0) + damage
        row.affinityWithoutHealing = (row.affinityWithoutHealing || 0) + healing
      }
      if (landed && fire.ownerKind === "you") this.pendingSwings.push({ t: hit.t, key: k, tallies: [tally] })
    }
    if (boss) row.bossDamage += damage
    tally.procDamage += damage
    if (hit.kind === "damage" || hit.kind === "heal") {
      row.hits++
      if (hit.crit) row.crits++
      if (hit.amount > row.max) row.max = hit.amount
    } else if (hit.kind === "resist") {
      row.resists++
      if (boss) row.bossResists++
    }
    row.recent.push(hit)
    if (row.recent.length > PROC_RECENT_CAP) row.recent.splice(0, row.recent.length - PROC_RECENT_CAP)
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
    for (const a of tally.actors.values()) {
      if (this.yours(a)) n += a.damage
    }
    if (tally === this.session) n += this.extraDamage
    return n
  }

  private playerHealing(tally: Tally): number {
    let n = 0
    for (const a of tally.actors.values()) {
      if (this.yours(a)) n += a.healing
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
    // The zone it was fought in, not the one you are in now. A fight with no zone line yet takes the next one.
    const zone = tally.zone ?? this.zone
    return {
      id,
      key: `${tally.start}|${tally.opener}|${tally.seq || 1}`,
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
      kills: tally.kills,
      arrows: tally.bow ? tally.bow.hits + tally.bow.misses : 0,
      affinityWithMs: tally.affinityWithMs,
      affinityWithoutMs: tally.affinityWithoutMs
    }
  }

  private toDetail(tally: Tally, scope: "fight" | "session" | "zone", label: string): Detail {
    const damage = this.playerDamage(tally)
    const healing = this.playerHealing(tally)
    const duration = Math.max(1000, (tally.end || tally.start) - (tally.start || tally.end))
    const minutes = duration / 60000
    const actors = this.presentActors(tally, scope)
    const you = actors.find((a) => a.you)
    const abilities = you ? you.abilities : []
    const procs = this.withProvisionalSwings([...tally.procs.values()].map((p) => copyProc(p)), tally).map((p) => ({
      ...p,
      ppm: p.fires / minutes,
      damageShare: damage > 0 ? p.damage / damage : 0,
      healShare: healing > 0 ? p.healing / healing : 0
    })).sort((a, b) => b.damage + b.healing - (a.damage + a.healing))
    const targets = [...tally.targets.values()]
      .sort((a, b) => b.playerDamage - a.playerDamage)
      .slice(0, 8)
      .map((t) => ({ name: t.name, damage: t.playerDamage, named: namedMatch(t.name)?.name ?? null }))
    const zone = tally.zone ?? this.zone
    const fightMs = scope === "session" ? this.fights.reduce((sum, row) => sum + Math.max(1000, row.end - row.start), this.prunedMs) : duration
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
      lines: tally.lines.slice(),
      lanes: this.lanesOf(tally),
      procFires: tally.procFires,
      ...this.spellAttempts(tally),
      bow: tally.bow ? copyBow(tally.bow) : null,
      coverage: scope === "session"
        ? { fights: this.fights.length + this.prefixFights.length, detailed: this.fights.length, duration: fightMs }
        : { fights: 1, detailed: 1, duration: fightMs }
    }
  }

  private lanesOf(tally: Tally): DamageLanes {
    const lanes: DamageLanes = { melee: 0, archery: 0, spells: 0, procs: tally.procDamage, shields: 0, other: 0 }
    for (const actor of tally.actors.values()) {
      if (!this.yours(actor)) continue
      for (const [name, ability] of actor.abilities) {
        const rest = ability.damage - ability.shield
        lanes.shields += ability.shield
        if (ability.lane === "melee") lanes[name === ARROW ? "archery" : "melee"] += rest
        else if (ability.lane === "spell" || ability.lane === "dot") lanes.spells += rest
        else lanes.other += rest
      }
    }
    lanes.spells = Math.max(0, lanes.spells - lanes.procs)
    return lanes
  }

  private spellAttempts(tally: Tally): Pick<Detail, "spellLands" | "spellResists" | "spells"> {
    const spells: SpellTries[] = []
    let spellLands = 0
    let spellResists = 0
    for (const actor of tally.actors.values()) {
      if (!this.isYou(actor.name)) continue
      const known = this.session.actors.get(keyOf(actor.name))
      for (const [name, ability] of actor.abilities) {
        if (ability.lane !== "spell" && ability.lane !== "dot") continue
        if (!(known?.abilities.get(name)?.damage ?? ability.damage)) continue
        spellLands += ability.lands
        spellResists += ability.resists
        if (ability.lands || ability.resists) spells.push({ name, lands: ability.lands, resists: ability.resists, bossLands: ability.bossLands, bossResists: ability.bossResists })
      }
    }
    spells.sort((a, b) => b.lands + b.resists - (a.lands + a.resists))
    return { spellLands, spellResists, spells }
  }

  private presentActors(tally: Tally, scope: "fight" | "session" | "zone"): ActorRow[] {
    const rows = [...tally.actors.values()].map((a) => this.actorRow(a))
    const petsByOwner = new Map<string, { owner: string; pets: ActorRow[] }>()
    const rest: ActorRow[] = []
    for (const row of rows) {
      const owner = this.petOwnerFor(row)
      if (!owner) {
        rest.push(row)
        continue
      }
      const key = keyOf(owner)
      const group = petsByOwner.get(key) || { owner, pets: [] }
      group.pets.push(row)
      petsByOwner.set(key, group)
    }
    const byKey = new Map<string, ActorRow>()
    for (const row of rest) byKey.set(row.you ? "you" : keyOf(row.name), row)
    for (const group of petsByOwner.values()) {
      const ownerKey = group.owner === "You" ? "you" : keyOf(group.owner)
      byKey.set(ownerKey, this.mergeOwner(byKey.get(ownerKey), group.pets, group.owner, scope))
    }
    const byDamage = (a: ActorRow, b: ActorRow) => b.damage - a.damage || b.healing - a.healing
    const sorted = [...byKey.values()].sort(byDamage)
    const players = sorted.filter((a) => a.role === "player" || a.role === "pet").slice(0, 72)
    const npcs = sorted.filter((a) => a.role === "npc")
    const npcRoom = Math.min(12, Math.max(0, 24 - players.length))
    return [...players, ...npcs.slice(0, npcRoom)].sort(byDamage)
  }

  /** Who this pet's damage folds into. Null means the row stays on its own. */
  private petOwnerFor(row: ActorRow): string | null {
    if (row.you) return null
    const mapped = this.petOwners.get(keyOf(row.name))
    if (mapped) {
      if (mapped !== "You" && this.isBlockedOwner(mapped)) return null
      return mapped
    }
    const poss = this.playerPossessive(row.name)
    if (poss) return this.canonicalOwner(poss.owner)
    if (this.pets.has(keyOf(row.name)) || this.warderRe.test(row.name)) return "You"
    if (row.charm || (row.pet && this.charmed.has(keyOf(row.name)))) return "You"
    return null
  }

  private mergeOwner(existing: ActorRow | undefined, pets: ActorRow[], owner: string, scope: "fight" | "session" | "zone"): ActorRow {
    const you = owner === "You"
    const base: ActorRow = existing
      ? { ...existing, you: existing.you || you, pet: false, role: "player", pets: [] }
      : {
          name: you ? this.character : owner,
          damage: 0,
          healing: 0,
          hits: 0,
          crits: 0,
          misses: 0,
          pet: false,
          you,
          role: "player",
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
      .filter((pet) => this.listPet(pet, scope))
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

  /** Fight Show pets keeps charm rows. Session and Zone overall list only charms that are still up. */
  private listPet(pet: ActorRow, scope: "fight" | "session" | "zone"): boolean {
    if (!pet.charm) return true
    if (scope === "fight") return true
    return this.charmed.has(keyOf(pet.name))
  }

  private actorRow(a: Actor): ActorRow {
    const you = this.isYou(a.name)
    const key = keyOf(a.name)
    const owned = this.petOwners.get(key)
    const pet = !you && (a.charm || a.pet || this.pets.has(key) || this.toldYours.has(key) || Boolean(owned && (owned === "You" || !this.isBlockedOwner(owned))) || this.playerPossessive(a.name) !== null || this.warderRe.test(a.name))
    return {
      name: a.name,
      damage: a.damage,
      healing: a.healing,
      hits: a.hits,
      crits: a.crits,
      misses: a.misses,
      pet,
      you,
      role: this.roleFor(a, you, pet),
      pets: [],
      charm: a.charm || undefined,
      abilities: [...a.abilities.entries()]
        .map(([name, b]) => ({ name, ...b }))
        .sort((x, y) => y.damage + y.healing - (x.damage + x.healing) || y.resists + y.misses - (x.resists + x.misses))
        .slice(0, 24)
    }
  }

  private roleFor(a: Actor, you: boolean, pet: boolean): ActorRole {
    if (you) return "player"
    const key = keyOf(a.name)
    if (this.looksLikeMob(a.name) || this.isExactNamedMob(a.name) || this.mobTargets.has(key)) return "npc"
    if (this.knownPlayers.has(key) || this.ownerKeys.has(key)) return "player"
    if (pet) return "pet"
    if (a.sided && looksLikePlayerName(a.name)) return "player"
    return "npc"
  }
}

function legacyOpener(key: string): string {
  const parts = key.split("|")
  if (parts.length >= 3 && /^\d+$/.test(parts[parts.length - 1])) return parts.slice(1, -1).join("|")
  return parts.slice(1).join("|")
}

function snapActor(actor: Actor): ActorSnap {
  return {
    name: actor.name,
    damage: actor.damage,
    healing: actor.healing,
    hits: actor.hits,
    crits: actor.crits,
    misses: actor.misses,
    pet: actor.pet,
    sided: actor.sided,
    charm: actor.charm,
    abilities: [...actor.abilities.entries()].map(([name, row]) => [name, { ...row }])
  }
}

function actorsFromSnap(rows: [string, ActorSnap][]): Map<string, Actor> {
  const out = new Map<string, Actor>()
  for (const [key, row] of rows) {
    out.set(key, { ...row, abilities: new Map(row.abilities.map(([name, bucket]) => [name, { ...bucket }])) })
  }
  return out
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
    lines: [],
    lanes: { melee: 0, archery: 0, spells: 0, procs: 0, shields: 0, other: 0 },
    procFires: 0,
    spellLands: 0,
    spellResists: 0,
    spells: [],
    bow: null,
    coverage: { fights: 1, detailed: 0, duration: 0 }
  }
}

/** Add fights together. `lean` skips the marks and lines, which only the timeline and event log read. */
function joinTallies(list: readonly Tally[], lean: boolean): Tally {
  const out = new Tally()
  const ordered = [...list].sort((a, b) => a.start - b.start)
  for (const tally of ordered) {
    if (!out.start || tally.start < out.start) out.start = tally.start
    out.end = Math.max(out.end, tally.end)
    out.zone ??= tally.zone
    out.overheal += tally.overheal
    out.absorbs += tally.absorbs
    out.xpPct += tally.xpPct
    out.kills += tally.kills
    out.shield += tally.shield
    out.procDamage += tally.procDamage
    out.procFires += tally.procFires
    if (tally.bow) addBow((out.bow ??= emptyBow()), tally.bow)
    joinActors(out.actors, tally.actors)
    joinActors(out.incoming, tally.incoming)
    for (const [key, row] of tally.procs) {
      const have = out.procs.get(key)
      if (have) addProcRow(have, row, false)
      else out.procs.set(key, copyProc(row))
    }
    for (const [key, target] of tally.targets) {
      const have = out.targets.get(key)
      if (have) {
        have.playerDamage += target.playerDamage
        have.last = Math.max(have.last, target.last)
      }
      else out.targets.set(key, { ...target })
    }
    for (const [sec, damage] of tally.timeline) out.timeline.set(sec, (out.timeline.get(sec) || 0) + damage)
    out.recent = [...out.recent, ...tally.recent].slice(-MAX_RECENT)
    if (!lean) {
      out.marks = out.marks.concat(tally.marks)
      out.lines = out.lines.concat(tally.lines)
    }
  }
  if (out.marks.length > 20000) out.marks = out.marks.slice(-20000)
  if (out.lines.length > 12000) out.lines = out.lines.slice(-12000)
  return out
}

function joinActors(into: Map<string, Actor>, from: Map<string, Actor>) {
  for (const [key, row] of from) {
    let actor = into.get(key)
    if (!actor) {
      actor = { ...row, damage: 0, healing: 0, hits: 0, crits: 0, misses: 0, abilities: new Map() }
      into.set(key, actor)
    }
    actor.damage += row.damage
    actor.healing += row.healing
    actor.hits += row.hits
    actor.crits += row.crits
    actor.misses += row.misses
    actor.pet ||= row.pet
    actor.sided ||= row.sided
    actor.charm ||= row.charm
    for (const [name, add] of row.abilities) {
      const have = actor.abilities.get(name)
      if (!have) {
        actor.abilities.set(name, { ...add })
        continue
      }
      if (add.hits > 0) have.min = have.hits > 0 ? Math.min(have.min, add.min) : add.min
      have.max = Math.max(have.max, add.max)
      have.damage += add.damage
      have.healing += add.healing
      have.hits += add.hits
      have.crits += add.crits
      have.misses += add.misses
      have.resists += add.resists
      have.shield += add.shield
      have.lands += add.lands
      have.bossLands += add.bossLands
      have.bossResists += add.bossResists
    }
  }
}

function takeOut(from: Tally, fight: Tally) {
  const less = (a: number, b: number) => Math.max(0, a - b)
  from.overheal = less(from.overheal, fight.overheal)
  from.absorbs = less(from.absorbs, fight.absorbs)
  from.kills = less(from.kills, fight.kills)
  from.xpPct = less(from.xpPct, fight.xpPct)
  from.shield = less(from.shield, fight.shield)
  from.procDamage = less(from.procDamage, fight.procDamage)
  from.procFires = less(from.procFires, fight.procFires)
  if (from.bow && fight.bow) takeBow(from.bow, fight.bow)
  takeOutActors(from.actors, fight.actors)
  takeOutActors(from.incoming, fight.incoming)
  for (const [key, row] of fight.procs) {
    const have = from.procs.get(key)
    if (!have) continue
    for (const field of ["count", "hits", "fires", "resists", "bossFires", "bossResists", "bossDamage", "crits", "damage", "healing"] as const) have[field] = less(have[field], row[field])
    for (const field of ["affinityWithFires", "affinityWithoutFires", "affinityWithDamage", "affinityWithoutDamage", "affinityWithHealing", "affinityWithoutHealing", "meleeFires", "rangedFires", "unknownSwingFires"] as const) have[field] = less(have[field] || 0, row[field] || 0)
    have.swing = swingSummary(have)
    if (!have.count && !have.resists) from.procs.delete(key)
  }
  for (const [key, target] of fight.targets) {
    const have = from.targets.get(key)
    if (!have) continue
    have.playerDamage = less(have.playerDamage, target.playerDamage)
    if (!have.playerDamage) from.targets.delete(key)
  }
  for (const [sec, damage] of fight.timeline) {
    const rest = less(from.timeline.get(sec) || 0, damage)
    if (rest) from.timeline.set(sec, rest)
    else from.timeline.delete(sec)
  }
}

function takeOutActors(from: Map<string, Actor>, gone: Map<string, Actor>) {
  const fields = ["damage", "healing", "hits", "crits", "misses"] as const
  for (const [key, row] of gone) {
    const actor = from.get(key)
    if (!actor) continue
    for (const field of fields) actor[field] = Math.max(0, actor[field] - row[field])
    for (const [name, less] of row.abilities) {
      const have = actor.abilities.get(name)
      if (!have) continue
      for (const field of [...fields, "resists", "shield", "lands", "bossLands", "bossResists"] as const) have[field] = Math.max(0, have[field] - less[field])
      if (!have.hits && !have.misses && !have.resists && !have.healing && !have.damage) actor.abilities.delete(name)
    }
    if (!actor.abilities.size && !actor.damage && !actor.healing && !actor.misses) from.delete(key)
  }
}

/** `older` rows come first in time, so their recent hits go in front. */
function addProcRow(existing: ProcRow, row: ProcRow, older: boolean) {
  existing.count += row.count
  existing.hits += row.hits
  existing.fires += row.fires
  existing.resists += row.resists
  existing.bossFires += row.bossFires
  existing.bossResists += row.bossResists
  existing.bossDamage += row.bossDamage
  existing.crits += row.crits
  existing.max = Math.max(existing.max, row.max)
  existing.damage += row.damage
  existing.healing += row.healing
  existing.recent = (older ? [...row.recent, ...existing.recent] : [...existing.recent, ...row.recent]).slice(-PROC_RECENT_CAP)
  for (const rank of row.ranks) if (!existing.ranks.includes(rank)) existing.ranks.push(rank)
  existing.affinityWithFires = (existing.affinityWithFires || 0) + (row.affinityWithFires || 0)
  existing.affinityWithoutFires = (existing.affinityWithoutFires || 0) + (row.affinityWithoutFires || 0)
  existing.affinityWithDamage = (existing.affinityWithDamage || 0) + (row.affinityWithDamage || 0)
  existing.affinityWithoutDamage = (existing.affinityWithoutDamage || 0) + (row.affinityWithoutDamage || 0)
  existing.affinityWithHealing = (existing.affinityWithHealing || 0) + (row.affinityWithHealing || 0)
  existing.affinityWithoutHealing = (existing.affinityWithoutHealing || 0) + (row.affinityWithoutHealing || 0)
  existing.meleeFires = (existing.meleeFires || 0) + (row.meleeFires || 0)
  existing.rangedFires = (existing.rangedFires || 0) + (row.rangedFires || 0)
  existing.unknownSwingFires = (existing.unknownSwingFires || 0) + (row.unknownSwingFires || 0)
  existing.swing = swingSummary(existing)
}

function sameNameProc(link: { sameName?: boolean; buff: string } | null): boolean {
  // Same-name procs such as Vampiric Embrace share the buff's name. Match any rank.
  // The VIII to IV mapping stays inferred in the catalog note.
  return Boolean(link?.sameName)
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

interface ProcFire {
  owner: string
  ownerKind: "you" | "pet"
  hit: ProcHit
}

interface PendingExalt {
  t: number
  item: string
  phrase: string
  effect: string | null
  fight: Tally | null
  fire: ProcFire
}

/** One row per owner and proc, so your Puma Maw and your pet's Puma Maw stay apart. */
function procKey(ownerKind: "you" | "pet", owner: string, name: string): string {
  return `${ownerKind === "you" ? "you" : `pet:${owner.trim().toLowerCase()}`}|${spellKey(name)}`
}

function copyProc(row: ProcRow): ProcRow {
  return { ...row, ranks: [...row.ranks], recent: row.recent.map((hit) => ({ ...hit })) }
}

function swingSummary(row: ProcRow): "melee" | "ranged" | "mixed" | "unknown" {
  const melee = row.meleeFires || 0
  const ranged = row.rangedFires || 0
  if (melee && ranged) return "mixed"
  if (melee) return "melee"
  if (ranged) return "ranged"
  return "unknown"
}

/** Fight-window rows after Reset fight: only what landed after the reset. */
function deltaProc(now: ProcRow, base: ProcRow | undefined, resetT: number): ProcRow | null {
  const row = copyProc(now)
  if (base) {
    row.count = Math.max(0, now.count - base.count)
    row.hits = Math.max(0, now.hits - base.hits)
    row.fires = Math.max(0, now.fires - base.fires)
    row.resists = Math.max(0, now.resists - base.resists)
    row.bossFires = Math.max(0, now.bossFires - base.bossFires)
    row.bossResists = Math.max(0, now.bossResists - base.bossResists)
    row.bossDamage = Math.max(0, now.bossDamage - base.bossDamage)
    row.crits = Math.max(0, now.crits - base.crits)
    row.damage = Math.max(0, now.damage - base.damage)
    row.healing = Math.max(0, now.healing - base.healing)
    row.affinityWithFires = Math.max(0, (now.affinityWithFires || 0) - (base.affinityWithFires || 0))
    row.affinityWithoutFires = Math.max(0, (now.affinityWithoutFires || 0) - (base.affinityWithoutFires || 0))
    row.affinityWithDamage = Math.max(0, (now.affinityWithDamage || 0) - (base.affinityWithDamage || 0))
    row.affinityWithoutDamage = Math.max(0, (now.affinityWithoutDamage || 0) - (base.affinityWithoutDamage || 0))
    row.affinityWithHealing = Math.max(0, (now.affinityWithHealing || 0) - (base.affinityWithHealing || 0))
    row.affinityWithoutHealing = Math.max(0, (now.affinityWithoutHealing || 0) - (base.affinityWithoutHealing || 0))
    row.meleeFires = Math.max(0, (now.meleeFires || 0) - (base.meleeFires || 0))
    row.rangedFires = Math.max(0, (now.rangedFires || 0) - (base.rangedFires || 0))
    row.unknownSwingFires = Math.max(0, (now.unknownSwingFires || 0) - (base.unknownSwingFires || 0))
    row.swing = swingSummary(row)
  }
  if (!base) return row
  row.recent = now.recent.filter((hit) => hit.t > resetT).map((hit) => ({ ...hit }))
  if (!row.count && !row.fires && !row.damage && !row.healing) return null
  // An older hit must not stand as the biggest since the reset. Zero means the rows kept cannot tell.
  const landed = row.recent.filter((hit) => hit.kind === "damage" || hit.kind === "heal")
  if (now.max <= base.max) row.max = landed.length >= row.hits ? Math.max(0, ...landed.map((hit) => hit.amount)) : 0
  return row
}
