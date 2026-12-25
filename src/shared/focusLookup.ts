import type { ExaltCatalog, ExaltEffect } from "./exaltations"
import { normalizeItemName, spellKey } from "./text"

/** Shown when the logged item has no matching focus row in `data/exaltations.json`. */
export const UNKNOWN_FOCUS_NOTE = "Exaltation line (effect not in catalog)."

export const EXALT_PAIR_MS = 2000
/** Mana flickers can land several seconds after a long cast began. */
export const EXALT_CAST_LOOKBACK_MS = 12000

export type ExaltPairKind = "cast" | "damage" | "heal"
export type SpellRole =
  | "heal"
  | "dot"
  | "dd"
  | "lifetap"
  | "summon"
  | "reanimation"
  | "beneficial"
  | "detrimental"
  | "other"

export interface SpellHint {
  type: string
  buff: boolean
}

export interface FocusLookup {
  item: string
  effect: string | null
  effectId: string | null
  note: string
}

export interface PairEvent {
  kind: ExaltPairKind
  spell: string
  lane?: "spell" | "dot" | "melee" | "nonmelee" | "environment"
  hint?: SpellHint | null
}

/** Strip exaltation suffixes and apostrophes so `Djarn's` matches catalog `Djarns`. */
export function exaltItemKey(name: string): string {
  return normalizeItemName(name)
}

function phraseFamily(phrase: string): ((effectName: string) => boolean) | null {
  switch (phrase) {
    case "feels alive with power":
      return (name) => /^(burning affliction|improved damage|improved healing|improved vampirism|minor improved damage|gallenite's)\b/i.test(name)
    case "flickers with a pale light":
      return (name) => /mana preservation|efficiency|conservation|abatement/i.test(name)
    case "shimmers briefly":
      return (name) => /haste|pernicity/i.test(name)
    case "sparkles":
      return (name) => /^extended\b|diuturnity/i.test(name)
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
 * when one item lists more than one focus. A single catalog focus is kept even
 * if the phrase is unexpected, so a real log line still names the item's effect.
 * Unknown items stay unnamed.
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

export function spellTypesFromJson(json: unknown): Map<string, SpellHint> {
  const file = json as { classes?: Record<string, { spells?: { name?: string; type?: string; is_buff?: boolean }[] }> }
  const out = new Map<string, SpellHint>()
  for (const data of Object.values(file.classes || {})) {
    for (const spell of data.spells || []) {
      if (!spell?.name) continue
      out.set(spellKey(spell.name), { type: spell.type || "", buff: Boolean(spell.is_buff) })
    }
  }
  return out
}

export function spellRole(event: PairEvent): SpellRole {
  const type = (event.hint?.type || "").toLowerCase()
  if (event.kind === "heal") {
    if (/lifetap|duration tap/.test(type) || /life(tap|spike|bite)|drain/i.test(event.spell)) return "lifetap"
    return "heal"
  }
  if (event.lane === "dot" || /\bdot\b|anti-healing|snare dot/.test(type)) return "dot"
  if (/lifetap|duration tap/.test(type) || /life(tap|spike|bite)/i.test(event.spell)) return "lifetap"
  if (/\bdd\b|bane dd|stun dd|chromatic/.test(type)) return "dd"
  if (/^sum:\s*undead/.test(type) || /reanimat|summon dead|invoke death|cajole undead|animate dead/i.test(event.spell)) return "reanimation"
  if (/^sum:/.test(type) || /animation|elemental|servant/i.test(event.spell)) return "summon"
  if (event.hint?.buff || /buff|haste|armor|shielding|symbol|resist buff|utility beneficial|movement|vision|invis/.test(type)) {
    return "beneficial"
  }
  if (event.kind === "damage" && event.lane === "spell") return "dd"
  if (/slow|snare|root|fear|stun|tash|malo|debuff|disempower/.test(type)) return "detrimental"
  return event.kind === "cast" ? "other" : "other"
}

function effectFamily(effect: string | null, phrase: string): string {
  const name = (effect || "").toLowerCase()
  if (/^improved healing\b/.test(name)) return "healing"
  if (/^burning affliction\b/.test(name)) return "affliction"
  if (/^improved vampirism\b/.test(name)) return "vampirism"
  if (/^(improved damage|minor improved damage|gallenite's)/.test(name)) return "damage"
  if (/^spell haste\b|^naki's/.test(name)) return "spell-haste"
  if (/^enhancement haste\b/.test(name)) return "enhancement-haste"
  if (/^affliction haste\b/.test(name)) return "affliction-haste"
  if (/^summoning haste\b/.test(name)) return "summoning-haste"
  if (/^reanimation haste\b/.test(name)) return "reanimation-haste"
  if (/^mana preservation\b/.test(name)) return "mana"
  if (/^affliction efficiency\b/.test(name)) return "affliction-efficiency"
  if (/^summoning efficiency\b/.test(name)) return "summoning-efficiency"
  if (/^reanimation efficiency\b/.test(name)) return "reanimation-efficiency"
  if (/conservation/.test(name)) return "conservation"
  if (/abatement/.test(name)) return "dd-mana"
  if (/^extended enhancement\b|diuturnity/.test(name)) return "extended"
  if (/^extended range\b/.test(name)) return "range"
  if (phrase === "shimmers briefly") return "spell-haste"
  if (phrase === "feels alive with power") return "power"
  if (phrase === "flickers with a pale light") return "mana"
  if (phrase === "sparkles") return "extended"
  return "unknown"
}

function detrimental(role: SpellRole): boolean {
  return role === "dot" || role === "dd" || role === "lifetap" || role === "detrimental"
}

/** Whether this focus should attach to the later player event. */
export function exaltAccepts(phrase: string, effect: string | null, event: PairEvent): boolean {
  const family = effectFamily(effect, phrase)
  const role = spellRole(event)
  switch (family) {
    case "healing":
      return event.kind === "heal" && role === "heal"
    case "affliction":
      return event.kind === "damage" && role === "dot"
    case "vampirism":
      return role === "lifetap" && (event.kind === "damage" || event.kind === "heal")
    case "damage":
      return event.kind === "damage" && (role === "dd" || role === "dot")
    case "spell-haste":
      return event.kind === "cast"
    case "enhancement-haste":
      return event.kind === "cast" && (role === "beneficial" || role === "heal" || role === "other")
    case "affliction-haste":
      return event.kind === "cast" && detrimental(role)
    case "summoning-haste":
      return event.kind === "cast" && role === "summon"
    case "reanimation-haste":
      return event.kind === "cast" && role === "reanimation"
    case "mana":
    case "conservation":
      return event.kind === "cast" || event.kind === "damage" || event.kind === "heal"
    case "affliction-efficiency":
      return (event.kind === "cast" && (role === "dot" || role === "detrimental" || role === "other")) || (event.kind === "damage" && role === "dot")
    case "summoning-efficiency":
      return event.kind === "cast" && role === "summon"
    case "reanimation-efficiency":
      return event.kind === "cast" && role === "reanimation"
    case "dd-mana":
      return (event.kind === "cast" || event.kind === "damage") && role === "dd"
    case "extended":
      return event.kind === "cast" && (role === "beneficial" || role === "heal" || role === "other")
    case "range":
      return event.kind === "cast" || event.kind === "damage"
    case "power":
      return event.kind === "damage" || event.kind === "heal"
    default:
      return event.kind === "cast" || event.kind === "damage" || event.kind === "heal"
  }
}

/** After the window closes, mana and efficiency lines may use a nearby matching cast. Sparkles does not guess. */
export function exaltFallsBackToCast(phrase: string, effect: string | null): boolean {
  const family = effectFamily(effect, phrase)
  return (
    phrase === "flickers with a pale light" ||
    family === "mana" ||
    family === "affliction-efficiency" ||
    family === "summoning-efficiency" ||
    family === "reanimation-efficiency" ||
    family === "conservation" ||
    family === "dd-mana"
  )
}

export function exaltCastLookbackMs(phrase: string): number {
  return phrase === "flickers with a pale light" ? EXALT_CAST_LOOKBACK_MS : EXALT_PAIR_MS
}
