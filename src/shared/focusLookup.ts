import type { ExaltCatalog, ExaltEffect } from "./exaltations"
import { normalizeItemName } from "./text"

/** Shown when the logged item has no matching focus row in `data/exaltations.json`. */
export const UNKNOWN_FOCUS_NOTE = "Exaltation line (effect not in catalog)."

export const EXALT_PAIR_MS = 2000
/** Mana flickers can land several seconds after a long cast began. */
export const EXALT_CAST_LOOKBACK_MS = 12000

export type ExaltPairKind = "cast" | "damage" | "heal"

export interface FocusLookup {
  item: string
  effect: string | null
  effectId: string | null
  note: string
}

/** Strip exaltation suffixes and apostrophes so `Djarn's` matches catalog `Djarns`. */
export function exaltItemKey(name: string): string {
  return normalizeItemName(name)
}

function phraseFamily(phrase: string): ((effectName: string) => boolean) | null {
  switch (phrase) {
    case "feels alive with power":
      return (name) => /^(burning affliction|improved damage|improved healing|improved vampirism)\b/i.test(name)
    case "flickers with a pale light":
      return (name) => /mana preservation|efficiency/i.test(name)
    case "shimmers briefly":
      return (name) => /haste/i.test(name)
    case "sparkles":
      return (name) => /^extended\b/i.test(name)
    default:
      return null
  }
}

function focusEffectsFor(catalog: ExaltCatalog | null | undefined, item: string): ExaltEffect[] {
  if (!catalog) return []
  const key = exaltItemKey(item)
  const found: ExaltEffect[] = []
  for (const effect of catalog.effects) {
    if (effect.kind !== "focus") continue
    if (effect.sources.some((source) => exaltItemKey(source.item) === key)) found.push(effect)
  }
  return found
}

/**
 * Map a logged exaltation item to its catalog focus. Phrase family breaks ties
 * when one item lists more than one focus. Unknown items stay unnamed.
 */
export function lookupFocusEffect(
  catalog: ExaltCatalog | null | undefined,
  item: string,
  phrase: string
): FocusLookup {
  const matches = focusEffectsFor(catalog, item)
  const family = phraseFamily(phrase)
  const picked =
    matches.length === 1
      ? matches[0]
      : family
        ? matches.find((effect) => family(effect.name)) || null
        : null
  if (!picked) return { item, effect: null, effectId: null, note: UNKNOWN_FOCUS_NOTE }
  return {
    item,
    effect: picked.name,
    effectId: picked.id,
    note: focusNote(picked.name, null)
  }
}

export function focusNote(effect: string | null, spell: string | null): string {
  if (!effect) return spell ? `${UNKNOWN_FOCUS_NOTE} Seen with ${spell}.` : UNKNOWN_FOCUS_NOTE
  if (spell) return `${effect}. Seen with ${spell}.`
  return `${effect}. Focus effect from the exaltation catalog.`
}

/** Which later player event this phrase prefers inside the pairing window. */
export function exaltPrefers(phrase: string, kind: ExaltPairKind): boolean {
  if (phrase === "shimmers briefly") return kind === "cast"
  if (phrase === "feels alive with power") return kind === "damage" || kind === "heal"
  return kind === "cast" || kind === "damage" || kind === "heal"
}

/** After the window closes, only mana and duration lines may use a nearby cast. */
export function exaltFallsBackToCast(phrase: string): boolean {
  return phrase === "flickers with a pale light" || phrase === "sparkles"
}

export function exaltCastLookbackMs(phrase: string): number {
  return phrase === "flickers with a pale light" ? EXALT_CAST_LOOKBACK_MS : EXALT_PAIR_MS
}
