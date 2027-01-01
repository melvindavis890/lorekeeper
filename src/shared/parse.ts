import { matchCharm } from "./charm"
import { parseTimestamp, splitRank } from "./text"
import { describeZone, type ZoneHit } from "./zones"

export type ProcSourceType =
  | "weapon"
  | "item"
  | "invocation"
  | "stance"
  | "arte"
  | "buff"
  | "other"
  | "unclassified"

export interface LogEventBase {
  t: number
  stamp: string
  raw: string
}

export type LogEvent =
  | (LogEventBase & { kind: "zone"; zone: ZoneHit })
  | (LogEventBase & { kind: "login" })
  | (LogEventBase & {
      kind: "damage"
      source: string
      target: string
      amount: number
      lane: "melee" | "spell" | "dot" | "nonmelee" | "environment"
      ability: string
      crit: boolean
      tags: string[]
    })
  | (LogEventBase & {
      kind: "miss"
      source: string
      target: string
      ability: string
      how: string
    })
  | (LogEventBase & {
      kind: "heal"
      source: string
      target: string
      amount: number
      overheal: number
      ability: string
      overTime: boolean
      crit: boolean
    })
  | (LogEventBase & { kind: "absorb"; owner: string; from: string; element: string })
  | (LogEventBase & { kind: "death"; victim: string; killer: string })
  | (LogEventBase & {
      kind: "loot"
      item: string
      count: number
      from: string
      disposition: "kept" | "sold" | "depot" | "collections"
    })
  | (LogEventBase & { kind: "coin"; copper: number })
  | (LogEventBase & { kind: "xp"; party: boolean; raid?: boolean; pct?: number; reward?: string; lost?: boolean })
  | (LogEventBase & { kind: "level"; level: number })
  | (LogEventBase & { kind: "level-down"; level: number | null })
  | (LogEventBase & { kind: "aa"; text: string })
  | (LogEventBase & { kind: "skill"; skill: string; level: number })
  | (LogEventBase & {
      kind: "cast"
      source: string
      spell: string
      base: string
      rank: number | null
      rankLabel: string | null
      sung: boolean
    })
  | (LogEventBase & {
      kind: "proc-fire"
      source: string
      spell: string
      base: string
      rank: number | null
      rankLabel: string | null
      /** Buff that grants this proc, when the relation is known. */
      buff: string | null
    })
  | (LogEventBase & { kind: "buff-blocked"; spell: string; base: string; rank: number | null; blocker: string; target?: string })
  | (LogEventBase & { kind: "buff-overwritten"; spell: string; base: string; rank: number | null; target: string })
  | (LogEventBase & { kind: "resist"; source: string; target: string; spell: string })
  | (LogEventBase & { kind: "stance"; name: string })
  | (LogEventBase & { kind: "invocation"; name: string })
  | (LogEventBase & { kind: "special"; skill: string; replaces?: string; autoAttack: boolean })
  | (LogEventBase & { kind: "activate"; name: string })
  | (LogEventBase & { kind: "pet"; name: string; target?: string; via: "tell" | "leader"; owner?: string })
  /** A group or raid line that names a player. Chat text is not kept. */
  | (LogEventBase & { kind: "player-seen"; name: string; channel: "group" | "raid" })
  | (LogEventBase & {
      kind: "who"
      level: number | null
      classes: string[]
      name: string
      race: string
      zone: string | null
      shortName: string | null
      anonymous: boolean
    })
  | (LogEventBase & { kind: "exaltation"; item: string; phrase: string })
  | (LogEventBase & { kind: "worn"; spell: string; base: string; rank: number | null; target?: string })
  | (LogEventBase & { kind: "rune"; amount: number })
  | (LogEventBase & { kind: "charm"; name: string })
  /** `pet` is the charmed name so the charm-break alert can speak it. */
  | (LogEventBase & { kind: "charmBreak"; name: string | null; pet?: string; spell?: string })
  | (LogEventBase & {
      kind: "tell"
      from: string
      to: string
      message: string
      direction: "in" | "out"
    })
  /** `Player Rahh creating instance Karnor's Castle 9657.` The number is absent on some raid creates. */
  | (LogEventBase & { kind: "instance-create"; name: string; zone: string; id: number | null })
  /** `Rahh has been added to The Ruins of Sebilis.` ` - Group` / ` - Solo` is stripped from `zone`. */
  | (LogEventBase & { kind: "instance-add"; name: string; zone: string; suffix: "group" | "solo" | null })
  /** `Rahh has been removed from Karnor's Castle.` ` - Group` / ` - Solo` is stripped from `zone`. */
  | (LogEventBase & { kind: "instance-remove"; name: string; zone: string; suffix: "group" | "solo" | null })
  /** `Mira has asked you to join the instance: The Ruins of Sebilis 4 (Refined).  Would you like to join? ...` */
  | (LogEventBase & {
      kind: "instance-invite"
      name: string
      instance: string
      zone: string
      suffix: "group" | "solo" | null
      tier: number | null
      difficulty: string | null
    })
  /** Reliable Dungeon Crawl end signal. Reward XP stays a separate `xp` event. */
  | (LogEventBase & { kind: "crawl-complete" })
  /** `You cannot leave this Raid instance while in combat.` or the gather-party raid line. */
  | (LogEventBase & { kind: "raid-instance" })

const LINE = /^\[([A-Za-z]{3} [A-Za-z]{3}\s+\d{1,2} \d{2}:\d{2}:\d{2} \d{4})\] (.*)$/

const VERBS =
  "frenzy on|frenzies on|frenzies|slashes|slash|pierces|pierce|crushes|crush|bashes|bash|strikes|strike|cleaves|cleave|smites|smite|backstabs|backstab|bites|bite|claws|claw|gores|gore|slices|slice|punches|punch|mauls|maul|rends|rend|shoots|shoot|smashes|smash|reaves|reave|kicks|kick|hits|hit"

const MELEE = new RegExp(
  `^(.*?) (${VERBS}) (.+?) for (\\d+) points? of damage\\.(?: \\((.+)\\))?$`
)
const SPELL = /^(.*?) (?:hit|hits) (.+?) for (\d+) points? of ([A-Za-z]+) damage by (.+?)\.(?: \((.+)\))?$/
const NONMELEE_YOUR = /^(.+?) is ([a-z]+) by YOUR ([a-z]+) for (\d+) points? of non-melee damage\.?$/
const NONMELEE_YOU = /^YOU are ([a-z]+) by (.+?)'s ([a-z]+) for (\d+) points? of non-melee damage!$/
const NONMELEE_OTHER = /^(.+?) is ([a-z]+) by (.+?)'s ([a-z]+) for (\d+) points? of non-melee damage\.?$/
const DOT_FROM = /^(.+?) (?:has|have) taken (\d+) damage from (.+?)(?: by (.+?))?\.(?: \((.+)\))?$/
const DOT_BY = /^(.+?) (?:has|have) taken (\d+) damage by (.+?)\.(?: \((.+)\))?$/
const ENV_HIT = /^You were hit by non-melee for (\d+) damage\.?$/
const HEAL = /^(.+?) healed (.+?)( over time)? for (\d+)(?: \((\d+)\))? hit points(?: by (.+?))?\.(?: \((.+)\))?$/
const ABSORB_YOUR = /^(.+?) magical skin absorbs the damage of YOUR ([a-z]+)\.$/i
const ABSORB = /^(.+?) magical skin absorbs the damage of (.+?)'s ([a-z]+)\.$/i
/** Swings can end in a tag such as `(Flurry)`. A plain miss names nobody: `but misses!` */
const MISS = /^(.+?) tries to (frenzy on|[a-z]+) (.+?), but (?:.+? (dodges|parries|ripostes|blocks)|(misses)|.+?'s magical skin (absorbs) the blow)!(?: \(.+\))?$/
const MISS_YOU = /^(.+?) tries to (frenzy on|[a-z]+) YOU, but (?:YOU (dodge|parry|riposte|block|miss)|(misses)|YOUR magical skin (absorbs) the blow)!(?: \(.+\))?$/
const MISS_SELF = /^You try to (frenzy on|[a-z]+) (.+?), but (.+?)!?(?: \([^()]+\))?$/
const DEATH_YOU = /^You have slain (.+)!$/
const DEATH_SELF = /^You have been slain(?: by (.+?))?[.!]*$/i
const DEATH = /^(.+) has been slain by (.+)!$/
const ZONE = /^You have entered (.+)\.$/
const LOGIN = /^Welcome to EverQuest(?: Legends)?!/
const INSTANCE_CREATE = /^Player ([A-Z][a-z]+) creating instance (.+?)(?: (\d+))?\.$/
const INSTANCE_ADD = /^([A-Z][a-z]+) has been added to (.+)\.$/
const INSTANCE_REMOVE = /^([A-Z][a-z]+) has been removed from (.+)\.$/
/** Any run of spaces may sit between the instance name and `Would you like to join`. */
const INSTANCE_INVITE = /^([A-Z][a-z]+) has asked you to join the instance: (.+)\.\s+Would you like to join\?/
const CRAWL_COMPLETE = /^You have completed the Dungeon Crawl and earned reward loot!$/
const RAID_INSTANCE = /^(?:You cannot leave this Raid instance while in combat\.|You cannot use gather party while in a raid instance\.)$/
/** Corpse loot names the mob. Dungeon Crawl loot names Reward Chest, with no `'s corpse`. */
const LOOT_SOURCE = String.raw`(?:Reward Chest|(.+)'s corpse)`
const LOOT_DASH = new RegExp(String.raw`^--You have looted (?:(\d+) )?(.+) from ${LOOT_SOURCE}\.--$`)
const LOOT_SOLD = new RegExp(String.raw`^You looted (?:(\d+) )?(.+) from ${LOOT_SOURCE} and sold it for (.+)\.$`)
const LOOT_STORED = new RegExp(String.raw`^You looted (?:(\d+) )?(.+) from ${LOOT_SOURCE} and stored it in your (.+)$`)
const LOOT_MERGED = new RegExp(String.raw`^You looted (?:(\d+) )?(.+) from ${LOOT_SOURCE} and merged it in your collections to create .+$`)
const LOOT_UPGRADE = new RegExp(String.raw`^You looted (?:(\d+) )?(.+) from ${LOOT_SOURCE} to create .+$`)
/** Bare wiki Reward Chest lines. Real chest motes use the stored-currency form above. */
const LOOT_CHEST = /^You (?:have )?looted (?:(\d+) )?(.+) from Reward Chest\.?$/
const COIN_ITEM = /^(?:(?:\d+|an?)\s+)?(?:platinum|gold|silver|copper)(?: pieces?)?$/i
const COIN = /^You receive (.+) from the corpse\.$/
const XP = /^You gain(?:ed)? (party |raid )?experience!+(?: \(([0-9.]+)%\))?$/
const XP_REWARD = /^You gained reward experience from (.+)!$/
const XP_LOST = /^You have lost experience[.!]$/
const LEVEL = /^You have gained a level! Welcome to level (\d+)!$/
const LEVEL_LOST = /^You have lost a level!(?: You are now level (\d+)[.!])?$/
const SKILL_UP = /^You have become better at (.+?)! *\((\d+)\)$/
const STANCE = /^You assume (?:a|an) (.+) stance\.$/
const INVOC = /^You begin reciting the (.+) invocation\.$/
const SPECIAL = /^You will now use (.+?)(?: instead of (.+))? while (auto attacking|attacking)\.$/
const CAST_YOU = /^You begin (casting|singing) (.+)\.$/
const CAST_OTHER = /^(.+?) begins (casting|singing) (.+)\.$/
const RESIST_YOU = /^You resist (.+?)'s (.+)!$/
const RESIST_THEM = /^(.+?) resisted your (.+)!$/
const ACTIVATE = /^You activate (.+)\.$/
const PET = /^(.+) told you, 'Attacking (.+) Master\.'$/
const PET_DQ = /^(.+) told you, "Attacking (.+) Master\."$/
const LEADER = /^(.+) says, 'My leader is (.+)\.'$/
const GROUP_JOIN = /^([A-Z][a-z]+) has joined the (group|raid)\.$/
const GROUP_CHAT = /^([A-Z][a-z]+) tells the (group|raid),/
const PET_NOUNS = new Set([
  "pet",
  "warder",
  "familiar",
  "companion",
  "servant",
  "minion",
  "skeleton",
  "elemental",
  "spectre",
  "swarm"
])
const WHO = /^(?:AFK\s+)?(?:\*\s*RIP\s*\*)?\s*\[(?:(\d+)\s+([A-Za-z]{2,4}(?:\/[A-Za-z]{2,4}){0,3})|ANONYMOUS)\]\s+(.+?)\s+\(([^)]+)\)\s*(.*)$/i
const EXALT = /^Your (.+?) \(Exaltation\) (feels alive with power|shimmers briefly|flickers with a pale light|sparkles)\.$/
const WORN = /^Your (.+?) spell has worn off(?: of (.+?))?\.$/
const BLOCKED_ON = /^Your (.+?) spell did not take hold on (.+?)\. \(Blocked by (.+?)\.\)$/
const BLOCKED = /^Your (.+?) spell did not take hold\. \(Blocked by (.+?)\.\)$/
const OVERWRITTEN = /^Your (.+?) spell on (.+?) has been overwritten\.$/
const RUNE = /^You gain a rune for (\d+) points of absorption\.$/
const AA_GAIN = /^You have gained (?:an|\d+) ability point(?:s|\(s\))?!/
const AA_BUY = /^You have (?:improved|gained the ability) /
/**
 * Private tells. Incoming uses present tense on the live client (`tells you`)
 * and past tense on older logs and some AFK auto-replies (`told you`).
 * Outgoing is always `You told Name`. Group, guild, raid, say, and shout stay
 * unmatched. Pet attack tells are parsed earlier as `pet`.
 * NPC `says` lines are not tells. An NPC line that uses the tell wording is
 * kept, because the log does not mark the speaker as an NPC.
 * The speaker or recipient cannot contain a comma, so a quoted tell inside
 * group, guild, say, shout, or another tell is not read as its own tell.
 */
const TELL_IN = /^([^,\n]+?) tells you, '(.*)'$/
const TELL_IN_DQ = /^([^,\n]+?) tells you, "(.*)"$/
const TELL_IN_OLD = /^([^,\n]+?) told you, '(.*)'$/
const TELL_IN_OLD_DQ = /^([^,\n]+?) told you, "(.*)"$/
const TELL_OUT = /^You told ([^,\n]+?), '(.*)'$/
const TELL_OUT_DQ = /^You told ([^,\n]+?), "(.*)"$/
const CHAT = /\b(?:tells |You told |says,|say,|auctions,|shouts,)\b|\btold (?!you, 'Attacking )/

/** Chat the parser drops. These lines must not move the play-session clock or epic log hits. */
export function isChatBody(body: string): boolean {
  return CHAT.test(body) || /^(?:You (?:say|told|tell|auction|shout)\b|.+?\b(?:says|tells|told|auctions|shouts)\b)/.test(body)
}

/** Source of a damage-over-time tick whose line names the spell but no caster. */
export const UNKNOWN_CASTER = "unknown caster"

function missVerb(verb: string): string {
  return verb === "frenzy on" ? "frenzy" : verb
}

const STRIKE_LANE = new Set(["Tiger Claw", "Eagle Strike", "Dragon Punch", "Tail Rake"])
const KICK_LANE = new Set(["Kick", "Round Kick", "Flying Kick"])

export function specialLane(skill: string): "strike" | "kick" | "self" {
  if (STRIKE_LANE.has(skill)) return "strike"
  if (KICK_LANE.has(skill)) return "kick"
  return "self"
}

function tagsOf(raw: string | undefined): { tags: string[]; crit: boolean } {
  if (!raw) return { tags: [], crit: false }
  const tags = raw.split(/\)\s*\(/).map((s) => s.replace(/[()]/g, "").trim()).filter(Boolean)
  return { tags, crit: tags.some((t) => /critical/i.test(t)) }
}

function coinToCopper(text: string): number {
  const grab = (unit: string, worth: number) => {
    const m = text.match(new RegExp(`(\\d+) ${unit}`))
    return m ? Number(m[1]) * worth : 0
  }
  return grab("platinum", 1000) + grab("gold", 100) + grab("silver", 10) + grab("copper", 1)
}

/**
 * `Bob's warder` / `Alice's pet`, and the backtick form EQ actually logs (`Bob`s warder`).
 * The owner is one capitalized word, so `a goblin's pet` is not a player pet.
 */
export function possessivePetOwner(actorName: string): { owner: string; pet: string } | null {
  const match = /^([A-Z][a-z]+)['`]s ([A-Za-z]+)$/.exec(actorName.trim())
  if (!match) return null
  const owner = match[1]
  if (/^(?:A|An|The)$/.test(owner)) return null
  if (!PET_NOUNS.has(match[2].toLowerCase())) return null
  return { owner, pet: actorName.trim() }
}

/** A single-word capitalized character name. Articles and mob phrases do not match. */
export function looksLikePlayerName(name: string): boolean {
  return /^[A-Z][a-z]+$/.test(name.trim())
}

/** A /who row. Role tags, AFK, and an anonymous bracket are tolerated. The zone tail is optional. */
export function parseWhoBody(body: string): {
  level: number | null
  classes: string[]
  name: string
  race: string
  zone: string | null
  shortName: string | null
  anonymous: boolean
} | null {
  const row = WHO.exec(body.trim())
  if (!row) return null
  const anonymous = !row[1]
  const tail = row[5] || ""
  const zone = tail.match(/\bZONE:\s+(.+?)(?:\s+\(([A-Za-z0-9]+)\))?\s*$/i)
  return {
    level: row[1] ? Number(row[1]) : null,
    classes: row[2] ? row[2].toUpperCase().split("/") : [],
    name: row[3].trim(),
    race: row[4].trim(),
    zone: zone?.[1]?.trim() || null,
    shortName: zone?.[2] || null,
    anonymous
  }
}

export function parseLine(line: string): LogEvent | null {
  const wrapped = LINE.exec(line.trim())
  if (!wrapped) return null
  const stamp = wrapped[1]
  const body = wrapped[2].trim()
  const t = parseTimestamp(stamp)
  const base = { t, stamp, raw: body }

  const pet = PET.exec(body) || PET_DQ.exec(body)
  if (pet) return { ...base, kind: "pet", name: pet[1].trim(), target: pet[2].trim(), via: "tell", owner: "You" }
  const leader = LEADER.exec(body)
  if (leader) return { ...base, kind: "pet", name: leader[1].trim(), via: "leader", owner: leader[2].trim() }
  const tellIn = TELL_IN.exec(body) || TELL_IN_DQ.exec(body) || TELL_IN_OLD.exec(body) || TELL_IN_OLD_DQ.exec(body)
  if (tellIn) return { ...base, kind: "tell", from: tellIn[1].trim(), to: "You", message: tellIn[2], direction: "in" }
  const tellOut = TELL_OUT.exec(body) || TELL_OUT_DQ.exec(body)
  if (tellOut) return { ...base, kind: "tell", from: "You", to: tellOut[1].trim(), message: tellOut[2], direction: "out" }
  const joined = GROUP_JOIN.exec(body)
  if (joined) return { ...base, kind: "player-seen", name: joined[1], channel: joined[2] === "raid" ? "raid" : "group" }
  const groupChat = GROUP_CHAT.exec(body)
  if (groupChat) return { ...base, kind: "player-seen", name: groupChat[1], channel: groupChat[2] === "raid" ? "raid" : "group" }
  if (CHAT.test(body)) return null
  if (LOGIN.test(body)) return { ...base, kind: "login" }

  const zone = ZONE.exec(body)
  if (zone) {
    if (/^an area where\b/i.test(zone[1])) return null
    // Area messages share the "You have entered" opening. The repo already drops levitation areas.
    // A name that starts with a/an/the and ends with "area" is treated the same way.
    if (/^(?:an?|the)\b.+\barea$/i.test(zone[1])) return null
    return { ...base, kind: "zone", zone: describeZone(zone[1]) }
  }
  const created = INSTANCE_CREATE.exec(body)
  if (created) return { ...base, kind: "instance-create", name: created[1], zone: created[2].trim(), id: created[3] ? Number(created[3]) : null }
  const added = INSTANCE_ADD.exec(body)
  if (added) {
    const parsed = parseInstanceName(added[2])
    return { ...base, kind: "instance-add", name: added[1], zone: parsed.zone, suffix: parsed.suffix }
  }
  const removed = INSTANCE_REMOVE.exec(body)
  if (removed) {
    const parsed = parseInstanceName(removed[2])
    return { ...base, kind: "instance-remove", name: removed[1], zone: parsed.zone, suffix: parsed.suffix }
  }
  const invited = INSTANCE_INVITE.exec(body)
  if (invited) {
    const parsed = parseInstanceName(invited[2])
    return {
      ...base,
      kind: "instance-invite",
      name: invited[1],
      instance: invited[2].trim(),
      zone: parsed.zone,
      suffix: parsed.suffix,
      tier: parsed.tier,
      difficulty: parsed.difficulty
    }
  }
  if (CRAWL_COMPLETE.test(body)) return { ...base, kind: "crawl-complete" }
  if (RAID_INSTANCE.test(body)) return { ...base, kind: "raid-instance" }

  const stance = STANCE.exec(body)
  if (stance) return { ...base, kind: "stance", name: stance[1].toLowerCase() }
  const invoc = INVOC.exec(body)
  if (invoc) return { ...base, kind: "invocation", name: invoc[1].toLowerCase() }
  const special = SPECIAL.exec(body)
  if (special) {
    return {
      ...base,
      kind: "special",
      skill: special[1],
      replaces: special[2],
      autoAttack: special[3] === "auto attacking"
    }
  }
  const activate = ACTIVATE.exec(body)
  if (activate) return { ...base, kind: "activate", name: activate[1] }

  const castYou = CAST_YOU.exec(body)
  if (castYou) {
    const ranked = splitRank(castYou[2])
    return {
      ...base,
      kind: "cast",
      source: "You",
      spell: ranked.raw,
      base: ranked.base,
      rank: ranked.rank,
      rankLabel: ranked.rankLabel,
      sung: castYou[1] === "singing"
    }
  }
  const castOther = CAST_OTHER.exec(body)
  if (castOther) {
    const ranked = splitRank(castOther[3])
    return {
      ...base,
      kind: "cast",
      source: castOther[1],
      spell: ranked.raw,
      base: ranked.base,
      rank: ranked.rank,
      rankLabel: ranked.rankLabel,
      sung: castOther[2] === "singing"
    }
  }

  const resistYou = RESIST_YOU.exec(body)
  if (resistYou) return { ...base, kind: "resist", source: "You", target: resistYou[1], spell: resistYou[2] }
  const resistThem = RESIST_THEM.exec(body)
  if (resistThem) return { ...base, kind: "resist", source: resistThem[1], target: "You", spell: resistThem[2] }

  const deathYou = DEATH_YOU.exec(body)
  if (deathYou) return { ...base, kind: "death", victim: deathYou[1], killer: "You" }
  const deathSelf = DEATH_SELF.exec(body)
  if (deathSelf) return { ...base, kind: "death", victim: "You", killer: (deathSelf[1] || "").trim() }
  const death = DEATH.exec(body)
  if (death) return { ...base, kind: "death", victim: death[1], killer: death[2] }

  const missYou = MISS_YOU.exec(body)
  if (missYou) return { ...base, kind: "miss", source: missYou[1], target: "YOU", ability: missVerb(missYou[2]), how: missYou[3] || missYou[4] || missYou[5] }
  const missSelf = MISS_SELF.exec(body)
  if (missSelf) return { ...base, kind: "miss", source: "You", target: missSelf[2], ability: missVerb(missSelf[1]), how: missSelf[3] }
  const miss = MISS.exec(body)
  if (miss) return { ...base, kind: "miss", source: miss[1], target: miss[3], ability: missVerb(miss[2]), how: miss[4] || miss[5] || miss[6] }

  const spell = SPELL.exec(body)
  if (spell) {
    const tag = tagsOf(spell[6])
    return {
      ...base,
      kind: "damage",
      source: spell[1],
      target: spell[2],
      amount: Number(spell[3]),
      lane: "spell",
      ability: spell[5],
      crit: tag.crit,
      tags: tag.tags
    }
  }

  const yourNm = NONMELEE_YOUR.exec(body)
  if (yourNm) {
    return {
      ...base,
      kind: "damage",
      source: "You",
      target: yourNm[1],
      amount: Number(yourNm[4]),
      lane: "nonmelee",
      ability: `${cap(yourNm[3])}`,
      crit: false,
      tags: []
    }
  }
  const youNm = NONMELEE_YOU.exec(body)
  if (youNm) {
    return {
      ...base,
      kind: "damage",
      source: youNm[2],
      target: "YOU",
      amount: Number(youNm[4]),
      lane: "nonmelee",
      ability: cap(youNm[3]),
      crit: false,
      tags: []
    }
  }
  const otherNm = NONMELEE_OTHER.exec(body)
  if (otherNm) {
    return {
      ...base,
      kind: "damage",
      source: otherNm[3],
      target: otherNm[1],
      amount: Number(otherNm[5]),
      lane: "nonmelee",
      ability: cap(otherNm[4]),
      crit: false,
      tags: []
    }
  }

  const dotFrom = DOT_FROM.exec(body)
  if (dotFrom) {
    const tag = tagsOf(dotFrom[5])
    let ability = dotFrom[3]
    let source = dotFrom[4] || UNKNOWN_CASTER
    if (/^your\s+/i.test(ability)) {
      ability = ability.replace(/^your\s+/i, "")
      source = "You"
    }
    return {
      ...base,
      kind: "damage",
      source,
      target: dotFrom[1],
      amount: Number(dotFrom[2]),
      lane: "dot",
      ability,
      crit: tag.crit,
      tags: tag.tags
    }
  }
  const dotBy = DOT_BY.exec(body)
  if (dotBy) {
    const tag = tagsOf(dotBy[4])
    return {
      ...base,
      kind: "damage",
      // Your own ticks say "from your <spell>". This form names no caster, so nobody gets the credit.
      source: UNKNOWN_CASTER,
      target: dotBy[1],
      amount: Number(dotBy[2]),
      lane: "dot",
      ability: dotBy[3],
      crit: tag.crit,
      tags: tag.tags
    }
  }

  const env = ENV_HIT.exec(body)
  if (env) {
    return {
      ...base,
      kind: "damage",
      source: "non-melee",
      target: "YOU",
      amount: Number(env[1]),
      lane: "environment",
      ability: "non-melee",
      crit: false,
      tags: []
    }
  }

  const melee = MELEE.exec(body)
  if (melee) {
    const tag = tagsOf(melee[5])
    return {
      ...base,
      kind: "damage",
      source: melee[1],
      target: melee[3],
      amount: Number(melee[4]),
      lane: "melee",
      ability: prettyVerb(melee[2]),
      crit: tag.crit,
      tags: tag.tags
    }
  }

  const absorbYour = ABSORB_YOUR.exec(body)
  if (absorbYour) {
    return { ...base, kind: "absorb", owner: absorbYour[1], from: "You", element: absorbYour[2] }
  }
  const absorb = ABSORB.exec(body)
  if (absorb) {
    return { ...base, kind: "absorb", owner: absorb[1], from: absorb[2], element: absorb[3] }
  }

  const heal = HEAL.exec(body)
  if (heal) {
    const landed = Number(heal[4])
    const rolled = heal[5] ? Number(heal[5]) : landed
    const tag = tagsOf(heal[7])
    return {
      ...base,
      kind: "heal",
      source: heal[1],
      target: heal[2],
      amount: landed,
      overheal: Math.max(0, rolled - landed),
      ability: heal[6] || "Heal",
      overTime: Boolean(heal[3]),
      crit: tag.crit
    }
  }

  const lootDash = LOOT_DASH.exec(body)
  if (lootDash) return lootEvent(base, lootDash[1], lootDash[2], lootDash[3], "kept")
  const lootSold = LOOT_SOLD.exec(body)
  if (lootSold) return lootEvent(base, lootSold[1], lootSold[2], lootSold[3], "sold")
  const lootStored = LOOT_STORED.exec(body)
  if (lootStored) {
    const where = /collection/i.test(lootStored[4]) ? "collections" : "depot"
    return lootEvent(base, lootStored[1], lootStored[2], lootStored[3], where)
  }
  const lootMerged = LOOT_MERGED.exec(body)
  if (lootMerged) return lootEvent(base, lootMerged[1], lootMerged[2], lootMerged[3], "collections")
  const lootUpgrade = LOOT_UPGRADE.exec(body)
  if (lootUpgrade) return lootEvent(base, lootUpgrade[1], lootUpgrade[2], lootUpgrade[3], "kept")
  const lootChest = LOOT_CHEST.exec(body)
  if (lootChest && !COIN_ITEM.test(lootChest[2])) {
    return lootEvent(base, lootChest[1], lootChest[2], undefined, "kept")
  }
  const coin = COIN.exec(body)
  if (coin) return { ...base, kind: "coin", copper: coinToCopper(coin[1]) }

  const xp = XP.exec(body)
  if (xp) {
    const scope = (xp[1] || "").trim()
    return {
      ...base,
      kind: "xp",
      party: scope === "party",
      raid: scope === "raid",
      pct: xp[2] ? Number(xp[2]) : undefined
    }
  }
  const xpReward = XP_REWARD.exec(body)
  if (xpReward) return { ...base, kind: "xp", party: false, reward: xpReward[1] }
  if (XP_LOST.test(body)) return { ...base, kind: "xp", party: false, lost: true }

  const level = LEVEL.exec(body)
  if (level) return { ...base, kind: "level", level: Number(level[1]) }
  const levelLost = LEVEL_LOST.exec(body)
  if (levelLost) return { ...base, kind: "level-down", level: levelLost[1] ? Number(levelLost[1]) : null }
  if (AA_GAIN.test(body) || AA_BUY.test(body)) return { ...base, kind: "aa", text: body }
  const skillUp = SKILL_UP.exec(body)
  if (skillUp) return { ...base, kind: "skill", skill: skillUp[1].trim(), level: Number(skillUp[2]) }

  const who = parseWhoBody(body)
  if (who) return { ...base, kind: "who", ...who }

  const exalt = EXALT.exec(body)
  if (exalt) return { ...base, kind: "exaltation", item: exalt[1], phrase: exalt[2] }
  const worn = WORN.exec(body)
  if (worn) {
    // The rank is never on this line. Keep the whole spell name and take the rank from the open cast.
    return { ...base, kind: "worn", spell: worn[1], base: worn[1], rank: null, target: worn[2] }
  }
  const blockedOn = BLOCKED_ON.exec(body)
  if (blockedOn) {
    const ranked = splitRank(blockedOn[1])
    return { ...base, kind: "buff-blocked", spell: ranked.raw, base: ranked.base, rank: ranked.rank, blocker: blockedOn[3], target: blockedOn[2] }
  }
  const blocked = BLOCKED.exec(body)
  if (blocked) {
    const ranked = splitRank(blocked[1])
    return { ...base, kind: "buff-blocked", spell: ranked.raw, base: ranked.base, rank: ranked.rank, blocker: blocked[2] }
  }
  const overwritten = OVERWRITTEN.exec(body)
  if (overwritten) {
    const ranked = splitRank(overwritten[1])
    return { ...base, kind: "buff-overwritten", spell: ranked.raw, base: ranked.base, rank: ranked.rank, target: overwritten[2] }
  }
  const rune = RUNE.exec(body)
  if (rune) return { ...base, kind: "rune", amount: Number(rune[1]) }

  const charm = matchCharm(body)
  if (charm?.kind === "charm" && charm.name) return { ...base, kind: "charm", name: charm.name }
  if (charm?.kind === "charmBreak") return { ...base, kind: "charmBreak", name: charm.name, pet: charm.name || undefined }

  return null
}

function lootEvent(
  base: LogEventBase,
  count: string | undefined,
  item: string,
  corpse: string | undefined,
  disposition: "kept" | "sold" | "depot" | "collections"
): LogEvent {
  return {
    ...base,
    kind: "loot",
    count: Number(count || 1),
    item,
    from: corpse || "Reward Chest",
    disposition
  }
}

function cap(s: string): string {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s
}

function prettyVerb(verb: string): string {
  const map: Record<string, string> = {
    slash: "Slash", slashes: "Slash", pierce: "Pierce", pierces: "Pierce",
    crush: "Crush", crushes: "Crush", hit: "Hit", hits: "Hit", kick: "Kick", kicks: "Kick",
    bash: "Bash", bashes: "Bash", strike: "Strike", strikes: "Strike",
    cleave: "Cleave", cleaves: "Cleave", smite: "Smite", smites: "Smite",
    backstab: "Backstab", backstabs: "Backstab", bite: "Bite", bites: "Bite",
    claw: "Claw", claws: "Claw", gore: "Gore", gores: "Gore", slice: "Slice", slices: "Slice",
    punch: "Punch", punches: "Punch", maul: "Maul", mauls: "Maul", rend: "Rend", rends: "Rend",
    shoot: "Shoot", shoots: "Shoot", smash: "Smash", smashes: "Smash",
    reave: "Reave", reaves: "Reave", "frenzy on": "Frenzy", "frenzies on": "Frenzy", frenzies: "Frenzy"
  }
  return map[verb] || cap(verb)
}

export interface InstanceName {
  raw: string
  zone: string
  suffix: "group" | "solo" | null
  tier: number | null
  difficulty: string | null
}

/**
 * Invite names look like `The Ruins of Sebilis 4 (Refined)` or
 * `The Ruins of Sebilis - Group 4 (Refined)`. Add and remove lines may end in
 * ` - Group` or ` - Solo` with no tier. The zone is the same in every form.
 */
export function parseInstanceName(raw: string): InstanceName {
  const hit = describeZone(raw.trim())
  return {
    raw: raw.trim(),
    zone: hit.base,
    suffix: hit.scope === "Group" ? "group" : hit.scope === "Solo" ? "solo" : null,
    tier: hit.tier,
    difficulty: hit.difficulty
  }
}

export function parseLog(text: string): LogEvent[] {
  const out: LogEvent[] = []
  for (const line of text.split(/\r?\n/)) {
    if (!line) continue
    const ev = parseLine(line)
    if (ev) out.push(ev)
  }
  return out
}
