import type { LogEvent } from "./parse"
import { hiddenTellSenderSet, knownPetSet, shouldHideTell, type TellHidePrefs } from "./petTells"

/** One private tell kept from the log. */
export interface TellMessage {
  id: number
  t: number
  stamp: string
  direction: "in" | "out"
  from: string
  to: string
  /** The other speaker: the sender on an incoming tell, the recipient on an outgoing one. */
  partner: string
  message: string
  /** True when this tell arrived from live log growth after the initial tail read started. */
  live?: boolean
}

/** One conversation, newest activity first in {@link TellView.threads}. */
export interface TellThread {
  name: string
  count: number
  lastT: number
  lastStamp: string
  lastDirection: "in" | "out"
  preview: string
}

export interface TellView {
  messages: TellMessage[]
  threads: TellThread[]
}

export const emptyTellView = (): TellView => ({ messages: [], threads: [] })

/** Case-insensitive partner key. Display names keep the first spelling seen. */
export function tellPartnerKey(name: string): string {
  return name.trim().toLowerCase()
}

export function tellPartner(ev: Pick<TellMessage, "direction" | "from" | "to">): string {
  return ev.direction === "out" ? ev.to : ev.from
}

/** Group tells by the other player. Threads sort by most recent activity. Messages are in log order. */
export function groupTellThreads(messages: readonly TellMessage[]): TellThread[] {
  const threads = new Map<string, TellThread>()
  for (const row of messages) {
    const key = tellPartnerKey(row.partner)
    if (!key) continue
    const prev = threads.get(key)
    if (!prev) {
      threads.set(key, {
        name: row.partner,
        count: 1,
        lastT: row.t,
        lastStamp: row.stamp,
        lastDirection: row.direction,
        preview: row.message
      })
      continue
    }
    prev.count++
    prev.lastT = row.t
    prev.lastStamp = row.stamp
    prev.lastDirection = row.direction
    prev.preview = row.message
  }
  return [...threads.values()].sort((a, b) => b.lastT - a.lastT || a.name.localeCompare(b.name))
}

export interface TellFilter {
  partner?: string | null
  query?: string
  direction?: "all" | "in" | "out"
}

/** Filter a chronological tell list by conversation, direction, and free text. */
export function filterTells(messages: readonly TellMessage[], filter: TellFilter = {}): TellMessage[] {
  const partner = filter.partner ? tellPartnerKey(filter.partner) : ""
  const query = (filter.query ?? "").trim().toLowerCase()
  const direction = filter.direction ?? "all"
  return messages.filter((row) => {
    if (partner && tellPartnerKey(row.partner) !== partner) return false
    if (direction !== "all" && row.direction !== direction) return false
    if (!query) return true
    return row.partner.toLowerCase().includes(query) || row.message.toLowerCase().includes(query) || row.from.toLowerCase().includes(query) || row.to.toLowerCase().includes(query)
  })
}

/** Drop hidden senders and, when asked, generic pet tells. The source list is left unchanged. */
export function visibleTellView(view: TellView, prefs: TellHidePrefs): TellView {
  const hidden = hiddenTellSenderSet(prefs.hiddenTellSenders)
  const known = knownPetSet(prefs.knownPets)
  const messages = view.messages.filter((row) => !shouldHideTell(row, prefs, hidden, known))
  if (messages.length === view.messages.length) return view
  return { messages, threads: groupTellThreads(messages) }
}

/**
 * Incoming and outgoing tells from the loaded log.
 * History is absorbed in front of the live tail, the same way deaths are.
 */
/** Newest tells kept from the loaded log. Older ones drop so a long session cannot grow without bound. */
export const TELL_CAP = 8000

export class TellBook {
  private messages: TellMessage[] = []
  private nextId = 1
  private rev = 0
  private cached: TellView | null = null

  get revision(): number {
    return this.rev
  }

  note(ev: LogEvent | null, live = false) {
    if (ev?.kind !== "tell") return
    const partner = tellPartner(ev)
    if (!partner) return
    const row: TellMessage = {
      id: this.nextId++,
      t: ev.t,
      stamp: ev.stamp,
      direction: ev.direction,
      from: ev.from,
      to: ev.to,
      partner,
      message: ev.message
    }
    if (live) row.live = true
    this.messages.push(row)
    if (this.messages.length > TELL_CAP) this.messages.splice(0, this.messages.length - TELL_CAP)
    this.rev += 1
    this.cached = null
  }

  absorb(older: TellBook) {
    const shift = older.messages.length
    for (const row of this.messages) row.id += shift
    this.messages = [...older.messages.map((row) => {
      const copy = { ...row }
      delete copy.live
      return copy
    }), ...this.messages]
    if (this.messages.length > TELL_CAP) this.messages.splice(0, this.messages.length - TELL_CAP)
    this.nextId = this.messages.reduce((max, row) => Math.max(max, row.id), 0) + 1
    this.rev += 1
    this.cached = null
  }

  view(): TellView {
    if (this.cached) return this.cached
    const messages = this.messages.map((row) => ({ ...row }))
    this.cached = { messages, threads: groupTellThreads(messages) }
    return this.cached
  }
}
