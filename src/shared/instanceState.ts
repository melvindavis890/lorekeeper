import { parseInstanceName } from "./parse"
import { describeZone, zoneLabel, type ZoneHit } from "./zones"

export type InstanceClass = "raid" | "crawl" | "normal" | "undecided"

const CRAWL_DIFFICULTIES = new Set(["Normal", "Awakened", "Adaptive", "Fused", "Refined"])

export function classifyInstance(input: {
  created?: boolean
  createId?: number | null
  raidMessage?: boolean
  zoneIn?: string | null
  suffix?: "group" | "solo" | null
  tier?: number | null
  difficulty?: string | null
  zone?: string | null
}): InstanceClass {
  if (input.raidMessage) return "raid"
  if (input.created && input.createId == null) return "raid"
  const parsed = input.zoneIn ? parseInstanceName(input.zoneIn) : null
  const suffix = input.suffix ?? parsed?.suffix ?? null
  const tier = input.tier ?? parsed?.tier ?? null
  const difficulty = input.difficulty ?? parsed?.difficulty ?? null
  const zone = input.zone || parsed?.zone || ""
  if (suffix) return "normal"
  if (input.created && !input.zoneIn) return "undecided"
  if (tier == null) return "undecided"
  if (tier < 0 || tier > 4 || !difficulty || !CRAWL_DIFFICULTIES.has(difficulty)) return "undecided"
  const kind = describeZone(zone).kind
  if (kind === "outdoor" || kind === "city") return "normal"
  return "crawl"
}

/** Crawl, entered-raid, and never-entered raid holds last this long. */
export const INSTANCE_HOLD_MS = 3 * 60 * 60 * 1000
/** A raid that is created and never entered ends after this long. */
export const RAID_ENTER_MS = INSTANCE_HOLD_MS
const RAID_ADD_MS = 2 * 60 * 1000

export interface InstanceIdentity {
  zone: string
  place: string
  suffix: "solo" | "group" | null
  tier: number | null
  difficulty: string | null
  createId: number | null
  kind: InstanceClass
  createT: number
  enteredAt: number
}

export interface MachineState {
  zone: string
  place: string
  suffix: "solo" | "group" | null
  tier: number | null
  difficulty: string | null
  identity: InstanceIdentity | null
  pendingZone: string
  pendingT: number
  pendingCreateId: number | null
  inviteZone: string
  inviteT: number
  inviteSuffix: "solo" | "group" | null
  inviteTier: number | null
  inviteDifficulty: string | null
  crawlOn: boolean
  crawlArmed: boolean
  crawlAuto: boolean
  crawlPlace: string
  crawlZone: string
  crawlStartT: number
  crawlActivatedAt: number
  raidOn: boolean
  raidZone: string
  raidPlace: string
  raidCreateT: number
  raidEnteredAt: number
  suppressAuto: boolean
  suppressRaid: boolean
  suppressZone: string
  suppressAt: number
  restored: boolean
  live: boolean
}

export type InstanceEvent =
  | { kind: "zone"; t: number; zone: ZoneHit; live?: boolean }
  | { kind: "create"; t: number; zone: string; id: number | null }
  | { kind: "add"; t: number; zone: string; suffix: "solo" | "group" | null }
  | { kind: "remove"; t: number; zone: string; suffix: "solo" | "group" | null; live?: boolean }
  | { kind: "invite"; t: number; zone: string; suffix: "solo" | "group" | null; tier: number | null; difficulty: string | null }
  | { kind: "raid-message"; t: number }
  | { kind: "complete"; t: number; live?: boolean }
  | { kind: "crawl-xp"; t: number }
  | { kind: "manual"; t: number; on: boolean; now: number; bind?: boolean }
  | { kind: "expire"; t: number }

export type InstanceEffect =
  | { type: "clear-timers"; zone: string; t: number }
  | { type: "open-crawl"; t: number; zone: string; auto: boolean; tier: number | null; difficulty: string | null }
  | { type: "close-crawl"; t: number; outcome: "completed" | "abandoned" }
  | { type: "bind-crawl"; place: string; zone: string; t: number }
  | { type: "open-raid-window"; place: string; zone: string; t: number }
  | { type: "close-raid-window"; zone: string; t: number }

export function emptyMachineState(): MachineState {
  return {
    zone: "",
    place: "",
    suffix: null,
    tier: null,
    difficulty: null,
    identity: null,
    pendingZone: "",
    pendingT: 0,
    pendingCreateId: null,
    inviteZone: "",
    inviteT: 0,
    inviteSuffix: null,
    inviteTier: null,
    inviteDifficulty: null,
    crawlOn: false,
    crawlArmed: false,
    crawlAuto: false,
    crawlPlace: "",
    crawlZone: "",
    crawlStartT: 0,
    crawlActivatedAt: 0,
    raidOn: false,
    raidZone: "",
    raidPlace: "",
    raidCreateT: 0,
    raidEnteredAt: 0,
    suppressAuto: false,
    suppressRaid: false,
    suppressZone: "",
    suppressAt: 0,
    restored: false,
    live: true
  }
}

function sameZone(a: string, b: string): boolean {
  return a.trim().toLowerCase().replace(/^the\s+/, "") === b.trim().toLowerCase().replace(/^the\s+/, "")
}

function instanceStyle(state: MachineState): boolean {
  if (state.suffix) return true
  return state.tier != null && state.tier >= 0 && state.tier <= 4 && Boolean(state.difficulty)
}

function zoneClass(state: MachineState): InstanceClass {
  return classifyInstance({
    suffix: state.suffix,
    tier: state.tier,
    difficulty: state.difficulty,
    zone: state.zone
  })
}

function clearPending(state: MachineState) {
  state.pendingZone = ""
  state.pendingT = 0
  state.pendingCreateId = null
}

function endRaid(state: MachineState, t: number, effects: InstanceEffect[]) {
  if (!state.raidOn) return
  effects.push({ type: "close-raid-window", zone: state.raidZone, t })
  state.raidOn = false
  state.raidZone = ""
  state.raidPlace = ""
  state.raidCreateT = 0
  state.raidEnteredAt = 0
}

function endCrawl(state: MachineState, t: number, outcome: "completed" | "abandoned", effects: InstanceEffect[]) {
  if (!state.crawlOn) return
  effects.push({ type: "close-crawl", t, outcome })
  state.crawlOn = false
  state.crawlArmed = false
  state.crawlAuto = false
  state.crawlPlace = ""
  state.crawlZone = ""
  state.crawlStartT = 0
  state.crawlActivatedAt = 0
}

function bindCrawl(state: MachineState, t: number, effects: InstanceEffect[]) {
  if (!state.crawlOn || !state.crawlArmed || !instanceStyle(state) || !state.place) return
  state.crawlArmed = false
  state.crawlPlace = state.place
  state.crawlZone = state.zone
  clearPending(state)
  if (state.crawlAuto || !state.crawlActivatedAt) state.crawlActivatedAt = t
  if (!state.crawlStartT) state.crawlStartT = t
  effects.push({ type: "bind-crawl", place: state.place, zone: state.zone, t })
  effects.push({ type: "open-crawl", t: state.crawlStartT, zone: state.zone, auto: state.crawlAuto, tier: state.tier, difficulty: state.difficulty })
}

function bindRaid(state: MachineState, t: number, effects: InstanceEffect[]) {
  if (!state.raidOn) return
  if (!state.raidEnteredAt) state.raidEnteredAt = t
  state.raidPlace = state.place
  effects.push({ type: "open-raid-window", place: state.place, zone: state.raidZone, t: state.raidEnteredAt })
}

function startCrawl(state: MachineState, t: number, auto: boolean, effects: InstanceEffect[]) {
  if (state.crawlOn || state.raidOn) return
  state.crawlOn = true
  state.crawlArmed = true
  state.crawlAuto = auto
  state.crawlStartT = state.pendingT || t
  state.crawlActivatedAt = t
  state.crawlPlace = ""
  state.crawlZone = ""
  clearPending(state)
  bindCrawl(state, t, effects)
}

/**
 * Apply one instance event. The caller feeds each log line once, in order.
 * `effects` is false while replaying lines that were already counted.
 */
export function nextInstanceState(prev: MachineState, event: InstanceEvent, withEffects = true): { state: MachineState; effects: InstanceEffect[] } {
  const state = { ...prev, identity: prev.identity ? { ...prev.identity } : null }
  const effects: InstanceEffect[] = []
  const emit = withEffects

  if (event.kind === "expire") {
    if (state.suppressAt && event.t - state.suppressAt >= INSTANCE_HOLD_MS) {
      state.suppressAuto = false
      state.suppressRaid = false
      state.suppressZone = ""
      state.suppressAt = 0
    }
    if (state.pendingT && event.t - state.pendingT >= INSTANCE_HOLD_MS) clearPending(state)
    if (state.raidOn && !state.raidEnteredAt && state.raidCreateT && event.t - state.raidCreateT >= RAID_ENTER_MS) endRaid(state, event.t, effects)
    if (state.raidOn && state.raidEnteredAt && event.t - state.raidEnteredAt >= INSTANCE_HOLD_MS) endRaid(state, event.t, effects)
    if (state.crawlOn && state.crawlActivatedAt && event.t - state.crawlActivatedAt >= INSTANCE_HOLD_MS) endCrawl(state, event.t, "abandoned", effects)
    return { state, effects: emit ? effects : [] }
  }

  if (event.kind === "zone") {
    state.zone = event.zone.base
    state.place = zoneLabel(event.zone)
    state.suffix = event.zone.scope === "Group" ? "group" : event.zone.scope === "Solo" ? "solo" : null
    state.tier = event.zone.tier
    state.difficulty = event.zone.difficulty
    if (state.raidOn && sameZone(state.zone, state.raidZone)) {
      if (instanceStyle(state)) {
        if (state.raidPlace && state.raidPlace !== state.place) endRaid(state, event.t, effects)
        else bindRaid(state, event.t, effects)
      } else if (state.raidEnteredAt) {
        endRaid(state, event.t, effects)
      }
    } else if (state.pendingZone && sameZone(state.zone, state.pendingZone)) {
      const kind = zoneClass(state)
      if (kind === "normal") clearPending(state)
      else if (kind === "crawl") startCrawl(state, event.t, true, effects)
    }
    if (state.crawlOn && state.crawlArmed && (event.live !== false || state.crawlAuto)) bindCrawl(state, event.t, effects)
    else if (state.crawlOn && !state.crawlArmed && state.crawlPlace && state.place !== state.crawlPlace && instanceStyle(state) && sameZone(state.zone, state.crawlZone)) {
      endCrawl(state, event.t, "abandoned", effects)
    }
    state.identity = state.raidOn || state.crawlOn || state.pendingZone ? {
      zone: state.zone,
      place: state.place,
      suffix: state.suffix,
      tier: state.tier,
      difficulty: state.difficulty,
      createId: state.pendingCreateId,
      kind: state.raidOn ? "raid" : state.crawlOn ? "crawl" : "undecided",
      createT: state.raidCreateT || state.pendingT || state.crawlStartT,
      enteredAt: state.raidEnteredAt || state.crawlActivatedAt
    } : null
    return { state, effects: emit ? effects : [] }
  }

  if (event.kind === "invite") {
    state.inviteZone = event.zone
    state.inviteT = event.t
    state.inviteSuffix = event.suffix
    state.inviteTier = event.tier
    state.inviteDifficulty = event.difficulty
    return { state, effects: [] }
  }

  if (event.kind === "create" || event.kind === "add") {
    effects.push({ type: "clear-timers", zone: event.zone, t: event.t })
    const raidAdd = event.kind === "add" && state.raidOn && !state.raidEnteredAt && sameZone(state.raidZone, event.zone) && event.t - state.raidCreateT <= RAID_ADD_MS
    if (raidAdd) return { state, effects: emit ? effects : [] }
    if (state.raidOn) endRaid(state, event.t, effects)
    if (state.crawlOn && !state.crawlArmed) endCrawl(state, event.t, "abandoned", effects)
    else clearPending(state)
    if (event.kind === "create") {
      state.suppressAuto = false
      state.suppressRaid = false
      state.suppressZone = ""
      state.suppressAt = 0
      if (classifyInstance({ created: true, createId: event.id, zone: event.zone }) === "raid") {
        state.raidOn = true
        state.raidZone = event.zone
        state.raidPlace = ""
        state.raidCreateT = event.t
        state.raidEnteredAt = 0
        return { state, effects: emit ? effects : [] }
      }
      if (classifyInstance({ zone: event.zone, tier: 0, difficulty: "Normal" }) === "normal") return { state, effects: emit ? effects : [] }
      state.pendingZone = event.zone
      state.pendingT = event.t
      state.pendingCreateId = event.id
      return { state, effects: emit ? effects : [] }
    }
    const invite = state.inviteZone && sameZone(state.inviteZone, event.zone) ? state : null
    state.inviteZone = ""
    if (state.suppressAuto && state.suppressZone && sameZone(state.suppressZone, event.zone)) return { state, effects: emit ? effects : [] }
    state.suppressAuto = false
    state.suppressRaid = false
    state.suppressZone = ""
    state.suppressAt = 0
    if (invite && classifyInstance({ suffix: invite.inviteSuffix, tier: invite.inviteTier, difficulty: invite.inviteDifficulty, zone: event.zone }) === "normal") {
      return { state, effects: emit ? effects : [] }
    }
    if (event.suffix) return { state, effects: emit ? effects : [] }
    state.pendingZone = event.zone
    state.pendingT = invite?.inviteT || event.t
    state.pendingCreateId = null
    return { state, effects: emit ? effects : [] }
  }

  if (event.kind === "remove") {
    effects.push({ type: "clear-timers", zone: event.zone, t: event.t })
    if (state.raidOn && sameZone(state.raidZone, event.zone)) endRaid(state, event.t, effects)
    if (state.suppressZone && sameZone(state.suppressZone, event.zone)) {
      state.suppressAuto = false
      state.suppressRaid = false
      state.suppressZone = ""
      state.suppressAt = 0
    }
    if (event.suffix) return { state, effects: emit ? effects : [] }
    if (state.crawlOn && state.crawlArmed && !state.crawlAuto) return { state, effects: emit ? effects : [] }
    if (state.crawlOn && state.crawlZone && sameZone(state.crawlZone, event.zone) && (event.live !== false || state.restored || state.crawlAuto)) endCrawl(state, event.t, "abandoned", effects)
    else if (state.pendingZone && sameZone(state.pendingZone, event.zone)) clearPending(state)
    return { state, effects: emit ? effects : [] }
  }

  if (event.kind === "raid-message") {
    if (state.suppressRaid) return { state, effects: [] }
    const zone = state.zone || state.pendingZone || state.raidZone
    if (!zone) return { state, effects: [] }
    if (state.crawlOn && state.crawlAuto && (!state.crawlZone || sameZone(state.crawlZone, zone))) endCrawl(state, event.t, "abandoned", effects)
    if (state.pendingZone && sameZone(state.pendingZone, zone)) clearPending(state)
    if (state.raidOn && state.raidZone && !sameZone(state.raidZone, zone)) endRaid(state, event.t, effects)
    state.raidOn = true
    state.raidZone = zone
    state.raidCreateT = state.raidCreateT || event.t
    if (state.zone && sameZone(state.zone, zone)) bindRaid(state, event.t, effects)
    return { state, effects: emit ? effects : [] }
  }

  if (event.kind === "complete" || event.kind === "crawl-xp") {
    if (event.kind === "complete" && event.live === false && state.crawlOn && !state.crawlAuto && !state.restored) return { state, effects: [] }
    if (!state.crawlOn && state.pendingZone) startCrawl(state, event.t, true, effects)
    if (state.crawlOn) endCrawl(state, event.t, "completed", effects)
    return { state, effects: emit ? effects : [] }
  }

  if (event.kind === "manual") {
    if (!event.on) {
      if (state.crawlOn) {
        state.suppressAuto = true
        state.suppressZone = state.crawlZone || state.pendingZone
        state.suppressAt = event.t || event.now
      }
      if (state.raidOn) {
        state.suppressRaid = true
        state.suppressZone = state.raidZone
        state.suppressAt = event.t || event.now
        endRaid(state, event.t || event.now, effects)
      }
      if (state.crawlOn) endCrawl(state, event.t || event.now, "abandoned", effects)
      else clearPending(state)
      return { state, effects: emit ? effects : [] }
    }
    if (state.raidOn) return { state, effects: [] }
    state.suppressAuto = false
    state.suppressRaid = false
    state.suppressZone = ""
    state.suppressAt = 0
    if (state.pendingZone) startCrawl(state, event.now, false, effects)
    else {
      state.crawlOn = true
      state.crawlArmed = true
      state.crawlAuto = false
      state.crawlStartT = event.t || event.now
      state.crawlActivatedAt = event.now
      if (event.bind !== false) bindCrawl(state, event.t || event.now, effects)
    }
    return { state, effects: emit ? effects : [] }
  }

  return { state, effects: [] }
}

export function crawlMuted(state: MachineState, place = state.place): boolean {
  return state.crawlOn && !state.crawlArmed && Boolean(state.crawlPlace) && place === state.crawlPlace
}

export function raidMuted(state: MachineState, place = state.place): boolean {
  return Boolean(state.raidOn && state.raidEnteredAt && state.raidPlace && place === state.raidPlace)
}
