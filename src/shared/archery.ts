/** The ability name an arrow gets from `You shoot a gnoll for 120 points of damage.` */
export const ARROW = "Shoot"

/** The log tag on an arrow whose damage was doubled. Innate Called Shot is a "double bow shot" in its own description. */
const DOUBLED = /\bdouble bow shot\b/i

export const DOUBLED_NOTE =
  "The log tags an arrow (Double Bow Shot) when its damage was doubled. The wiki gives that to Innate Called Shot, on targets that are not moving. The log never says whether a target was moving or rooted, so an arrow without the tag shows only that it was not doubled, not why."

export const VOLLEY_NOTE =
  "The log does not tag a double or triple attack with a bow. Arrows are grouped when they share a second, which is the finest time the log gives, so a very fast bow can put two separate shots in one second."

export const BOW_PROC_NOTE =
  "The log never says which weapon a proc came from. One counts for the bow when it hits, or is resisted by, the target of an arrow in the same second and you made no melee swing in that second. Procs known to come from a buff, stance, or invocation are left out, and so is any spell you have also cast by hand in this log, since its hits look the same."

export interface BowProc {
  name: string
  /** Times it went off, landed or resisted. */
  fires: number
  resists: number
  damage: number
}

/** Your arrows in one fight, zone visit, or log. Only counts, so tallies can be added and taken away. */
export interface BowTally {
  /** Arrows that hit. */
  hits: number
  misses: number
  damage: number
  max: number
  min: number
  crits: number
  /** Hits tagged (Double Bow Shot), and their damage. */
  doubled: number
  doubledDamage: number
  /** Seconds that held exactly two arrows, and three or more. */
  pairs: number
  triples: number
  procs: BowProc[]
  /** Procs in the same second as both an arrow and a melee swing. */
  unclear: number
}

/** A tally still being counted. It keeps how often each arrow size hit, so taking a fight out leaves the right biggest and smallest. */
export interface BowCount extends BowTally {
  sizes: Map<number, number>
}

const COUNTS = ["hits", "misses", "damage", "crits", "doubled", "doubledDamage", "pairs", "triples", "unclear"] as const
const PROC_COUNTS = ["fires", "resists", "damage"] as const

export function emptyBow(): BowCount {
  return { sizes: new Map(), hits: 0, misses: 0, damage: 0, max: 0, min: 0, crits: 0, doubled: 0, doubledDamage: 0, pairs: 0, triples: 0, procs: [], unclear: 0 }
}

/** What the page gets: the numbers, without the arrow sizes behind them. */
export function copyBow({ sizes: _sizes, ...bow }: BowCount): BowTally {
  return { ...bow, procs: bow.procs.map((proc) => ({ ...proc })).sort((a, b) => b.damage - a.damage || b.fires - a.fires) }
}

/** A tally that can still be added or taken away, sizes included. */
export function cloneBow(bow: BowCount): BowCount {
  return { ...copyBow(bow), sizes: new Map(bow.sizes) }
}

export function bowSizes(bow: BowCount): [number, number][] {
  return [...bow.sizes.entries()]
}

export function bowFromSaved(bow: BowTally, sizes: readonly (readonly [number, number])[] = []): BowCount {
  return { ...bow, procs: bow.procs.map((proc) => ({ ...proc })), sizes: new Map(sizes) }
}

export function addBow(into: BowCount, add: BowCount) {
  if (add.hits) into.min = into.hits ? Math.min(into.min, add.min) : add.min
  into.max = Math.max(into.max, add.max)
  for (const [size, count] of add.sizes) into.sizes.set(size, (into.sizes.get(size) ?? 0) + count)
  for (const field of COUNTS) into[field] += add[field]
  for (const proc of add.procs) changeProc(into, proc, 1)
}

export function takeBow(from: BowCount, gone: BowCount) {
  for (const [size, count] of gone.sizes) {
    const rest = (from.sizes.get(size) ?? 0) - count
    if (rest > 0) from.sizes.set(size, rest)
    else from.sizes.delete(size)
  }
  const left = [...from.sizes.keys()]
  const hitsLeft = Math.max(0, from.hits - gone.hits)
  if (left.length) {
    from.max = left.reduce((most, size) => Math.max(most, size), 0)
    from.min = left.reduce((least, size) => Math.min(least, size), from.max)
  } else if (!hitsLeft) {
    from.max = 0
    from.min = 0
  }
  for (const field of COUNTS) from[field] = Math.max(0, from[field] - gone[field])
  for (const proc of gone.procs) changeProc(from, proc, -1)
}

function changeProc(bow: BowTally, change: BowProc, sign: 1 | -1) {
  let row = bow.procs.find((proc) => proc.name === change.name)
  if (!row) {
    if (sign < 0) return
    row = { name: change.name, fires: 0, resists: 0, damage: 0 }
    bow.procs.push(row)
  }
  for (const field of PROC_COUNTS) row[field] = Math.max(0, row[field] + sign * change[field])
  if (!row.fires) bow.procs = bow.procs.filter((proc) => proc !== row)
}

/** Somewhere arrows are counted: a fight, the zone visit, the log. */
export interface BowHolder {
  bow: BowCount | null
}

interface SeenProc extends BowProc {
  target: string
  into: readonly BowHolder[]
  credit: "bow" | "unclear" | null
}

/**
 * Reads arrows, melee swings, and procs in log order. A proc line can come before or after the arrow it
 * belongs to, so one is settled again whenever its second gains a swing. Nothing older than the current
 * second is held.
 */
export class BowWatch {
  private t = -1
  private arrows = 0
  private fight: BowHolder | null = null
  private targets = new Set<string>()
  private melee = false
  private procs: SeenProc[] = []

  private at(t: number) {
    if (t === this.t) return
    this.t = t
    this.arrows = 0
    this.fight = null
    this.targets.clear()
    this.melee = false
    this.procs = []
  }

  /** `hit` is null for a miss. `into` is every tally the arrow counts in. */
  arrow(t: number, target: string, hit: { amount: number; crit: boolean; tags: readonly string[] } | null, fight: BowHolder | null, into: readonly BowHolder[]) {
    this.at(t)
    // A kill can end one fight and open the next inside a second. Their arrows are not one volley.
    if (fight !== this.fight) this.arrows = 0
    this.fight = fight
    this.arrows++
    for (const holder of into) {
      const bow = (holder.bow ??= emptyBow())
      if (!hit) bow.misses++
      else {
        const doubled = hit.tags.some((tag) => DOUBLED.test(tag))
        bow.min = bow.hits ? Math.min(bow.min, hit.amount) : hit.amount
        bow.max = Math.max(bow.max, hit.amount)
        bow.hits++
        bow.damage += hit.amount
        if (hit.crit) bow.crits++
        if (doubled) {
          bow.doubled++
          bow.doubledDamage += hit.amount
        }
        bow.sizes.set(hit.amount, (bow.sizes.get(hit.amount) ?? 0) + 1)
      }
      if (this.arrows === 2) bow.pairs++
      else if (this.arrows === 3) {
        bow.pairs--
        bow.triples++
      }
    }
    this.targets.add(target.toLowerCase())
    this.settle()
  }

  swing(t: number) {
    this.at(t)
    this.melee = true
    this.settle()
  }

  proc(t: number, target: string, name: string, damage: number, resisted: boolean, into: readonly BowHolder[]) {
    this.at(t)
    this.procs.push({ name, fires: 1, resists: resisted ? 1 : 0, damage, target: target.toLowerCase(), into, credit: null })
    this.settle()
  }

  private settle() {
    for (const proc of this.procs) {
      const credit = this.targets.has(proc.target) ? (this.melee ? "unclear" : "bow") : null
      if (credit === proc.credit) continue
      for (const { bow } of proc.into) {
        // A proc that opened no fight with an arrow has nothing to count in.
        if (!bow) continue
        if (proc.credit === "bow") changeProc(bow, proc, -1)
        if (credit === "bow") changeProc(bow, proc, 1)
        if (credit === "unclear") bow.unclear++
      }
      proc.credit = credit
    }
  }
}

/** One parse's arrows as rates. `ms` is the fight time that still has its lines. */
export interface BowStats extends BowTally {
  /** Arrows and bow procs together. */
  dps: number
  arrowDps: number
  procDps: number
  /** Arrows shot a minute, misses included. */
  perMinute: number
  average: number
  /** The average with every doubled arrow halved, so a moving target does not make one bow look worse. */
  baseAverage: number
  doubledShare: number
  /** Null when the log holds no miss. It can leave them out, so that is not the same as 100%. */
  hitRate: number | null
  procFires: number
  ppm: number
}

export function bowStats(bow: BowTally | null, ms: number): BowStats | null {
  if (!bow || bow.hits + bow.misses === 0) return null
  const seconds = Math.max(1000, ms) / 1000
  const minutes = seconds / 60
  const procDamage = bow.procs.reduce((sum, proc) => sum + proc.damage, 0)
  const procFires = bow.procs.reduce((sum, proc) => sum + proc.fires, 0)
  const hits = Math.max(1, bow.hits)
  return {
    ...bow,
    dps: (bow.damage + procDamage) / seconds,
    arrowDps: bow.damage / seconds,
    procDps: procDamage / seconds,
    perMinute: (bow.hits + bow.misses) / minutes,
    average: bow.damage / hits,
    baseAverage: (bow.damage - bow.doubledDamage / 2) / hits,
    doubledShare: bow.doubled / hits,
    hitRate: bow.misses ? bow.hits / (bow.hits + bow.misses) : null,
    procFires,
    ppm: procFires / minutes
  }
}
