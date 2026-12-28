import type { ObservedDuration } from "./buffprocs"
import type { ChaseEntry, ExaltBuild } from "./exaltations"
import type { ProcRule } from "./fold"
import type { RaidMark } from "./lockouts"
import type { QuestProgress } from "./quests"
import type { RaceBook } from "./races"
import { defaultUpgradeState, readUpgradeState, type UpgradeState } from "./upgrades"
import { readSpawnSaved, type SpawnSaved } from "./spawns"
import { readFightEdits, type FightEdits } from "./fightEdits"
import { cloneBuilds, cloneChase, readBuilds, readChase } from "./exaltations"
import { readMarks } from "./lockouts"
import { cloneQuestProgress, readQuestProgress } from "./quests"
import { cloneRaceBook, readRaceBook } from "./races"

/** Settings that belong to one eqlog character, not the whole install. */
export interface CharacterState {
  classes: [string, string, string]
  classSource: "auto" | "manual"
  loadoutMode: "single" | "group"
  groupRecipient: string
  levelOverride: number | null
  keepScribed: "unknown" | "kept" | "rescribed"
  epicDone: Record<string, Record<string, boolean>>
  epicHoldOff: Record<string, Record<string, boolean>>
  procRules: ProcRule[]
  observed: ObservedDuration[]
  exaltBuilds: ExaltBuild[]
  exaltBuild: string | null
  exaltDismissed: string[]
  exaltExtras: ChaseEntry[]
  questProgress: QuestProgress
  raceBook: RaceBook
  raidMarks: Record<string, RaidMark[]>
  fightEdits: FightEdits
  spawnTimers: SpawnSaved
  upgradeState: UpgradeState
}

export function characterKey(character: string, server: string | null): string {
  return `${character}_${server || "unknown"}`.toLowerCase()
}

export function defaultCharacter(): CharacterState {
  return {
    classes: ["Shadow Knight", "Necromancer", "Shaman"],
    classSource: "auto",
    loadoutMode: "single",
    groupRecipient: "Shadow Knight",
    levelOverride: null,
    keepScribed: "unknown",
    epicDone: {},
    epicHoldOff: {},
    procRules: [],
    observed: [],
    exaltBuilds: [],
    exaltBuild: null,
    exaltDismissed: [],
    exaltExtras: [],
    questProgress: readQuestProgress(null),
    raceBook: {},
    raidMarks: {},
    fightEdits: { hidden: [], merged: [] },
    spawnTimers: { timers: [], cleared: [] },
    upgradeState: defaultUpgradeState()
  }
}

export function cloneCharacter(state: CharacterState): CharacterState {
  const epicDone: Record<string, Record<string, boolean>> = {}
  for (const [klass, steps] of Object.entries(state.epicDone || {})) {
    if (steps && typeof steps === "object") epicDone[klass] = { ...steps }
  }
  const epicHoldOff: Record<string, Record<string, boolean>> = {}
  for (const [klass, steps] of Object.entries(state.epicHoldOff || {})) {
    if (steps && typeof steps === "object") epicHoldOff[klass] = { ...steps }
  }
  return {
    classes: [state.classes[0], state.classes[1], state.classes[2]],
    classSource: state.classSource === "manual" ? "manual" : "auto",
    loadoutMode: state.loadoutMode === "group" ? "group" : "single",
    groupRecipient: state.groupRecipient,
    levelOverride: state.levelOverride,
    keepScribed: state.keepScribed === "kept" || state.keepScribed === "rescribed" ? state.keepScribed : "unknown",
    epicDone,
    epicHoldOff,
    procRules: (state.procRules || []).map((rule) => ({ ...rule })),
    observed: (state.observed || []).map((row) => ({
      ...row,
      samples: [...(row.samples || [])],
      ids: Array.isArray(row.ids) ? [...row.ids] : undefined
    })),
    exaltBuilds: cloneBuilds(state.exaltBuilds),
    exaltBuild: typeof state.exaltBuild === "string" && state.exaltBuild.trim() ? state.exaltBuild.trim() : null,
    exaltDismissed: [...(state.exaltDismissed || [])].filter((row) => typeof row === "string"),
    exaltExtras: cloneChase(state.exaltExtras),
    questProgress: cloneQuestProgress(state.questProgress),
    raceBook: cloneRaceBook(state.raceBook),
    raidMarks: readMarks(state.raidMarks),
    fightEdits: readFightEdits(state.fightEdits),
    spawnTimers: readSpawnSaved(state.spawnTimers),
    upgradeState: readUpgradeState(state.upgradeState)
  }
}

export function plannerFields(value: unknown): Pick<CharacterState, "epicHoldOff" | "exaltBuilds" | "exaltBuild" | "exaltDismissed" | "exaltExtras" | "questProgress" | "raceBook" | "raidMarks" | "fightEdits" | "spawnTimers" | "upgradeState"> {
  const record = value && typeof value === "object" ? value as Partial<CharacterState> : {}
  const filled = cloneCharacter({
    ...defaultCharacter(),
    epicHoldOff: record.epicHoldOff || {},
    exaltBuilds: readBuilds(record.exaltBuilds),
    exaltBuild: typeof record.exaltBuild === "string" ? record.exaltBuild : null,
    exaltDismissed: Array.isArray(record.exaltDismissed) ? record.exaltDismissed.filter((row) => typeof row === "string") : [],
    exaltExtras: readChase(record.exaltExtras),
    questProgress: readQuestProgress(record.questProgress),
    raceBook: readRaceBook(record.raceBook),
    raidMarks: readMarks(record.raidMarks),
    fightEdits: readFightEdits(record.fightEdits),
    spawnTimers: readSpawnSaved(record.spawnTimers),
    upgradeState: readUpgradeState(record.upgradeState)
  })
  return {
    epicHoldOff: filled.epicHoldOff,
    exaltBuilds: filled.exaltBuilds,
    exaltBuild: filled.exaltBuild,
    exaltDismissed: filled.exaltDismissed,
    exaltExtras: filled.exaltExtras,
    questProgress: filled.questProgress,
    raceBook: filled.raceBook,
    raidMarks: filled.raidMarks,
    fightEdits: filled.fightEdits,
    spawnTimers: filled.spawnTimers,
    upgradeState: filled.upgradeState
  }
}
