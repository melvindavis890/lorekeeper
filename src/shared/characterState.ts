import type { ObservedDuration } from "./buffprocs"
import type { ProcRule } from "./fold"

/** Settings that belong to one eqlog character, not the whole install. */
export interface CharacterState {
  classes: [string, string, string]
  classSource: "auto" | "manual"
  loadoutMode: "single" | "group"
  groupRecipient: string
  levelOverride: number | null
  keepScribed: "unknown" | "kept" | "rescribed"
  epicDone: Record<string, Record<string, boolean>>
  procRules: ProcRule[]
  observed: ObservedDuration[]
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
    procRules: [],
    observed: []
  }
}

export function cloneCharacter(state: CharacterState): CharacterState {
  const epicDone: Record<string, Record<string, boolean>> = {}
  for (const [klass, steps] of Object.entries(state.epicDone || {})) {
    if (steps && typeof steps === "object") epicDone[klass] = { ...steps }
  }
  return {
    classes: [state.classes[0], state.classes[1], state.classes[2]],
    classSource: state.classSource === "manual" ? "manual" : "auto",
    loadoutMode: state.loadoutMode === "group" ? "group" : "single",
    groupRecipient: state.groupRecipient,
    levelOverride: state.levelOverride,
    keepScribed: state.keepScribed === "kept" || state.keepScribed === "rescribed" ? state.keepScribed : "unknown",
    epicDone,
    procRules: (state.procRules || []).map((rule) => ({ ...rule })),
    observed: (state.observed || []).map((row) => ({ ...row, samples: [...(row.samples || [])] }))
  }
}
