import { possessivePetOwner } from "./parse"

function senderKey(name: string): string {
  return name.trim().toLowerCase()
}

/**
 * Classic EverQuest summoned-pet names are built from a small syllable set.
 * The lists below are reconstructed from names that appear in EverQuest log
 * files, this repo's sample-log actor lists, and public eqlwiki.com pages
 * (Necromancer pet names, Pet Guide examples). Matching requires the whole
 * name to parse, so ordinary player names stay visible.
 */
const PET_PREFIX = [
  "gab", "jab", "lab", "vab", "xab", "zab",
  "gob", "job", "kob", "lob", "vob", "xob", "zob",
  "gon", "jon", "kon", "lon", "von", "xon", "zon",
  "gan", "jan", "kan", "lan", "van", "xan", "zan",
  "gen", "jen", "ken", "len", "ven", "xen", "zen",
  "gib", "jib", "lib", "vib", "xib", "zib",
  "gek", "jek", "kek", "lek", "vek", "xek", "zek",
  "geb", "jeb", "keb", "leb", "veb", "xeb", "zeb",
  "las",
  "ga", "ja", "ka", "la", "va", "xa", "za",
  "ge", "je", "ke", "le", "ve", "xe", "ze",
  "gi", "ji", "li", "vi", "xi", "zi",
  "go", "jo", "ko", "lo", "vo", "xo", "zo"
].sort((a, b) => b.length - a.length)

const PET_MID = [
  "ban", "san", "nar", "bar", "bek", "bob", "nan", "art",
  "nak", "kab", "eck", "ek", "ob", "an", "ab", "er", "as", "en",
  "on", "ib", "ann", "narn", "arn", "ber", "ner", "ser", "ker",
  "bok", "bak", "nab", "rab"
].sort((a, b) => b.length - a.length)

const PET_SUFFIX = [
  "tik", "er", "ekn", "ab", "on", "ann", "narn", "kn", "bn", "nn",
  "ek", "ob", "ar", "an", "en", "in", "as"
].sort((a, b) => b.length - a.length)

/** Default summoned-pet labels from public eqlwiki.com pet pages. */
const PET_LABELS = new Set([
  "water elemental",
  "fire elemental",
  "air elemental",
  "earth elemental",
  "primal elemental",
  "spirit wolf",
  "companion spirit",
  "vigilant spirit",
  "guardian spirit",
  "frenzied spirit",
  "spirit of the howler"
])

const PET_RESPONSE = [
  /^attacking\b.+\bmaster\.+$/i,
  /^following you,?\s*master\.+$/i,
  /^guarding with my life\.+$/i,
  /^sorry,?\s*master\.+\s*calming down\.+$/i,
  /^as you wish,?\s*oh great one\.+$/i,
  /^at your service,?\s*master\.+$/i,
  /^taunting attackers,?\s*master\.+$/i,
  /^no longer taunting attackers,?\s*master\.+$/i,
  /^changing position,?\s*master\.+$/i,
  /^sitting down,?\s*master\.+$/i,
  /^standing up,?\s*master\.+$/i,
  /^not casting spells,?\s*master\.+$/i,
  /^now holding,?\s*master\.+$/i,
  /^no longer holding,?\s*master\.+$/i,
  /^casting\b.+,?\s*master\.+$/i
]

export interface TellHidePrefs {
  hidePetTells: boolean
  hiddenTellSenders: readonly string[]
}

export const defaultTellHidePrefs = (): TellHidePrefs => ({
  hidePetTells: true,
  hiddenTellSenders: []
})

/** Case-insensitive hidden-sender list. Empty names are dropped. */
export function normalizeHiddenTellSenders(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of value) {
    if (typeof item !== "string") continue
    const name = item.trim()
    const key = senderKey(name)
    if (!key || seen.has(key)) continue
    seen.add(key)
    out.push(name)
  }
  return out
}

export function hiddenTellSenderSet(names: readonly string[]): Set<string> {
  return new Set(names.map((name) => senderKey(name)).filter(Boolean))
}

function consumePetName(rest: string, depth: number): boolean {
  if (!rest) return depth >= 2
  if (depth > 4) return false
  for (const suffix of PET_SUFFIX) {
    if (rest === suffix && depth >= 1) return true
  }
  for (const mid of PET_MID) {
    if (rest.startsWith(mid) && consumePetName(rest.slice(mid.length), depth + 1)) return true
  }
  return false
}

/**
 * Short player-like shapes that happen to parse as pet syllables.
 * Ganon / Konan / Kenan are prefix+an, Laser is La+ser, and Janan / Kanan
 * are prefix+nan with no pet suffix. Classic generated names stay matched.
 */
function looksLikePlayerishPetShape(lower: string): boolean {
  if (lower === "laser") return true
  if (/^[gjklvxz][aeiou]n[aeiou]n$/.test(lower)) return true
  if (/^[gjklvxz][aeiou]nan$/.test(lower)) return true
  return false
}

/** True for a classic syllable-generated pet name such as Xabeker or Jonartik. */
export function looksLikeGeneratedPetName(name: string): boolean {
  const raw = name.trim()
  if (raw === "Ltik") return true
  if (!/^[A-Z][a-z]{2,10}$/.test(raw)) return false
  const lower = raw.toLowerCase()
  if (looksLikePlayerishPetShape(lower)) return false
  for (const prefix of PET_PREFIX) {
    if (!lower.startsWith(prefix)) continue
    if (consumePetName(lower.slice(prefix.length), 1)) return true
  }
  return false
}

/** Generated names, possessive pets, and default summoned-pet labels. */
export function looksLikePetName(name: string): boolean {
  const raw = name.trim()
  if (!raw) return false
  if (looksLikeGeneratedPetName(raw)) return true
  if (possessivePetOwner(raw)) return true
  if (/^[A-Z][a-z]+['`]s animation$/i.test(raw)) return true
  return PET_LABELS.has(raw.toLowerCase())
}

/** Standard EverQuest pet command replies that arrive as tells. */
export function looksLikePetResponse(message: string): boolean {
  const text = message.trim()
  if (!text) return false
  return PET_RESPONSE.some((pattern) => pattern.test(text))
}

export function isPetTell(row: { partner: string; from: string; direction: "in" | "out"; message: string }): boolean {
  if (looksLikePetName(row.partner) || looksLikePetName(row.from)) return true
  return row.direction === "in" && looksLikePetResponse(row.message)
}

export function isHiddenTellSender(name: string, hidden: ReadonlySet<string> | readonly string[]): boolean {
  const key = senderKey(name)
  if (!key) return false
  const keys = hidden instanceof Set ? hidden : hiddenTellSenderSet(hidden as readonly string[])
  return keys.has(key)
}

/** True when this tell should stay out of the Tells tab, alerts, and unread counts. */
export function shouldHideTell(
  row: { partner: string; from: string; direction: "in" | "out"; message: string },
  prefs: TellHidePrefs
): boolean {
  if (isHiddenTellSender(row.partner, prefs.hiddenTellSenders) || isHiddenTellSender(row.from, prefs.hiddenTellSenders)) return true
  return prefs.hidePetTells && isPetTell(row)
}

export function shouldHideTellLine(from: string, message: string, prefs: TellHidePrefs): boolean {
  return shouldHideTell({ partner: from, from, direction: "in", message }, prefs)
}

/** Incoming tell wording used by alerts when a parsed event is missing. */
export function tellFromAlertBody(body: string): { from: string; message: string } | null {
  const match = /^([^,\n]+?) (?:tells|told) you, ['"](.*)['"]$/.exec(body.trim())
  if (!match) return null
  return { from: match[1].trim(), message: match[2] }
}
