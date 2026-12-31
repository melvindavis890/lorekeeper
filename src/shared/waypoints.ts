/**
 * In-game locations inside quest text.
 *
 * The number shapes, labels, and copied command follow eqlwiki.com's own click-to-copy
 * (its `skins.EQLImmersive.waypoints` module), so a copy here pastes the same line.
 */
export interface WaypointPart {
  text: string
  /** The chat command to copy, or null for ordinary text. */
  command: string | null
}

// Spaces only, never a line break: numbers on two lines are not one location, in LF or CRLF text.
const GAP = "[^\\S\\r\\n]*"
const NUMBER = "[+\\-\\u2212\\u2013]?(?:\\d+(?:\\.\\d+)?|\\.\\d+)"
const TUPLE = `${NUMBER}(?:${GAP},${GAP}${NUMBER}){1,2}`
const CANDIDATE = new RegExp(`\\(${GAP}${TUPLE}${GAP}\\)|${TUPLE}`, "g")
const LABEL = /(?:\b(?:location|loc|waypoint|coordinates?|position|succor|evacuate|evac|safe|bind)\s*[:=]?|\/loc)\s*$/i
/** The wiki leaves these plain, but epic steps write "at -190, -725" and "(-2300, -930 in East Karana)". */
const LEAD_IN = /(?:\bat|\()\s*$/i

/** "(-1153,-1946)" becomes "/way -1153, -1946", the exact text eqlwiki.com copies. */
export function waypointCommand(location: string): string {
  const numbers = location.replace(/[()]/g, "").replace(/[\u2212\u2013]/g, "-").split(",")
  return `/way ${numbers.map((part) => part.trim()).join(", ")}`
}

/**
 * Split text around its locations. Joining every `text` gives the input back unchanged.
 *
 * Left plain on purpose: an unlabeled pair with no sign ("at 300, 400") and numbers split by spaces
 * ("(248 4204)"). No bundled step uses either, and both also match ordinary amounts.
 */
export function splitWaypoints(text: string): WaypointPart[] {
  const parts: WaypointPart[] = []
  let from = 0
  for (const match of text.matchAll(CANDIDATE)) {
    const shown = match[0]
    const end = match.index + shown.length
    if (!isLocation(shown, lineBefore(text, match.index), lineAfter(text, end))) continue
    if (match.index > from) parts.push({ text: text.slice(from, match.index), command: null })
    parts.push({ text: shown, command: waypointCommand(shown) })
    from = end
  }
  if (from < text.length) parts.push({ text: text.slice(from), command: null })
  return parts
}

function isLocation(shown: string, before: string, after: string): boolean {
  const wrapped = shown.startsWith("(")
  // A piece of a longer number, word, or list is not a location.
  if (/[\w.+\-\u2212\u2013]$/.test(before) || /^[\w+\-\u2212\u2013]/.test(after) || /^\.\d/.test(after)) return false
  if (!wrapped && (/,\s*$/.test(before) || /^\s*,\s*[+\-\u2212\u2013.\d]/.test(after))) return false
  const labeled = LABEL.test(before)
  if (!labeled && /^\(?\s*\+?\d{1,3}(?:,\d{3})+\s*\)?$/.test(shown)) return false
  if (wrapped || labeled) return true
  if (!before.trim() && !after.trim()) return true
  return LEAD_IN.test(before) && /[+\-\u2212\u2013]/.test(shown)
}

function lineBefore(text: string, at: number): string {
  return text.slice(0, at).split(/[\r\n]/).pop() ?? ""
}

function lineAfter(text: string, at: number): string {
  return text.slice(at).split(/[\r\n]/, 1)[0]
}
