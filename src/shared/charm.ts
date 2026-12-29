/**
 * Charm and charm-break lines.
 *
 * CONFIRMED on Legends for the bard charm: the log has no line when the charm lands.
 * The mob announces it with `told you, 'Attacking <target> Master.'`, and it ends with
 * `Your Solon's Bewitching Bravura spell has worn off of <mob>.` Session reads the tell.
 *
 * UNVERIFIED: every sentence in CHARM_PATTERNS is classic EverQuest wording that no
 * Legends log has shown yet. Replace or extend them when one does.
 */

export interface CharmPattern {
  id: string
  kind: "charm" | "charmBreak"
  /** What this pattern is standing in for, until a log confirms it. */
  note: string
  re: RegExp
  /** Capture group that holds the NPC name, when the line names one. */
  nameGroup?: number
}

/** Configurable. Add a pattern here instead of hard-coding another regex at the call site. */
export const CHARM_PATTERNS: CharmPattern[] = [
  {
    id: "you-have-charmed",
    kind: "charm",
    note: "Classic 'You have charmed <npc>.' Unverified on Legends.",
    re: /^You have charmed (.+?)[.!]?$/,
    nameGroup: 1
  },
  {
    id: "has-been-charmed",
    kind: "charm",
    note: "Classic '<npc> has been charmed.' Unverified on Legends.",
    re: /^(.+?) has been charmed[.!]?$/,
    nameGroup: 1
  },
  {
    id: "you-charm",
    kind: "charm",
    note: "Shorter 'You charm <npc>.' Unverified on Legends.",
    re: /^You charm (.+?)[.!]?$/,
    nameGroup: 1
  },
  {
    id: "no-longer-charmed",
    kind: "charmBreak",
    note: "Classic '<npc> is no longer charmed.' Unverified on Legends.",
    re: /^(.+?) is no longer charmed[.!]?$/,
    nameGroup: 1
  },
  {
    id: "snaps-out",
    kind: "charmBreak",
    note: "Classic '<npc> snaps out of the charm.' Unverified on Legends.",
    re: /^(.+?) snaps out of (?:a |the |your )?charm(?:ed state)?[.!]?$/i,
    nameGroup: 1
  },
  {
    id: "breaks-free",
    kind: "charmBreak",
    note: "Classic '<npc> breaks free of your charm.' Unverified on Legends.",
    re: /^(.+?) breaks free of (?:your |the )?charm[.!]?$/i,
    nameGroup: 1
  },
  {
    id: "charm-spell-worn",
    kind: "charmBreak",
    note: "Worn-off line when it does not already match the generic spell-worn parser. Unverified on Legends.",
    re: /^Your (.+?) spell has worn off(?: of (.+?))?[.!]?$/i,
    nameGroup: 2
  }
]

/**
 * Spell names on "Your <spell> spell has worn off".
 * The generic worn parser already consumes that sentence, so the folder
 * asks this list instead of taking the line away from buff timers.
 * Solon's Bewitching Bravura is confirmed on Legends. The rest are classic names.
 */
export const CHARM_WORN_SPELLS = ["charm", "beguile", "allure", "cajoling whispers", "solon's bewitching bravura"]

export interface CharmHit {
  kind: "charm" | "charmBreak"
  name: string | null
  id: string
}

export interface CharmBreakEvent {
  t: number
  name: string | null
  raw: string
}

const breakHandlers = new Set<(ev: CharmBreakEvent) => void>()

/** Other lanes subscribe here. Charm break is also a parsed log event. */
export function charmBreakListenerCount(): number {
  return breakHandlers.size
}

export function onCharmBreak(handler: (ev: CharmBreakEvent) => void): () => void {
  breakHandlers.add(handler)
  return () => breakHandlers.delete(handler)
}

export function emitCharmBreak(ev: CharmBreakEvent) {
  for (const handler of breakHandlers) handler(ev)
}

function cleanName(name: string | undefined): string | null {
  if (!name) return null
  const trimmed = name.replace(/[.!]+$/, "").trim()
  return trimmed || null
}

export function matchCharm(body: string, patterns: readonly CharmPattern[] = CHARM_PATTERNS): CharmHit | null {
  const text = body.trim()
  for (const pattern of patterns) {
    const found = pattern.re.exec(text)
    if (!found) continue
    const rawName = pattern.nameGroup ? found[pattern.nameGroup] : undefined
    if (pattern.id === "charm-spell-worn" && !charmSpellName(found[1] || "")) continue
    return { kind: pattern.kind, name: cleanName(rawName), id: pattern.id }
  }
  return null
}

export function charmSpellName(spell: string): boolean {
  const key = spell.trim().toLowerCase().replace(/[`’]/g, "'")
  if (!key) return false
  if (CHARM_WORN_SPELLS.some((name) => key === name || key.includes(name))) return true
  return /\bcharms?\b/i.test(spell)
}

/** A worn-off line whose spell is a charm. Name is the "of <npc>" tail when the log has one. */
export function charmBreakFromWorn(spell: string, target?: string | null): { name: string | null } | null {
  if (!charmSpellName(spell)) return null
  return { name: cleanName(target || undefined) }
}
