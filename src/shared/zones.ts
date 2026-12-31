/**
 * Zone names seen in a December 2026 EverQuest Legends log, plus places named
 * on the official Rulers of Kunark pages and the community wiki. The official
 * pages say 27 revamped zones and describe nine of them. They do not publish
 * the other eighteen. This table does not invent the missing names.
 */

export interface ZoneDef {
  /** Preferred display name. Log-confirmed strings win over marketing names. */
  name: string
  aliases: string[]
  kunark: boolean
  kind: "city" | "outdoor" | "dungeon" | "raid" | "classic"
  source: string
  note?: string
}

export const ZONES: ZoneDef[] = [
  { name: "Cabilis", aliases: ["East Cabilis", "West Cabilis", "Cabilis East", "Cabilis West", "cabeast"], kunark: true, kind: "city", source: "Log zone line and official Rulers of Kunark page. Who rows in the log use short name cabeast. Official copy says East and West Cabilis are one city under Vekin Palace.", note: "Vekin Palace is described as part of Cabilis. This log never zones into a place named Vekin Palace, so it is not listed as its own zone." },
  { name: "The Field of Bone", aliases: ["Field of Bone"], kunark: true, kind: "outdoor", source: "Log zone line. Official page names Field of Bone." },
  { name: "The Emerald Jungle", aliases: ["Emerald Jungle"], kunark: true, kind: "outdoor", source: "Log zone line. EverQuest Legends Wiki Kunark list." },
  { name: "The Dreadlands", aliases: ["Dreadlands"], kunark: true, kind: "outdoor", source: "Log zone line and official page." },
  { name: "Frontier Mountains", aliases: [], kunark: true, kind: "outdoor", source: "Log zone line. Wiki Kunark list." },
  { name: "Lake of Ill Omen", aliases: [], kunark: true, kind: "outdoor", source: "Log zone line. Wiki Kunark list." },
  { name: "The Burning Woods", aliases: ["Burning Wood", "Burning Woods", "The Burning Wood"], kunark: true, kind: "outdoor", source: "Log zone line is 'The Burning Woods'. Wiki still says Burning Wood." },
  { name: "The Skyfire Mountains", aliases: ["Skyfire Mountains"], kunark: true, kind: "raid", source: "Log zone line. Official page names Skyfire Mountains and the dragons Talendor, Gorenaire, and Severilous." },
  { name: "Trakanon's Teeth", aliases: ["Trakanons Teeth"], kunark: true, kind: "outdoor", source: "Log zone line. Wiki Kunark list." },
  { name: "The Overthere", aliases: ["Overthere"], kunark: true, kind: "outdoor", source: "Official Rulers of Kunark page. Not entered in the sample log." },
  { name: "Tomar's Terrorfields", aliases: ["Tomars Terrorfields", "Firiona Vie", "Tomar's Terrorlands"], kunark: true, kind: "outdoor", source: "Official page: Firiona Vie is gone and Tomar's Terrorfields stands there. A Druid wiki page uses the Terrorlands spelling. Not entered in the sample log." },
  { name: "Swamp of No Hope", aliases: ["The Swamp of No Hope"], kunark: true, kind: "outdoor", source: "EverQuest Legends Wiki Kunark list. Not entered in the sample log." },
  { name: "Timorous Deep", aliases: [], kunark: true, kind: "outdoor", source: "Wiki Kunark list. Not entered in the sample log." },
  { name: "Warsliks Woods", aliases: ["Warslik's Woods", "The Warsliks Woods"], kunark: true, kind: "outdoor", source: "Wiki Kunark list. Not entered in the sample log." },
  { name: "Kaesora", aliases: [], kunark: true, kind: "dungeon", source: "Log zone line. Wiki Kunark list." },
  { name: "Karnor's Castle", aliases: ["Karnors Castle"], kunark: true, kind: "raid", source: "Log zone line and official page (raid, Drusella Sathir)." },
  { name: "The Mines of Nurga", aliases: ["Mines of Nurga"], kunark: true, kind: "dungeon", source: "Log zone line. Wiki says Mines of Nurga." },
  { name: "The Temple of Droga", aliases: ["Temple of Droga"], kunark: true, kind: "dungeon", source: "Log zone line. Wiki says Temple of Droga." },
  { name: "The City of Mist", aliases: ["City of Mist"], kunark: true, kind: "dungeon", source: "Log zone line. Wiki Kunark list." },
  { name: "Chardok", aliases: [], kunark: true, kind: "raid", source: "Log zone line and official page (Di'zok raid)." },
  { name: "The Ruins of Sebilis", aliases: ["Old Sebilis", "Sebilis", "Ruins of Sebilis"], kunark: true, kind: "dungeon", source: "Log zone line. Wiki still says Old Sebilis." },
  { name: "Crypt of Dalnir", aliases: ["Dalnir", "The Crypt of Dalnir"], kunark: true, kind: "dungeon", source: "Wiki Kunark list. Not entered in the sample log." },
  { name: "Howling Stones", aliases: ["Charasis", "Howling Stones (Charasis)"], kunark: true, kind: "dungeon", source: "Wiki Kunark list. Not entered in the sample log." },
  { name: "Kurn's Tower", aliases: ["Kurns Tower"], kunark: true, kind: "dungeon", source: "Wiki Kunark list. Not entered in the sample log." },
  { name: "Veeshan's Peak", aliases: ["Veeshans Peak", "Veeshan's Peak"], kunark: true, kind: "raid", source: "Official page: raid, Venril Sathir besieging the Ring of Scale. Not entered in the sample log." },
  { name: "East Commonlands", aliases: [], kunark: false, kind: "classic", source: "Log zone line." },
  { name: "Kedge Keep", aliases: [], kunark: false, kind: "classic", source: "Log zone line." },
  { name: "Butcherblock Mountains", aliases: [], kunark: false, kind: "classic", source: "Log zone line." },
  { name: "Kael Drakkel", aliases: ["Kael Drakkal"], kunark: false, kind: "classic", source: "EverQuest Legends Wiki. NPC pages say Kael Drakkel and the Zone Spawn Timers list says Kael Drakkal. Not entered in the sample log." },
  { name: "Gorge of King Xorbb", aliases: ["The Gorge of King Xorbb", "Beholder's Maze", "Beholders Maze", "Beholder's Maze (Gorge of King Xorbb)"], kunark: false, kind: "classic", source: "EverQuest Legends Wiki, which uses both names for one zone. Not entered in the sample log." },
  { name: "Dagnor's Cauldron", aliases: ["Dagnors Cauldron"], kunark: false, kind: "classic", source: "Log zone line." }
]

export interface NamedMob {
  name: string
  zone: string
  role: string
  source: string
}

export const NAMED_MOBS: NamedMob[] = [
  { name: "Drusella Sathir", zone: "Karnor's Castle", role: "Raid", source: "Official Rulers of Kunark page. She is Lady-Regent of Karnor's Castle. No fight with her is in the sample log." },
  { name: "Venril Sathir", zone: "Veeshan's Peak", role: "Raid", source: "Official page: he has the dragons of Veeshan's Peak under siege and watches from the Dreadlands. No fight with him is in the sample log." },
  { name: "Talendor", zone: "The Skyfire Mountains", role: "Raid", source: "Official Skyfire Mountains copy." },
  { name: "Gorenaire", zone: "The Skyfire Mountains", role: "Raid", source: "Official Skyfire Mountains copy." },
  { name: "Severilous", zone: "The Skyfire Mountains", role: "Raid", source: "Official Skyfire Mountains copy." },
  { name: "Empress Sathir", zone: "Cabilis", role: "Story", source: "Official page. She rules from Vekin Palace. Not confirmed as a fightable encounter." },
  { name: "Emperor Chottal", zone: "The Ruins of Sebilis", role: "Named", source: "Fought in the sample log. Also a Summoner Arte target on the EverQuest Legends Wiki." },
  { name: "Soothsayer Dregzak", zone: "The Temple of Droga", role: "Named", source: "Fought in the sample log. Also a Summoner Arte target on the wiki." },
  { name: "Xalgoz", zone: "Kaesora", role: "Named", source: "Minions of Xalgoz are fought in the sample log. Xalgoz is a Summoner Arte target on the wiki." },
  { name: "Trakanon", zone: "Trakanon's Teeth", role: "Named", source: "Trakanon deals damage in the sample log. The official expansion page does not name him." }
]

/** D0 is written `Normal` on instance invite lines. D1–D4 keep the wiki names. */
const DIFFICULTIES = new Set(["Normal", "Awakened", "Adaptive", "Fused", "Refined"])

export interface ZoneHit {
  raw: string
  base: string
  kunark: boolean
  kind: ZoneDef["kind"] | "unknown"
  tier: number | null
  scope: "Solo" | "Group" | null
  difficulty: string | null
  source: string
  note?: string
}

function keyOf(s: string): string {
  return s.toLowerCase().replace(/^the\s+/, "").replace(/[^a-z0-9]+/g, "")
}

const INDEX = new Map<string, ZoneDef>()
for (const z of ZONES) {
  INDEX.set(keyOf(z.name), z)
  for (const a of z.aliases) INDEX.set(keyOf(a), z)
}

export function lookupZone(base: string): ZoneDef | null {
  return INDEX.get(keyOf(base)) ?? null
}

/**
 * Short names and /who names for a display name. They usually match.
 * Oasis of Marr does not: Zone short names lists "oasis", and the zone
 * page "Name in /who:" field is "marr".
 */
const tokenToDisplay = new Map<string, string>()

export function registerZoneNames(display: string, shortName: string | null, whoName: string | null): void {
  const known = lookupZone(display)
  const canonical = known?.name || tokenToDisplay.get(keyOf(display)) || display.trim()
  if (!canonical) return
  const remember = (token: string | null) => {
    if (!token) return
    const key = keyOf(token)
    if (!key) return
    const existing = tokenToDisplay.get(key)
    if (existing && keyOf(existing) !== keyOf(canonical)) return
    tokenToDisplay.set(key, canonical)
  }
  remember(shortName)
  remember(whoName)
  tokenToDisplay.set(keyOf(canonical), canonical)
}

export function canonicalZoneName(name: string): string {
  const known = lookupZone(name)
  if (known) return known.name
  return tokenToDisplay.get(keyOf(name)) || name
}

export function zonesEquivalent(a: string, b: string): boolean {
  return keyOf(canonicalZoneName(a)) === keyOf(canonicalZoneName(b))
}

/** Prefer a known long name. Otherwise take a short or /who token that resolves. */
export function preferZone(longName: string | null, shortName: string | null): ZoneHit | null {
  const longHit = longName ? describeZone(longName) : null
  const shortHit = shortName ? describeZone(shortName) : null
  if (longHit && lookupZone(longHit.base)) return longHit
  if (shortHit && keyOf(shortHit.base) !== keyOf(shortName || "")) return shortHit
  return longHit || shortHit
}

registerZoneNames("Oasis of Marr", "oasis", "marr")

/**
 * /who names only the base zone, so it cannot say you left the instance you are in.
 * Keep the instance unless the line names a different place or an instance of its own.
 */
export function keepInstance(current: ZoneHit | null, next: ZoneHit): ZoneHit {
  const instanced = (zone: ZoneHit) => Boolean(zone.scope || zone.difficulty || zone.tier)
  if (!current || !instanced(current) || instanced(next)) return next
  const a = keyOf(current.base)
  const b = keyOf(next.base)
  // An unknown zone keeps its instance number in /who: `New Sebilis Expedition 22`.
  return a === b || b.replace(/ \d+$/, "") === a ? current : next
}

/** Split `Karnor's Castle 4 (Refined)` and `The Ruins of Sebilis - Solo 4 (Refined)`. */
export function describeZone(raw: string): ZoneHit {
  let rest = raw.trim().replace(/\.$/, "")
  let difficulty: string | null = null
  let scope: "Solo" | "Group" | null = null
  let tier: number | null = null

  const diff = rest.match(/ \(([A-Za-z]+)\)$/)
  if (diff && DIFFICULTIES.has(diff[1])) {
    difficulty = diff[1]
    rest = rest.slice(0, -diff[0].length)
  }

  const scoped = rest.match(/ - (Solo|Group)(?: (\d+))?$/)
  if (scoped) {
    scope = scoped[1] as "Solo" | "Group"
    tier = scoped[2] ? Number(scoped[2]) : null
    rest = rest.slice(0, -scoped[0].length)
  } else {
    const trailed = rest.match(/ (\d{1,2})$/)
    if (trailed) {
      const without = rest.slice(0, -trailed[0].length)
      if (difficulty || lookupZone(without)) {
        tier = Number(trailed[1])
        rest = without
      }
    }
  }

  const token = tokenToDisplay.get(keyOf(rest))
  const known = lookupZone(rest) ?? (token ? lookupZone(token) : null)
  return {
    raw,
    base: known?.name ?? token ?? rest,
    kunark: known?.kunark ?? false,
    kind: known?.kind ?? "unknown",
    tier,
    scope,
    difficulty,
    source: known?.source ?? "Not in the bundled zone list.",
    note: known?.note
  }
}

export function zoneLabel(z: ZoneHit): string {
  const bits = [z.base]
  if (z.scope) bits.push(z.scope)
  if (z.tier) bits.push(String(z.tier))
  if (z.difficulty) bits.push(z.difficulty)
  return bits.join(" · ")
}

export function namedMatch(mob: string): NamedMob | null {
  const n = mob.trim().toLowerCase().replace(/^(?:a|an|the)\s+/, "")
  let best: NamedMob | null = null
  for (const mobDef of NAMED_MOBS) {
    if (n === mobDef.name.toLowerCase()) {
      if (!best || mobDef.name.length > best.name.length) best = mobDef
    }
  }
  return best
}

export const KUNARK_GAP =
  "Daybreak's Rulers of Kunark pages say 27 zones were revamped and describe nine of them. The EverQuest Legends Wiki lists the classic Kunark set (and still says Firiona Vie). The sample log confirms 16 Kunark zone names, including Tomar's replacement only as a name we have not yet seen entered. The two names that would make 27 are not published, so they are not invented here."
