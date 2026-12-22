import type { ProcRow, SpellTries } from "../shared/fold"
import { dpsText, FEW_TRIES, procValue, resistText, rowForGearProc, type GearProc, type Tries } from "../shared/procValue"

const ROWS = 20

/** Damage procs by what they add, resists and all. */
export function procValueCard(rows: readonly ProcRow[], scope: string): HTMLElement | null {
  const listed = rows.filter((row) => row.damage > 0 || row.resists > 0).map((row) => ({ row, value: procValue(row) }))
  if (!listed.length) return null
  listed.sort((a, b) => b.value.dps - a.value.dps || b.row.resists - a.row.resists)
  const card = el("section", "card")
  card.append(el("p", "kicker", "What each proc adds"), el("p", "faint", `${scope} DPS counts a resisted proc as zero. "On raid bosses" is the same proc rate with the damage and resists seen on raid bosses.`))
  const { table, body } = grid(["Proc", "Per minute", "Raid boss resists", "Trash resists", "DPS", "On raid bosses", "Lost to resists"])
  for (const { row, value } of listed.slice(0, ROWS)) {
    const tr = el("tr")
    const name = el("td")
    name.append(el("b", "", row.name))
    const pet = row.ownerKind === "pet"
    if (pet) name.append(el("p", "faint", row.owner))
    tr.append(name, el("td", "", row.ppm.toFixed(1)), pet ? el("td", "faint", "Not tracked") : rate(value.boss), pet ? el("td", "faint", "Not tracked") : rate(value.trash))
    tr.append(el("td", "", dpsText(value.dps)), el("td", "", dpsText(value.bossDps)), el("td", "", pet ? "—" : dpsText(value.lostDps)))
    body.append(tr)
  }
  card.append(scroll(table))
  if (listed.length > ROWS) card.append(el("p", "faint", `Showing ${ROWS} of ${listed.length}, most DPS first.`))
  card.append(el("p", "faint", `A faded rate has fewer than ${FEW_TRIES} tries. Raid bosses are the targets on the Raids tab. Stuns, debuffs, and hate are not counted.`))
  return card
}

/** The same numbers, by the exaltation or weapon that carries the proc. */
export function gearProcCard(gear: readonly GearProc[], rows: readonly ProcRow[]): HTMLElement {
  const card = el("section", "card")
  card.append(el("p", "kicker", "Your proc exaltations and weapons"), el("p", "faint", "From your inventory export. The log names the proc and not the item, so numbers include any time another item gave you the same proc."))
  const { table, body } = grid(["Proc", "From", "Per minute", "Raid boss resists", "Trash resists", "DPS", "On raid bosses"])
  const known = gear.map((proc) => {
    const row = rowForGearProc(proc, rows)
    return { proc, row, value: row ? procValue(row) : null }
  })
  const rank = (proc: GearProc) => (proc.how === "stored" ? 1 : 0)
  known.sort((a, b) => rank(a.proc) - rank(b.proc) || (b.value?.dps ?? -1) - (a.value?.dps ?? -1) || a.proc.effect.localeCompare(b.proc.effect))
  for (const { proc, row, value } of known) {
    const tr = el("tr", proc.how === "stored" ? "proc-stored" : "")
    const name = el("td")
    name.append(link(proc.effect, proc.wiki))
    if (proc.description) name.append(el("p", "faint", proc.description))
    const from = el("td", "", proc.source)
    const notes = [proc.how === "own" ? `Worn, ${proc.on}` : proc.how === "socketed" ? `Exaltation in ${proc.on}` : `Not worn: ${proc.on}`]
    if (proc.rate) notes.push(`proc rate ${proc.rate}`)
    if (proc.shared) notes.push(`${proc.shared} other worn ${proc.shared === 1 ? "source" : "sources"} of this proc, counted together`)
    from.append(el("p", "faint", notes.join(" · ")))
    tr.append(name, from)
    if (row && value) tr.append(el("td", "", row.fires ? row.ppm.toFixed(1) : "—"), rate(value.boss), rate(value.trash), el("td", "", row.damage ? dpsText(value.dps) : "No damage"), el("td", "", dpsText(value.bossDps)))
    else {
      const none = el("td", "faint", "Not seen here") as HTMLTableCellElement
      none.colSpan = 5
      tr.append(none)
    }
    body.append(tr)
  }
  card.append(scroll(table), el("p", "faint", "Exaltation and proc data: EverQuest Legends Wiki (eqlwiki.com), CC BY-SA 4.0."))
  return card
}

/** The spells you cast, raid bosses against everything else. */
export function spellResistCard(spells: readonly SpellTries[], procs: readonly ProcRow[], wholeLog: boolean): HTMLElement | null {
  const proc = new Set(procs.filter((row) => row.ownerKind === "you").map((row) => row.name.toLowerCase()))
  const base = (name: string) => name.toLowerCase().replace(/ [ivx]+$/, "")
  const cast = spells.filter((row) => !proc.has(row.name.toLowerCase()) && !proc.has(base(row.name)))
  if (!cast.some((row) => row.resists || row.bossLands)) return null
  const card = el("section", "card")
  card.append(el("p", "kicker", "Your damage spells"))
  if (wholeLog) card.append(el("p", "faint", "From the newest part of the log. Procs above cover all of it."))
  const { table, body } = grid(["Spell", "Raid boss resists", "Trash resists"])
  const add = (name: string, row: Omit<SpellTries, "name">, className = "") => {
    const tr = el("tr", className)
    const bossFires = row.bossLands + row.bossResists
    tr.append(el("td", "", name), rate({ resists: row.bossResists, fires: bossFires }), rate({ resists: row.resists - row.bossResists, fires: row.lands + row.resists - bossFires }))
    body.append(tr)
  }
  const sum = (field: keyof Omit<SpellTries, "name">) => cast.reduce((total, row) => total + row[field], 0)
  add("All damage spells", { lands: sum("lands"), resists: sum("resists"), bossLands: sum("bossLands"), bossResists: sum("bossResists") }, "proc-total")
  for (const row of cast.slice(0, ROWS)) add(row.name, row)
  card.append(scroll(table))
  return card
}

function rate(tries: Tries): HTMLElement {
  const cell = el("td", tries.fires < FEW_TRIES ? "faint" : "", resistText(tries))
  if (tries.fires > 0 && tries.fires < FEW_TRIES) cell.title = "Few tries, so this can change a lot."
  return cell
}

function grid(labels: string[]) {
  const table = el("table", "proc-value")
  const head = el("tr")
  for (const label of labels) head.append(el("th", "", label))
  const thead = el("thead")
  thead.append(head)
  const body = el("tbody")
  table.append(thead, body)
  return { table, body }
}

function link(text: string, href: string): HTMLElement {
  if (!/^https:\/\/eqlwiki\.com\//.test(href)) return el("b", "", text)
  const node = document.createElement("a")
  node.href = href
  node.target = "_blank"
  node.rel = "noreferrer"
  node.textContent = text
  return node
}

function scroll(table: HTMLElement): HTMLElement {
  const wrap = el("div", "table-scroll")
  wrap.append(table)
  return wrap
}

function el(tagName: string, className?: string, text?: string): HTMLElement {
  const node = document.createElement(tagName)
  if (className) node.className = className
  if (text) node.textContent = text
  return node
}
