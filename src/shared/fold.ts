import { interpretEvent, linkForProc, procAttribution, type BuffProcIndex } from "./buffprocs"
import { specialLane, type LogEvent, type ProcSourceType } from "./parse"
import { spellBase, spellKey, splitRank } from "./text"
import { namedMatch, zoneLabel, type ZoneHit } from "./zones"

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
}

export interface PetSlice {
  name: string
  damage: number
  healing: number
  hits: number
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
}

export interface Detail {
  scope: "fight" | "session"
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
}

interface Bucket {
  damage: number
  healing: number
  hits: number
  crits: number
  misses: number
  max: number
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

  touch(t: number) {
    if (!this.start) this.start = t
    this.end = t
  }
}

const QUIET_MS = 12000
const PET_LOOKBACK_MS = 5000
const MAX_RECENT = 40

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
  alerts: string[] = []
  casts = new Set<string>()
  /** Highest rank the player has cast for a buff, keyed by spellKey. */
  buffRanks = new Map<string, number>()
  readonly pets = new Set<string>()
  private links: BuffProcIndex

  private session = new Tally()
  private fights: Tally[] = []
  private fight: Tally | null = null
  private fightId = 0
  private pendingXp: { pct: number; t: number } | null = null
  private recentEvents: { t: number; ev: LogEvent; inFight: boolean }[] = []
  private rules: Map<string, ProcRule>

  constructor(character: string, rules: ProcRule[], links?: BuffProcIndex, notProcs?: Iterable<string>) {
    this.character = character || "You"
    this.rules = new Map()
    for (const rule of rules) this.rememberRule(rule)
    this.links = links ?? { byProc: new Map(), byBuff: new Map(), fades: new Map(), castable: new Set() }
    this.notProcs = new Set([...(notProcs || [])].map((name) => spellKey(name)))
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
    ev = interpretEvent(ev, this.links, this.buffRanks)
    if (ev.kind === "zone") {
      this.closeFight()
      this.zone = ev.zone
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
      this.addProc(this.session, rule?.name || ev.name, "invocation", rule?.trigger ?? null, note, 0, 0, null, false)
      if (this.fight) this.addProc(this.fight, rule?.name || ev.name, "invocation", rule?.trigger ?? null, note, 0, 0, null, false)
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
      return
    }
    if (ev.kind === "who" && this.isYou(ev.name)) {
      this.level = ev.level
      this.race = ev.race
      this.whoClasses = ev.classes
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
      this.addProc(this.session, ev.item, "item", ev.item, "Exaltation line. Possibly a focus effect, unverified. It does not include a damage number.", 0, 0, null, true)
      if (this.fight) this.addProc(this.fight, ev.item, "item", ev.item, "Exaltation line. Possibly a focus effect, unverified. It does not include a damage number.", 0, 0, null, true)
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
      this.loot.push({ item: ev.item, count: ev.count, disposition: ev.disposition, from: ev.from, t: ev.t })
      if (this.loot.length > 500) this.loot.splice(0, this.loot.length - 500)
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
    return this.fights.map((f, i) => this.summarize(f, i + 1))
  }

  /** The fight that is still open, if the last hit has not gone quiet. */
  openFightId(): number | null {
    if (!this.fight) return null
    const idx = this.fights.indexOf(this.fight)
    return idx < 0 ? null : idx + 1
  }

  detail(id: number | "session"): Detail {
    if (id === "session") return this.toDetail(this.session, "session", "Whole log")
    const fight = this.fights[id - 1]
    if (!fight) return this.toDetail(this.session, "session", "Whole log")
    return this.toDetail(fight, "fight", this.summarize(fight, id).label)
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
    for (const row of this.recentEvents) {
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
    if (this.pets.has(keyOf(name))) return true
    return new RegExp(`^${escapeReg(this.character)}\`s warder$`, "i").test(name)
  }

  private isYou(name: string): boolean {
    const n = name.toLowerCase()
    return n === "you" || n === "your" || n === this.character.toLowerCase()
  }

  private isYouTarget(name: string): boolean {
    const n = name.toLowerCase()
    return n === "you" || n === "your" || n === "yourself" || n === this.character.toLowerCase()
  }

  private friendly(name: string): boolean {
    return this.isYou(name) || this.isPetName(name)
  }

  private closeFight() {
    this.fight = null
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

  private actor(map: Map<string, Actor>, name: string, pet: boolean): Actor {
    const k = keyOf(name)
    let row = map.get(k)
    if (!row) {
      row = { name, damage: 0, healing: 0, hits: 0, crits: 0, misses: 0, pet, abilities: new Map() }
      map.set(k, row)
    } else if (pet) row.pet = true
    return row
  }

  private ability(actor: Actor, name: string, lane: string): Bucket {
    let row = actor.abilities.get(name)
    if (!row) {
      row = { damage: 0, healing: 0, hits: 0, crits: 0, misses: 0, max: 0, lane }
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
    if (incoming && !friendly) this.recordIncoming(this.session, stamped)
    if (fight) {
      this.recordDamage(fight, stamped, friendly)
      if (incoming && !friendly) this.recordIncoming(fight, stamped)
    }
    if (friendly && ev.lane !== "melee") this.considerProc(stamped, fight)
    this.noteRecent(ev.t, stamped, Boolean(fight))
  }

  private recordDamage(tally: Tally | null, ev: Extract<LogEvent, { kind: "damage" }>, friendly: boolean) {
    if (!tally) return
    tally.touch(ev.t)
    const pet = this.isPetName(ev.source)
    const actor = this.actor(tally.actors, ev.source, pet)
    actor.damage += ev.amount
    actor.hits++
    if (ev.crit) actor.crits++
    const ab = this.ability(actor, ev.ability, ev.lane)
    ab.damage += ev.amount
    ab.hits++
    if (ev.crit) ab.crits++
    ab.max = Math.max(ab.max, ev.amount)
    if (friendly) {
      const sec = Math.floor(ev.t / 1000)
      tally.timeline.set(sec, (tally.timeline.get(sec) || 0) + ev.amount)
      const tk = keyOf(ev.target)
      let target = tally.targets.get(tk)
      if (!target) {
        target = { name: ev.target, playerDamage: 0, dead: false }
        tally.targets.set(tk, target)
      }
      target.playerDamage += ev.amount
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
    const friendly = this.friendly(ev.source)
    const fight = friendly ? this.fight && ev.t - this.fight.end <= QUIET_MS ? this.fight : null : null
    this.recordHeal(this.session, ev, friendly)
    if (fight) this.recordHeal(fight, ev, friendly)
    if (friendly && ev.ability !== "Heal") this.considerProcHeal(ev, fight)
    this.noteRecent(ev.t, ev, Boolean(fight))
  }

  private recordHeal(tally: Tally | null, ev: Extract<LogEvent, { kind: "heal" }>, _friendly: boolean) {
    if (!tally) return
    tally.touch(ev.t)
    tally.overheal += ev.overheal
    const actor = this.actor(tally.actors, ev.source, this.isPetName(ev.source))
    actor.healing += ev.amount
    const ab = this.ability(actor, ev.ability, ev.overTime ? "hot" : "heal")
    ab.healing += ev.amount
    ab.hits++
    if (ev.crit) ab.crits++
    ab.max = Math.max(ab.max, ev.amount)
  }

  private addMiss(ev: Extract<LogEvent, { kind: "miss" }>) {
    const friendly = this.friendly(ev.source)
    const fight = this.ensureFight(ev.t, ev.target, friendly)
    const apply = (tally: Tally | null) => {
      if (!tally) return
      const actor = this.actor(tally.actors, ev.source, this.isPetName(ev.source))
      actor.misses++
      const ab = this.ability(actor, ev.ability, "melee")
      ab.misses++
    }
    apply(this.session)
    apply(fight)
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
    this.addProc(this.session, base, sourceType, trigger, note, ev.amount, 0, procRank, inferred)
    if (fight) this.addProc(fight, base, sourceType, trigger, note, ev.amount, 0, procRank, inferred)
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
    this.addProc(this.session, base, sourceType, trigger, note, 0, ev.amount, procRank, inferred)
    if (fight) this.addProc(fight, base, sourceType, trigger, note, 0, ev.amount, procRank, inferred)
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
    if (this.recentEvents.length > 80) {
      this.recentEvents = this.recentEvents.filter((r) => r.t >= cutoff)
    }
    if (ev.kind === "damage" || ev.kind === "heal" || ev.kind === "death") {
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
    return n
  }

  private playerHealing(tally: Tally): number {
    let n = 0
    for (const [k, a] of tally.actors) {
      if (this.isYou(a.name) || a.pet || this.pets.has(k)) n += a.healing
    }
    return n
  }

  private incomingDamage(tally: Tally): number {
    let n = 0
    for (const a of tally.incoming.values()) n += a.damage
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

  private toDetail(tally: Tally, scope: "fight" | "session", label: string): Detail {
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
      timeline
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
      .map((pet) => ({ name: pet.name, damage: pet.damage, healing: pet.healing, hits: pet.hits }))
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
        .sort((x, y) => y.damage + y.healing - (x.damage + x.healing))
        .slice(0, 14)
    }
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
