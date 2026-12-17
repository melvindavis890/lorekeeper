export interface AaTemplate {
  id: string
  regex: string
}

export interface AaEffect {
  gained: number
  spent: number
  unspent: number | null
  ability: string | null
  rank: number | null
}

export interface AaMark {
  t: number
  gained: number
  spent: number
  unspent: number | null
}

export interface AaPoint {
  t: number
  earned: number
  spent: number
  unspent: number
}

export interface AaSeries {
  points: AaPoint[]
  earned: number
  spent: number
  unspent: number | null
}

export interface LevelMark {
  t: number
  level: number
  classes: string[]
}

export interface LevelPoint {
  t: number
  level: number
  dashed: boolean
}

let activeTemplates: AaTemplate[] = []

export function configureAaTemplates(templates: AaTemplate[]) {
  activeTemplates = templates.filter((row) => row && row.id && row.regex)
}

export function activeAaTemplates(): AaTemplate[] {
  return activeTemplates
}

export function aaTemplatesFromJson(json: unknown): AaTemplate[] {
  const rows = (json as { aa_log_templates?: { id?: string; regex?: string }[] })?.aa_log_templates
  if (!Array.isArray(rows)) return []
  return rows
    .filter((row) => row && typeof row.id === "string" && typeof row.regex === "string")
    .map((row) => ({ id: row.id as string, regex: row.regex as string }))
}

export function aaMetaFromJson(json: unknown): { credit: string; notes: string[]; listCount: number } {
  const file = json as { meta?: { license?: string; wiki_notes?: string[]; counts?: { aa_list_entries?: number } }; aa_list?: { entries?: unknown[] } }
  const list = file.aa_list?.entries
  return {
    credit: file.meta?.license || "",
    notes: Array.isArray(file.meta?.wiki_notes) ? file.meta.wiki_notes.filter((note) => typeof note === "string") : [],
    listCount: typeof file.meta?.counts?.aa_list_entries === "number" ? file.meta.counts.aa_list_entries : Array.isArray(list) ? list.length : 0
  }
}

/**
 * The templates in aa.json include the log's timestamp prefix.
 * `body` is the text after that prefix, which is what the parser already split off.
 */
export function parseAaText(body: string, templates: AaTemplate[]): AaEffect | null {
  const line = `[Mon Jan 01 00:00:00 2026] ${body.trim()}`
  for (const template of templates) {
    let re: RegExp
    try {
      re = new RegExp(template.regex)
    } catch {
      continue
    }
    const match = re.exec(line)
    if (!match) continue
    return effectFrom(template.id, match)
  }
  return null
}

function effectFrom(id: string, match: RegExpExecArray): AaEffect | null {
  if (id === "aa_points_gained_plural") {
    return { gained: numberOf(match[1]), spent: 0, unspent: numberOf(match[2]), ability: null, rank: null }
  }
  if (id === "aa_point_gained_single") {
    return { gained: 1, spent: 0, unspent: numberOf(match[1]), ability: null, rank: null }
  }
  if (id === "aa_rank_improved") {
    return { gained: 0, spent: numberOf(match[3]), unspent: null, ability: match[1] || null, rank: numberOf(match[2]) }
  }
  if (id === "aa_ability_gained") {
    return { gained: 0, spent: numberOf(match[2]), unspent: null, ability: match[1] || null, rank: null }
  }
  return null
}

function numberOf(value: string | undefined): number {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

export function aaSeries(marks: AaMark[]): AaSeries {
  const sorted = [...marks].sort((a, b) => a.t - b.t)
  let earned = 0
  let spent = 0
  let unspent: number | null = null
  const points: AaPoint[] = []
  for (const mark of sorted) {
    earned += Math.max(0, mark.gained)
    spent += Math.max(0, mark.spent)
    if (mark.unspent != null) unspent = mark.unspent
    else if (mark.spent && unspent != null) unspent = Math.max(0, unspent - mark.spent)
    points.push({ t: mark.t, earned, spent, unspent: unspent ?? 0 })
  }
  return { points, earned, spent, unspent }
}

export function classKey(classes: string[]): string {
  return classes.map((name) => name.toUpperCase()).filter(Boolean).sort().join("/")
}

/**
 * A class or loadout change that also changes the reported level is a dashed
 * break. The line does not slope down through that gap.
 */
export function levelSeries(marks: LevelMark[]): LevelPoint[] {
  const sorted = marks.filter((mark) => mark.t > 0 && mark.level > 0).sort((a, b) => a.t - b.t || a.level - b.level)
  const points: LevelPoint[] = []
  let classes = ""
  for (const mark of sorted) {
    const nextClasses = classKey(mark.classes)
    const prev = points[points.length - 1]
    if (prev && prev.level === mark.level) {
      if (nextClasses) classes = nextClasses
      continue
    }
    const swapped = Boolean(prev && classes && nextClasses && nextClasses !== classes)
    points.push({ t: mark.t, level: mark.level, dashed: swapped })
    if (nextClasses) classes = nextClasses
  }
  return points
}
