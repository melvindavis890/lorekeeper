import { CLASSES } from "../shared/spells"
import { formatDuration, formatNumber } from "../shared/text"
import { DEFAULT_LOG_DIR, type Command, type Snapshot } from "../shared/view"

const TABS = [
  ["meter", "Meter"],
  ["breakdown", "Breakdown"],
  ["procs", "Procs"],
  ["leveling", "Leveling"],
  ["epics", "Epics"],
  ["loot", "Loot"],
  ["patches", "Patch Notes"],
  ["settings", "Settings"]
] as const

type Tab = (typeof TABS)[number][0]

let snap: Snapshot | null = null
let tab: Tab = "meter"
let query = ""

const api = window.lorekeeper
api?.onSnapshot((next) => {
  snap = next
  render()
})
void api?.command({ type: "snapshot" })

window.__showTab = (next: string) => {
  if (TABS.some(([id]) => id === next)) {
    tab = next as Tab
    render()
  }
}

window.__summary = () => {
  if (!snap) return { ready: false }
  return {
    ready: true,
    character: snap.character,
    zone: snap.zone,
    dps: Math.round(snap.selected === "session" ? snap.session.dps : snap.meter.dps),
    sessionDps: Math.round(snap.session.dps),
    fights: snap.fightCount,
    damage: snap.session.damage,
    healing: snap.session.healing,
    buffs: snap.buffs.map((b) => b.name),
    berserk: snap.berserk,
    procs: snap.logProcs.slice(0, 12).map((p) => ({ name: p.name, source: p.sourceType, count: p.count, inferred: p.inferred })),
    loot: snap.loot.length,
    spells: snap.leveling.current.length,
    epics: snap.epics.classes.map((c) => c.epicName),
    patches: snap.patches.cards.length,
    patchError: snap.patches.error,
    theme: snap.theme,
    reading: snap.reading
  }
}

function render() {
  const root = document.getElementById("app")
  if (!root) return
  const main = document.getElementById("main")
  const scroll = main?.scrollTop ?? 0
  const focus = document.activeElement instanceof HTMLElement ? document.activeElement.id : ""
  document.documentElement.dataset.theme = snap?.theme || "dark"
  root.replaceChildren(shell())
  const next = document.getElementById("main")
  if (next) next.scrollTop = scroll
  if (focus) {
    const field = document.getElementById(focus)
    if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement || field instanceof HTMLSelectElement) field.focus()
  }
}

function shell(): HTMLElement {
  const page = el("div", "page")
  page.append(header(), tabs(), panel(), footer())
  return page
}

function header(): HTMLElement {
  const bar = el("header", "top")
  const brand = el("div", "brand")
  brand.append(el("h1", "word", "Lorekeeper"))
  brand.append(el("p", "tag", "an unofficial log tracker and DPS meter for EverQuest Legends"))
  const who = el("div", "who")
  if (!snap) {
    who.append(el("p", "", "Opening the log…"))
  } else {
    const name = el("strong", "", snap.server ? `${snap.character} · ${snap.server}` : snap.character)
    who.append(name)
    who.append(el("p", "", snap.zone))
    const bits = [labelName(snap.stance), labelName(snap.invocation), snap.level ? `level ${snap.level}` : "", snap.berserk === "innate" ? "Berserk" : ""].filter(Boolean).join(" · ")
    if (bits) who.append(el("p", "", bits))
  }
  const actions = el("div", "row")
  actions.append(button(snap?.theme === "light" ? "Dark theme" : "Light theme", () => send({ type: "theme", theme: snap?.theme === "light" ? "dark" : "light" })))
  actions.append(button("Overlays", () => send({ type: "overlays", open: true }), "ghost"))
  who.append(actions)
  bar.append(brand, who)
  return bar
}

function tabs(): HTMLElement {
  const nav = el("nav", "tabs")
  for (const [id, label] of TABS) {
    const b = el("button", "", label) as HTMLButtonElement
    b.type = "button"
    b.setAttribute("aria-selected", tab === id ? "true" : "false")
    b.addEventListener("click", () => {
      tab = id
      render()
    })
    nav.append(b)
  }
  return nav
}

function panel(): HTMLElement {
  const main = el("main", "main")
  main.id = "main"
  if (!snap) {
    main.append(el("p", "", "Lorekeeper is getting ready."))
    return main
  }
  for (const alert of snap.alerts) main.append(note(alert, "warn"))
  if (snap.reading) main.append(note(`Reading the log… ${snap.progress}%`))
  if (snap.truncated) main.append(note("This log is larger than 40 MB. Lorekeeper read the latest 40 MB."))
  if (snap.reincarnated) main.append(note("Level dropped. This looks like Reincarnation. Spell lists follow the new level. Whether scribed spells remain is unverified — set that in Settings."))
  const body = {
    meter: meter,
    breakdown: breakdown,
    procs: procs,
    leveling: leveling,
    epics: epics,
    loot: loot,
    patches: patches,
    settings: settings
  }[tab]
  main.append(body(snap))
  return main
}

function footer(): HTMLElement {
  const foot = el("footer", "foot")
  foot.textContent = snap
    ? `${snap.disclaimer} Spell lists, ranks, and quest steps credit the EverQuest Legends Wiki, CC BY-SA 4.0.`
    : "EverQuest and EverQuest Legends are trademarks of Daybreak Game Company. Lorekeeper is an unofficial fan tool."
  return foot
}

function meter(s: Snapshot): HTMLElement {
  const wrap = el("div", "stack")
  if (!s.logPath) {
    wrap.append(emptyLog(s))
    return wrap
  }
  const grid = el("div", "grid-3")
  const fights = el("section", "card")
  fights.append(el("p", "kicker", "Fights"))
  fights.append(el("p", "faint", s.fightCount > s.fights.length ? `Latest ${s.fights.length} of ${s.fightCount}` : `${s.fightCount} fights`))
  if (s.fileLive) fights.append(button(s.live ? "Showing the live fight" : "Back to the live fight", () => send({ type: "select-fight", id: "live" }), "ghost"))
  fights.append(button(s.selected === "session" ? "Showing the whole log" : "Whole log", () => send({ type: "select-fight", id: "session" }), "ghost"))
  for (const fight of s.fights) {
    const b = el("button", "fight") as HTMLButtonElement
    b.type = "button"
    b.setAttribute("aria-current", s.selected === fight.id ? "true" : "false")
    const title = el("b", "", fight.named || fight.label)
    const meta = el("span", "", `${formatNumber(fight.dps)} dps · ${formatDuration(fight.duration)} · ${fight.zone}`)
    b.append(title, meta)
    b.addEventListener("click", () => send({ type: "select-fight", id: fight.id }))
    fights.append(b)
  }
  const hero = el("section", "card")
  hero.append(el("p", "kicker", s.live ? "Live fight" : s.selected === "session" ? "Whole log" : "Selected fight"))
  hero.append(el("p", "dps", dps(s.meter.dps)))
  hero.append(el("p", "muted", "damage per second"))
  hero.append(el("h2", "", s.meter.label))
  hero.append(el("p", "muted", `${s.meter.zone}${s.kunark ? " · Kunark" : ""} · ${formatDuration(s.meter.duration)}`))
  if (s.zoneNote) hero.append(el("p", "faint", s.zoneNote))
  const stats = el("div", "stats")
  for (const [label, value] of [
    ["Damage", formatNumber(s.meter.damage)],
    ["Healing", formatNumber(s.meter.healing)],
    ["Incoming", formatNumber(s.meter.incoming)],
    ["Kills", formatNumber(s.meter.kills)],
    ["XP gained", `${s.meter.xpPct.toFixed(1)}%`],
    ["Coin", s.coin]
  ] as const) {
    const cell = el("div", "stat")
    cell.append(el("b", "", value), el("span", "", label))
    stats.append(cell)
  }
  hero.append(stats)
  hero.append(spark(s.meter.timeline))
  hero.append(el("p", "faint", `Session ${dps(s.session.dps)} dps · ${formatNumber(s.session.damage)} damage · ${formatNumber(s.session.healing)} healing · ${formatNumber(s.session.kills)} kills`))
  if (s.selected === "session") hero.append(el("p", "faint", "Whole-log DPS includes the time between fights."))
  const side = el("section", "card")
  side.append(el("p", "kicker", "Recent"))
  if (!s.meter.recent.length) side.append(el("p", "muted", s.fightCount ? "No combat lines in this view yet." : "No fight has opened in this log yet. Damage, a heal, or a zone line will start one."))
  for (const line of s.meter.recent.slice(-8)) side.append(el("p", "faint", line.replace(/^\[[^\]]+\]\s*/, "")))
  const gap = el("details")
  const summary = el("summary", "", "Kunark zone notes")
  gap.append(summary, el("p", "faint", s.kunarkGap))
  side.append(gap)
  grid.append(fights, hero, side)
  wrap.append(grid)
  return wrap
}

function breakdown(s: Snapshot): HTMLElement {
  if (!s.logPath) return emptyLog(s)
  const wrap = el("div", "stack")
  wrap.append(el("p", "muted", s.selected === "session" ? "The whole log." : s.live ? "The fight that is still open." : "The fight selected on the Meter."))
  const grid = el("div", "grid-2")
  grid.append(tableCard("Damage by source", ["Name", "Damage", "Healing", "Hits"], s.meter.actors.map((a) => [
    `${a.name}${a.pet ? " (pet)" : ""}${a.you ? " (you)" : ""}`,
    formatNumber(a.damage),
    formatNumber(a.healing),
    formatNumber(a.hits)
  ])))
  grid.append(tableCard("Your abilities", ["Ability", "Damage", "Hits", "Max"], s.meter.abilities.map((a) => [
    a.name,
    formatNumber(a.damage || a.healing),
    formatNumber(a.hits),
    formatNumber(a.max)
  ])))
  const targets = tableCard("Targets", ["Name", "Your damage"], s.meter.targets.map((t) => [t.named ? `${t.name} · ${t.named}` : t.name, formatNumber(t.damage)]))
  const incoming = tableCard("Incoming", ["Source", "Damage"], s.meter.incomingActors.map((a) => [a.name, formatNumber(a.damage)]))
  wrap.append(grid, el("div", "grid-2", ""))
  const lower = wrap.lastElementChild as HTMLElement
  lower.append(targets, incoming)
  return wrap
}

function procs(s: Snapshot): HTMLElement {
  if (!s.logPath) return emptyLog(s)
  const wrap = el("div", "stack")
  wrap.append(el("p", "muted", "The log never marks a line as a proc. A hit you did not cast is inferred. Weapon procs list every candidate item, because the log does not say which one fired. Begins-casting a buff-granted proc is the proc, not a cast."))
  if (s.invocation && /spellblade/i.test(s.invocation)) {
    wrap.append(note("Spellblade is up. It fires the spell in gem slot 1, so those hits keep that spell's own name."))
  }
  const viewingSession = s.selected === "session"
  wrap.append(el("p", "faint", viewingSession
    ? `${s.logProcs.length} proc sources in the whole log.`
    : `This view follows the selected fight. The whole log has ${s.logProcs.length} proc sources.`))
  const rows = (viewingSession ? s.logProcs : s.meter.procs).slice(0, 40)
  if (!rows.length) wrap.append(el("p", "", viewingSession ? "No proc, invocation, or exaltation line in this log yet." : "No procs in this fight. The whole log may still have some."))
  for (const proc of rows) {
    const card = el("article", "card")
    const title = el("div", "spread")
    title.append(el("h2", "", proc.name))
    const tags = el("span", "")
    tags.append(el("span", `tag ${proc.sourceType === "unclassified" ? "warn" : "good"}`, proc.sourceType))
    if (proc.inferred) tags.append(el("span", "tag warn", "Inferred"))
    title.append(tags)
    card.append(title)
    const bits = [`${formatNumber(proc.count)} · ${proc.ppm.toFixed(1)} / min`]
    if (proc.damage) bits.push(`${formatNumber(proc.damage)} damage (${Math.round(proc.damageShare * 100)}%)`)
    if (proc.healing) bits.push(`${formatNumber(proc.healing)} healing (${Math.round(proc.healShare * 100)}%)`)
    if (proc.ranks.length) bits.push(`proc rank ${proc.ranks.join(", ")}`)
    card.append(el("p", "muted", bits.join(" · ")))
    if (proc.trigger) card.append(el("p", "", `Source: ${proc.trigger}`))
    card.append(el("p", "faint", proc.note))
    if (proc.editable) card.append(procEditor(proc.name, proc.sourceType, proc.trigger || "", proc.note, s.procTypes))
    wrap.append(card)
  }
  const total = viewingSession ? s.logProcs.length : s.meter.procs.length
  if (total > rows.length) wrap.append(el("p", "faint", `Showing ${rows.length} of ${total}, largest first.`))
  return wrap
}

function procEditor(name: string, source: string, trigger: string, note: string, types: string[]): HTMLElement {
  const form = el("div", "stack")
  const type = document.createElement("select")
  for (const kind of types) {
    const option = document.createElement("option")
    option.value = kind
    option.textContent = kind
    if (kind === source) option.selected = true
    type.append(option)
  }
  const trig = document.createElement("input")
  trig.value = trigger
  trig.placeholder = "Trigger, if you know it"
  const text = document.createElement("textarea")
  text.value = note
  const save = button("Save this proc", () => {
    send({ type: "set-proc", name, sourceType: type.value, trigger: trig.value, note: text.value })
  }, "primary")
  form.append(type, trig, text, save)
  return form
}

function leveling(s: Snapshot): HTMLElement {
  const wrap = el("div", "stack")
  wrap.append(el("p", "faint", s.leveling.credit))
  const how = el("details", "how")
  how.append(el("summary", "", "Ranks, durations, and known gaps"))
  how.append(el("p", "", s.leveling.rankNote))
  for (const gap of s.leveling.gaps) how.append(el("p", "faint", gap))
  wrap.append(how)
  if (s.leveling.missing.length) {
    wrap.append(note(`${s.leveling.missing.join(", ")} ${s.leveling.missing.length === 1 ? "is" : "are"} not in the spell file.`))
  }
  if (s.leveling.emptyBuffs) {
    wrap.append(note("These classes have no stacking buffs to recommend. Berserker, Monk, Rogue, and Warrior use skills, disciplines, and poisons. A melee-only trio leaves the buff columns empty on purpose."))
  }
  const controls = el("div", "row")
  controls.append(button(s.loadoutMode === "single" ? "One character" : "Use one character", () => send({ type: "set-mode", mode: "single" }), s.loadoutMode === "single" ? "primary" : "ghost"))
  controls.append(button("Three characters", () => send({ type: "set-mode", mode: "group", recipient: s.groupRecipient }), s.loadoutMode === "group" ? "primary" : "ghost"))
  controls.append(el("span", "muted", `Showing level ${s.levelUsed}${s.level ? "" : " (level not in the log yet, using the cap)"}`))
  wrap.append(controls)
  if (s.whoClasses.length) wrap.append(el("p", "muted", `Last who line: ${s.whoClasses.join("/")}`))
  const load = s.leveling.loadout
  const cols = el("div", "load-cols")
  cols.append(buffCard("Quick buff", load.recommended))
  cols.append(buffCard("Stacking unknown", load.stackingUnknown))
  cols.append(buffCard("Short, heals, pets", [...load.shortDuration, ...load.healOverTime, ...load.petBuffs]))
  wrap.append(cols)
  if (load.overwritten.length) {
    wrap.append(el("p", "faint", load.overwritten.map((row) => `${row.name} gives way to ${row.conflictsWith}`).join(" · ")))
  }
  for (const klass of s.leveling.melee) wrap.append(meleeCard(klass))
  const search = document.createElement("input")
  search.id = "spell-search"
  search.placeholder = "Find a spell"
  search.value = query
  search.addEventListener("input", () => {
    query = search.value
    render()
  })
  wrap.append(search)
  const needle = query.trim().toLowerCase()
  const spells = [...s.leveling.current, ...s.leveling.upcoming].filter((spell) => !needle || `${spell.name} ${spell.className} ${spell.type}`.toLowerCase().includes(needle))
  const list = el("section", "card")
  list.append(el("p", "kicker", "Spells"))
  if (!spells.length) list.append(el("p", "muted", "No spells match."))
  for (const spell of spells.slice(0, 80)) {
    const row = el("div", "spell")
    const head = el("div", "spread")
    head.append(el("b", "", spell.rankLabel || spell.name))
    head.append(el("span", "muted", `${spell.className} ${spell.level}${spell.level > s.levelUsed ? " · upcoming" : ""}`))
    row.append(head)
    const bits = [spell.type, spell.scribed == null ? "" : spell.scribed ? "In the spellbook" : "Not in the spellbook", spell.higher, spell.usableFrom || ""].filter(Boolean)
    if (bits.length) row.append(el("p", "faint", bits.join(" · ")))
    if (spell.durationDetail) row.append(el("p", "faint", spell.durationDetail))
    list.append(row)
  }
  if (spells.length > 80) list.append(el("p", "faint", `Showing 80 of ${spells.length}. Narrow the search to see the rest.`))
  wrap.append(list)
  return wrap
}

function meleeCard(klass: Snapshot["leveling"]["melee"][number]): HTMLElement {
  const card = el("section", "card")
  card.append(el("p", "kicker", `${klass.className} skills`))
  card.append(el("p", "", klass.note || "This class has no spell list."))
  if (klass.discsUnverified) {
    card.append(el("p", "faint", "Berserker, Monk, and Warrior disciplines are unverified as live on Legends. The wiki says only Rogue poison discs are. Durations here are not timed from the log."))
  }
  if (klass.stances.length) card.append(el("p", "muted", `Stances and invocations: ${klass.stances.join(", ")}`))
  const list = el("div", "stack")
  for (const skill of klass.skills.slice(0, 12)) list.append(el("p", "faint", `${skill.name} · ${skill.level} · ${skill.group}`))
  if (klass.skills.length > 12) list.append(el("p", "faint", `${klass.skills.length - 12} more skills at this level.`))
  for (const disc of klass.disciplines) {
    list.append(el("p", "", `${disc.name} · discipline · level ${disc.level}${disc.duration ? ` · ${disc.duration}` : ""}`))
  }
  for (const poison of klass.poisons) {
    const strike = poison.strikes ? ` · strike ${poison.strikes}` : ""
    list.append(el("p", "", `${poison.name} · poison · level ${poison.level}${strike}`))
  }
  if (!klass.skills.length && !klass.disciplines.length && !klass.poisons.length) {
    list.append(el("p", "muted", "Nothing for this class is listed at the current level."))
  }
  card.append(list)
  return card
}

function buffCard(title: string, rows: Snapshot["leveling"]["loadout"]["recommended"]): HTMLElement {
  const card = el("section", "card")
  card.append(el("p", "kicker", title))
  if (!rows.length) card.append(el("p", "muted", "None in this set."))
  for (const buff of rows) {
    const row = el("div", "spell")
    row.append(el("b", "", buff.yourRankLabel || buff.name))
    const bits = [`${buff.class} ${buff.level}`, buff.duration]
    if (buff.stacking_groups.length) bits.push(buff.stacking_groups.join(", "))
    else bits.push("stacking unknown")
    if (buff.higherRanks.length) bits.push(`ranks continue to ${buff.higherRanks[buff.higherRanks.length - 1]}`)
    row.append(el("p", "faint", bits.join(" · ")))
    if (buff.durationInfo?.detail) row.append(el("p", "faint", buff.durationInfo.detail))
    card.append(row)
  }
  return card
}

function epics(s: Snapshot): HTMLElement {
  const wrap = el("div", "stack")
  wrap.append(el("p", "faint", s.epics.credit))
  if (s.inventoryPrompt) wrap.append(note(s.inventoryPrompt, "warn"))
  else wrap.append(el("p", "muted", `${s.inventoryCount} items from ${fileBase(s.inventoryPath)}. Worn slots, bag augments, bank, shared bank, personal depot, hoard, equipment, and augmentation rows are included. Empty slots are not.`))
  if (!s.epics.classes.length) wrap.append(el("p", "", "Choose three classes in Settings to see their epic steps."))
  if (s.epics.note) wrap.append(note(s.epics.note))
  for (const guide of s.epics.classes) {
    const card = el("article", "card")
    const head = el("div", "spread")
    head.append(el("h2", "", `${guide.className} · ${guide.epicName}`))
    head.append(button("Refresh from the wiki", () => send({ type: "refresh-epic", className: guide.className }), "ghost"))
    card.append(head)
    card.append(el("p", "muted", `Reward: ${guide.reward}${guide.unverified ? ` · ${guide.unverified} unverified steps` : ""}`))
    for (const step of guide.steps) {
      const block = el("div", "step")
      const title = el("h3", "", `${step.n}. ${step.title}`)
      block.append(title)
      const tags = el("p", "")
      tags.append(tag(step.verified ? "Verified" : "Unverified", step.verified ? "good" : "warn"))
      if (step.done) tags.append(tag("Marked done", "good"))
      if (step.ready && !step.done) tags.append(tag("All items in hand", "good"))
      block.append(tags)
      if (step.zone || step.npc) block.append(el("p", "muted", [step.zone, step.npc].filter(Boolean).join(" · ")))
      block.append(el("p", "", step.instructions))
      for (const item of step.items) {
        const line = el("p", "item")
        line.append(el("b", "", `${item.have}/${item.need} ${item.name}`))
        line.append(document.createTextNode(` · ${item.match === "none" ? "not in the export" : item.match}`))
        if (item.places.length) line.append(el("span", "faint", ` · ${item.places.join("; ")}`))
        if (item.how) line.append(el("span", "faint", ` · ${item.how}`))
        block.append(line)
      }
      if (step.logHits.length) block.append(el("p", "faint", `Possible log hint, not confirmed: ${step.logHits.join("; ")}`))
      const done = button(step.done ? "Mark not done" : "Mark done", () => send({ type: "toggle-epic", className: guide.className, step: step.n, done: !step.done }), "ghost")
      block.append(done)
      card.append(block)
    }
    wrap.append(card)
  }
  return wrap
}

function loot(s: Snapshot): HTMLElement {
  if (!s.logPath) return emptyLog(s)
  const wrap = el("div", "stack")
  wrap.append(el("p", "", `Coin on corpses: ${s.coin}`))
  if (!s.loot.length) wrap.append(el("p", "muted", "No loot lines in this log yet. Lorekeeper keeps drops, sales, depot moves, and collection turn-ins."))
  const rows = s.loot.map((row) => [`${row.count} ${row.item}`, row.disposition, row.from, row.t ? new Date(row.t).toISOString().slice(11, 19) : ""])
  wrap.append(tableCard("Loot", ["Item", "Where it went", "From", "Time"], rows))
  return wrap
}

function patches(s: Snapshot): HTMLElement {
  const wrap = el("div", "stack")
  const head = el("div", "spread")
  head.append(el("div", ""))
  head.append(button(s.patches.loading ? "Checking…" : "Check for notes", () => send({ type: "refresh-patches" }), "primary"))
  wrap.append(head)
  wrap.append(el("p", "faint", s.patches.timeNote))
  wrap.append(el("p", "faint", s.patches.credit))
  if (s.patches.error) wrap.append(note(s.patches.error, "warn"))
  if (s.patches.loading && !s.patches.cards.length) wrap.append(el("p", "", "Checking the official patch list…"))
  if (!s.patches.cards.length && !s.patches.loading) wrap.append(el("p", "", "No notes are saved on this computer yet. Check again when everquestlegends.com can be reached. Full note text is never stored."))
  const anyNew = s.patches.cards.some((card) => card.isNew)
  if (anyNew) wrap.append(button("Mark these as seen", () => send({ type: "seen-patches" }), "ghost"))
  for (const card of s.patches.cards) {
    const block = el("article", "patch")
    const title = el("h3", "", card.title)
    block.append(title)
    const tags = el("p", "")
    tags.append(tag(card.kind, card.kind === "hotfix" ? "warn" : "good"))
    if (card.isNew) tags.append(tag("New since last look", "warn"))
    if (card.partial) tags.append(tag("Partial parse", ""))
    tags.append(el("span", "muted", [card.date, card.source === "wiki" ? "wiki fallback" : "official"].filter(Boolean).join(" · ")))
    block.append(tags)
    block.append(el("p", "", card.excerpt))
    block.append(button("Open on site", () => send({ type: "open-external", url: card.url }), "ghost"))
    wrap.append(block)
  }
  return wrap
}

function settings(s: Snapshot): HTMLElement {
  const wrap = el("div", "grid-2")
  const log = el("section", "card stack")
  log.append(el("p", "kicker", "Log"))
  log.append(el("p", "", s.logPath || "No log selected."))
  log.append(el("p", "faint", `Folder: ${s.logDir}`))
  log.append(el("p", "faint", `The usual Windows folder is ${DEFAULT_LOG_DIR}`))
  const buttons = el("div", "row")
  buttons.append(button("Choose log folder", () => send({ type: "pick-dir" }), "primary"))
  buttons.append(button("Choose a log file", () => send({ type: "pick-log" }), "ghost"))
  const follow = button(s.followNewest ? "Following the newest log" : "Follow the newest log", () => send({ type: "follow-newest", on: !s.followNewest }), "ghost")
  buttons.append(follow)
  log.append(buttons)
  for (const file of s.logs.slice(0, 8)) {
    const b = button(`${file.character} · ${file.server}`, () => send({ type: "select-log", path: file.path }), "ghost")
    log.append(b)
  }
  const play = el("section", "card stack")
  play.append(el("p", "kicker", "Character"))
  play.append(el("p", "faint", "Three classes. The default is Shadow Knight, Necromancer, and Shaman. All 16 classes are in the spell file. Berserker, Monk, Rogue, and Warrior show skills and disciplines instead of spells."))
  const picks = el("div", "row")
  s.classes.forEach((name, index) => {
    const select = document.createElement("select")
    select.className = "class"
    select.id = `class-${index}`
    for (const klass of CLASSES) {
      const option = document.createElement("option")
      option.value = klass.name
      option.textContent = klass.name
      if (klass.name === name) option.selected = true
      select.append(option)
    }
    select.addEventListener("change", () => {
      const values = [0, 1, 2].map((i) => (document.getElementById(`class-${i}`) as HTMLSelectElement).value)
      send({ type: "set-classes", classes: values })
    })
    picks.append(select)
  })
  play.append(picks)
  const level = document.createElement("input")
  level.type = "number"
  level.min = "1"
  level.max = "55"
  level.placeholder = "Level override"
  level.value = s.level ? String(s.levelUsed) : ""
  level.addEventListener("change", () => send({ type: "set-level", level: level.value ? Number(level.value) : null }))
  play.append(level)
  const scribed = document.createElement("select")
  for (const [value, label] of [
    ["unknown", "Scribed spells after Reincarnation: unknown"],
    ["kept", "Assume scribed spells are kept"],
    ["rescribed", "Assume scribed spells must be relearned"]
  ] as const) {
    const option = document.createElement("option")
    option.value = value
    option.textContent = label
    if (value === s.keepScribed) option.selected = true
    scribed.append(option)
  }
  scribed.addEventListener("change", () => send({ type: "set-scribed", value: scribed.value as Snapshot["keepScribed"] }))
  play.append(scribed)
  play.append(el("p", "faint", s.spellbooks.length ? `Spellbook files: ${s.spellbooks.join(", ")}` : "No spellbook export found. A file named Char_server-CLASS-Spellbook.txt is read when it is there."))
  const warn = document.createElement("input")
  warn.type = "number"
  warn.min = "5"
  warn.max = "120"
  warn.value = String(s.buffWarnSec)
  warn.addEventListener("change", () => send({ type: "set-warn", seconds: Number(warn.value) }))
  play.append(el("p", "muted", "Seconds of warning before a buff timer ends"))
  play.append(warn)
  wrap.append(log, play)
  return wrap
}

function emptyLog(s: Snapshot): HTMLElement {
  const card = el("section", "card stack")
  card.append(el("p", "kicker", "Choose a log"))
  card.append(el("p", "", "Lorekeeper tails eqlog_Name_server.txt. It can follow whichever file in the folder was written last."))
  card.append(el("p", "faint", `On Windows the usual folder is ${DEFAULT_LOG_DIR}`))
  card.append(el("p", "faint", `Looking in ${s.logDir}`))
  const buttons = el("div", "row")
  buttons.append(button("Choose log folder", () => send({ type: "pick-dir" }), "primary"))
  buttons.append(button("Choose a log file", () => send({ type: "pick-log" }), "ghost"))
  card.append(buttons)
  return card
}

function tableCard(title: string, heads: string[], rows: string[][]): HTMLElement {
  const card = el("section", "card")
  card.append(el("p", "kicker", title))
  if (!rows.length) {
    card.append(el("p", "muted", "Nothing in this view yet."))
    return card
  }
  const table = document.createElement("table")
  const head = document.createElement("tr")
  heads.forEach((label, i) => {
    const cell = document.createElement("th")
    cell.textContent = label
    if (i > 0 && heads.length > 2) cell.className = "num"
    head.append(cell)
  })
  table.append(head)
  for (const row of rows.slice(0, 16)) {
    const tr = document.createElement("tr")
    row.forEach((value, i) => {
      const cell = document.createElement("td")
      cell.textContent = value
      if (i > 0) cell.className = "num"
      tr.append(cell)
    })
    table.append(tr)
  }
  card.append(table)
  return card
}

function spark(points: { t: number; dps: number }[]): SVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg")
  svg.setAttribute("viewBox", "0 0 360 72")
  svg.setAttribute("class", "spark")
  if (points.length < 2) return svg
  const max = Math.max(1, ...points.map((p) => p.dps))
  const d = points.map((p, i) => {
    const x = (i / (points.length - 1)) * 360
    const y = 68 - (p.dps / max) * 60
    return `${i === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`
  }).join(" ")
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path")
  path.setAttribute("d", d)
  svg.append(path)
  return svg
}

function note(text: string, kind = ""): HTMLElement {
  return el("p", `banner ${kind}`, text)
}

function tag(text: string, kind: string): HTMLElement {
  return el("span", `tag ${kind}`, text)
}

function button(text: string, onClick: () => void, kind = ""): HTMLButtonElement {
  const node = el("button", kind === "primary" ? "btn primary" : kind === "ghost" ? "ghost" : "btn", text) as HTMLButtonElement
  node.type = "button"
  node.addEventListener("click", onClick)
  return node
}

function el(tagName: string, className?: string, text?: string): HTMLElement {
  const node = document.createElement(tagName)
  if (className) node.className = className
  if (text) node.textContent = text
  return node
}

function labelName(name: string | null): string {
  if (!name) return ""
  return name.replace(/(^|\s)\S/g, (part) => part.toUpperCase())
}

function fileBase(file: string | null): string {
  if (!file) return "the export"
  const parts = file.split(/[/\\]/)
  return parts[parts.length - 1] || file
}

function dps(n: number): string {
  if (!Number.isFinite(n)) return "0"
  if (n >= 100) return formatNumber(n)
  return n.toFixed(1)
}

function send(cmd: Command) {
  void api?.command(cmd)
}

declare global {
  interface Window {
    lorekeeper?: {
      command: (message: Command) => Promise<Snapshot>
      onSnapshot: (cb: (snapshot: Snapshot) => void) => void
    }
    __showTab?: (tab: string) => void
    __summary?: () => unknown
  }
}
