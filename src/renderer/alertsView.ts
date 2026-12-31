import {
  COMMON_LINES,
  SOUND_LIST,
  fillTemplate,
  ruleBlurb,
  type AlertPlay,
  type AlertRule,
  type AlertSoundId,
  type AlertTrigger,
  type CommonCode
} from "../shared/alerts"
import { DEBUFF_SCOPES, type DebuffScope } from "../shared/debuffs"
import { pendingAlertPlays } from "../shared/alertQueue"
import { clampPitch, clampSpeechRate, resolveVoice, speechPlan, type SpeechPrefs } from "../shared/speech"
import type { Command, Snapshot } from "../shared/view"

const ui = {
  editor: null as AlertRule | null,
  importText: "",
  setupText: "",
  shareId: null as string | null,
  heard: -1,
  seenDraft: null as string | null,
  formError: "",
  speechNote: ""
}

const SOUND_URL: Record<AlertSoundId, string> = {
  chime: "sounds/chime.wav",
  bell: "sounds/bell.wav",
  alarm: "sounds/alarm.wav",
  click: "sounds/click.wav"
}

export function noteAlertDraft(snap: Snapshot): boolean {
  const id = snap.alertDraft?.id ?? null
  if (!id || id === ui.seenDraft) return false
  ui.seenDraft = id
  ui.editor = snap.alertDraft
  ui.formError = ""
  ui.shareId = null
  return true
}

export function playPending(snap: Pick<Snapshot, "alertTick" | "alertQueue" | "speech">) {
  const queue = snap.alertQueue?.length ? snap.alertQueue : snap.alertTick ? [snap.alertTick] : []
  if (ui.heard < 0) {
    ui.heard = queue.length ? queue[queue.length - 1].id : 0
    return
  }
  const next = pendingAlertPlays(ui.heard, queue)
  if (next.heard === ui.heard) return
  ui.heard = next.heard
  for (const play of next.plays) perform(play, snap.speech)
}

let onVoices: (() => void) | null = null
let voicesHooked = false
let voiceCatalogReady = false

export function editorScrollTop(current: number, editorTopInView: number, pad = 12): number {
  return Math.max(0, Math.round(current + editorTopInView - pad))
}

export function watchVoices(refresh?: () => void) {
  if (refresh) onVoices = refresh
  const synth = window.speechSynthesis
  if (!synth || voicesHooked) return
  voicesHooked = true
  const note = () => {
    if (voiceNames().length > 0) voiceCatalogReady = true
    flushSpeech()
    onVoices?.()
  }
  synth.addEventListener("voiceschanged", note)
  if (voiceNames().length > 0) voiceCatalogReady = true
  else window.setTimeout(() => {
    voiceCatalogReady = true
    flushSpeech()
    onVoices?.()
  }, 600)
}

function voiceNames(): string[] {
  const synth = window.speechSynthesis
  if (!synth) return []
  return synth.getVoices().map((voice) => voice.name).filter((name) => name.length > 0)
}

export function setAlertImportText(text: string) {
  ui.importText = text
}

export function setSetupImportText(text: string) {
  ui.setupText = text
}

export function mountAlerts(s: Snapshot, send: (cmd: Command) => void, onVoicesChanged?: () => void): HTMLElement {
  watchVoices(onVoicesChanged)
  const page = el("div", "stack alerts")
  if (s.alertPreview && !s.alertPreview.ok) page.append(banner(s.alertPreview.error, "bad"))
  if (s.alertPreview && s.alertPreview.ok) page.append(rulePreview(s, send))
  page.append(intro(s, send))
  if (ui.editor && !s.alertRules.some((rule) => rule.id === ui.editor?.id)) page.append(editorCard(s, send))
  if (!s.alertRules.length) {
    page.append(el("p", "muted", "No alerts yet. Add the starter set, or create one from a log line."))
  }
  for (const rule of s.alertRules) {
    page.append(ruleRow(rule, s, send))
    if (ui.editor?.id === rule.id) page.append(editorCard(s, send))
  }
  page.append(shareBox(s, send))
  return page
}

export function mountShareSetup(s: Snapshot, send: (cmd: Command) => void): HTMLElement {
  const card = el("section", "card stack")
  card.append(el("p", "kicker", "Share setup"))
  card.append(el("h2", "", "Take this computer's choices with you"))
  card.append(
    el(
      "p",
      "",
      "The string carries alerts, volumes, overlay look, theme, and view choices. It leaves out log paths, window positions, and progress. Import shows a preview, then adds rules without removing any."
    )
  )
  card.append(el("p", "faint", setupSummary(s)))
  const look = el("div", "alert-grid")
  look.append(slider("Shared look opacity", Math.round(s.overlayLook.opacity * 100), 35, 100, (value) => {
    send({ type: "set-overlay-look", look: { opacity: value / 100, compact: s.overlayLook.compact } })
  }))
  const compact = el("label", "checks")
  const box = document.createElement("input")
  box.type = "checkbox"
  box.checked = s.overlayLook.compact
  box.addEventListener("change", () => send({ type: "set-overlay-look", look: { opacity: s.overlayLook.opacity, compact: box.checked } }))
  compact.append(box, document.createTextNode(" Compact overlay"))
  look.append(compact)
  card.append(look)
  card.append(el("p", "faint", "Shared look opacity and compact travel in the setup string. Window opacity is the Overlay opacity slider on the Overlays card."))
  const out = document.createElement("textarea")
  out.className = "share-box"
  out.readOnly = true
  out.rows = 3
  out.value = s.setupShare
  out.id = "setup-share"
  out.setAttribute("aria-label", "Setup share string")
  card.append(out)
  card.append(button("Select setup string", () => out.select(), "ghost"))
  const incoming = document.createElement("textarea")
  incoming.className = "share-box"
  incoming.rows = 3
  incoming.placeholder = "Paste a setup string"
  incoming.value = ui.setupText
  incoming.id = "setup-import"
  incoming.addEventListener("input", () => {
    ui.setupText = incoming.value
  })
  card.append(incoming)
  const row = el("div", "row")
  row.append(button("Preview setup", () => send({ type: "preview-setup-import", text: ui.setupText }), "primary"))
  row.append(button("Clear", () => {
    ui.setupText = ""
    send({ type: "preview-setup-import", text: "" })
  }, "ghost"))
  card.append(row)
  if (s.setupPreview && !s.setupPreview.ok) card.append(banner(s.setupPreview.error, "bad"))
  if (s.setupPreview && s.setupPreview.ok) card.append(setupPreview(s.setupPreview, send))
  return card
}

function intro(s: Snapshot, send: (cmd: Command) => void): HTMLElement {
  const card = el("section", "card stack")
  const head = el("div", "spread")
  const titles = el("div", "")
  titles.append(el("p", "kicker", "Alerts"))
  titles.append(el("h2", "", "Sounds and speech"))
  head.append(titles)
  const actions = el("div", "row")
  actions.append(button("New alert", () => openEditor(blankish()), "primary"))
  actions.append(button("Add missing starters", () => send({ type: "restore-starter-alerts" }), "ghost"))
  head.id = "alert-head"
  head.append(actions)
  card.append(head)
  card.append(el("p", "", "Each rule listens to the log. Charm break, death, mez broke, mez wearing off, and mob about to respawn start on. The rest stay quiet until you enable them. A cooldown stops one rule from talking over every line."))
  card.append(slider("Master volume", s.alertVolume, 0, 100, (value) => send({ type: "set-alert-volume", volume: value })))
  card.append(speechPicker(s, send))
  card.append(el("p", "faint", "The four tones were synthesized for Lorekeeper. Speech uses a voice installed on this computer. Preview plays a sample and ignores the cooldown."))
  return card
}

function speechPicker(s: Snapshot, send: (cmd: Command) => void): HTMLElement {
  const grid = el("div", "speech-grid")
  const names = voiceNames()
  const saved = resolveVoice(null, s.speech.voice, names, voiceCatalogReady || names.length > 0)
  grid.append(field("Default voice", voiceSelect("alert-voice", s.speech.voice, names, (voice) => {
    send({ type: "set-speech", voice, rate: s.speech.rate, pitch: s.speech.pitch })
  })))
  grid.append(speechSlider("Default rate", "alert-rate", s.speech.rate, (rate) => {
    send({ type: "set-speech", voice: s.speech.voice, rate, pitch: s.speech.pitch })
  }))
  grid.append(speechSlider("Pitch", "alert-pitch", s.speech.pitch, (pitch) => {
    send({ type: "set-speech", voice: s.speech.voice, rate: s.speech.rate, pitch })
  }))
  const preview = button("Preview", () => {
    perform({
      ruleId: "preview",
      name: "Preview",
      action: "speech",
      sound: "chime",
      speech: "Lorekeeper. Charm broke.",
      volume: Math.max(0, Math.min(1, s.alertVolume / 100)),
      voice: null,
      rate: null
    }, s.speech)
  }, "ghost")
  preview.id = "alert-preview"
  grid.append(preview)
  const wrap = el("div", "stack")
  wrap.append(grid)
  if (ui.speechNote) {
    const note = el("p", "banner warn", ui.speechNote)
    note.id = "speech-note"
    wrap.append(note)
  } else if (voiceCatalogReady && names.length === 0) {
    wrap.append(el("p", "faint", "No speech voices are installed on this computer."))
  }
  if (saved.missing && s.speech.voice) {
    const extra = names.length === 0 ? " No speech voices are installed." : " Lorekeeper is using the system voice."
    wrap.append(el("p", "faint", `${s.speech.voice} is not installed on this computer.${extra}`))
  }
  return wrap
}

function voiceSelect(id: string, value: string, names: string[], onChange: (voice: string) => void, blank = "System default"): HTMLSelectElement {
  const select = document.createElement("select")
  select.id = id
  const options = [""]
  for (const name of names) if (!options.includes(name)) options.push(name)
  if (value && !options.includes(value)) options.push(value)
  for (const name of options) {
    const option = document.createElement("option")
    option.value = name
    option.textContent = name || blank
    if (name === value) option.selected = true
    select.append(option)
  }
  select.addEventListener("change", () => onChange(select.value))
  return select
}

function speechSlider(label: string, id: string, value: number, onChange: (value: number) => void): HTMLElement {
  return field(label, rangeInput(id, value, onChange, 0.5, 2, false, 0.1, (n) => `${n.toFixed(1)}×`))
}

function ruleRow(rule: AlertRule, s: Snapshot, send: (cmd: Command) => void): HTMLElement {
  const card = el("article", "card alert-row")
  card.dataset.off = rule.enabled ? "false" : "true"
  const toggle = el("label", "checks")
  const box = document.createElement("input")
  box.type = "checkbox"
  box.checked = rule.enabled
  box.setAttribute("aria-label", `${rule.name} enabled`)
  box.addEventListener("change", () => send({ type: "toggle-alert", id: rule.id, enabled: box.checked }))
  toggle.append(box)
  const name = el("div", "")
  name.append(el("b", "", rule.name))
  name.append(el("p", "faint", ruleBlurb(rule)))
  if (rule.voice && resolveVoice(rule.voice, "", voiceNames(), voiceCatalogReady || voiceNames().length > 0).missing) {
    name.append(el("p", "faint", `${rule.voice} is not installed. This rule uses the system voice.`))
  }
  const buttons = el("div", "row")
  buttons.append(button("Test", () => perform(playOf(rule, s.alertVolume), s.speech), "ghost"))
  buttons.append(button("Share", () => {
    ui.shareId = ui.shareId === rule.id ? null : rule.id
    renderSoon()
  }, "ghost"))
  buttons.append(button("Edit", () => openEditor(rule), "ghost"))
  buttons.append(button("Remove", () => {
    if (ui.editor?.id === rule.id) ui.editor = null
    send({ type: "delete-alert", id: rule.id })
  }, "ghost"))
  card.append(toggle, name, buttons)
  if (ui.shareId === rule.id) {
    const share = document.createElement("textarea")
    share.className = "share-box alert-share"
    share.readOnly = true
    share.rows = 2
    share.value = s.alertShares[rule.id] || ""
    share.addEventListener("focus", () => share.select())
    card.append(share)
  }
  return card
}

function editorCard(s: Snapshot, send: (cmd: Command) => void): HTMLElement {
  const draft = ui.editor
  if (!draft) return el("div", "")
  const card = el("section", "card stack")
  card.id = "alert-editor"
  card.append(el("p", "kicker", s.alertRules.some((rule) => rule.id === draft.id) ? "Edit alert" : "New alert"))
  card.append(field("Name", textInput("alert-name", draft.name, (value) => patch({ name: value }))))
  const enabled = el("label", "checks")
  const on = document.createElement("input")
  on.type = "checkbox"
  on.checked = draft.enabled
  on.addEventListener("change", () => patch({ enabled: on.checked }))
  enabled.append(on, document.createTextNode(" Enabled"))
  card.append(enabled)
  card.append(field("When", triggerSelect(draft)))
  card.append(triggerFields(draft, s))
  card.append(field("Do this", actionSelect(draft)))
  const grid = el("div", "alert-grid")
  grid.append(field("Sound", soundSelect(draft)))
  grid.append(field("Rule volume", rangeInput("alert-volume", draft.volume, (value) => patch({ volume: value }), 0, 100, true)))
  card.append(grid)
  card.append(field("Say", textInput("alert-speech", draft.speech, (value) => patch({ speech: value }))))
  card.append(ruleVoiceFields(draft))
  card.append(el("p", "faint", "Placeholders: {1}, {spell}, {from}, {message}, {victim}, {killer}, {pet}, and {0} for the whole line. A named group such as (?<spell>…) fills {spell}."))
  card.append(field("Cooldown seconds", numberInput("alert-cooldown", draft.cooldownSec, 0, 600, (value) => patch({ cooldownSec: value }))))
  if (ui.formError) card.append(banner(ui.formError, "bad"))
  const row = el("div", "row")
  row.append(button("Test", () => perform(playOf(draft, s.alertVolume), s.speech), "ghost"))
  row.append(button("Save alert", () => save(draft, send), "primary"))
  row.append(button("Cancel", () => {
    ui.editor = null
    ui.formError = ""
    if (s.alertDraft?.id === draft.id) send({ type: "clear-alert-draft" })
    else renderSoon()
  }, "ghost"))
  card.append(row)
  return card
}

function triggerFields(draft: AlertRule, s: Snapshot): HTMLElement {
  const trigger = draft.trigger
  if (trigger.type === "buffFaded") {
    const wrap = field("Buff", textInput("alert-buff", trigger.spell, (value) => patch({ trigger: { type: "buffFaded", spell: value } })))
    const input = wrap.querySelector("input")
    if (input) {
      input.setAttribute("list", "alert-buffs")
      input.placeholder = "Any known buff"
    }
    const list = document.createElement("datalist")
    list.id = "alert-buffs"
    for (const name of s.alertBuffs) {
      const option = document.createElement("option")
      option.value = name
      list.append(option)
    }
    wrap.append(list)
    wrap.append(el("p", "faint", "Leave this blank to match any buff fade Lorekeeper knows, including a custom fade line."))
    return wrap
  }
  if (trigger.type === "common") {
    const select = document.createElement("select")
    select.id = "alert-common"
    for (const line of COMMON_LINES) {
      const option = document.createElement("option")
      option.value = line.code
      option.textContent = line.label
      if (line.code === trigger.code) option.selected = true
      select.append(option)
    }
    select.addEventListener("change", () => patch({ trigger: { type: "common", code: select.value as CommonCode } }))
    const wrap = field("Line", select)
    const example = COMMON_LINES.find((line) => line.code === trigger.code)
    if (example) wrap.append(el("p", "faint", `Example: ${example.example}`))
    return wrap
  }
  if (trigger.type === "regex") {
    const area = document.createElement("textarea")
    area.id = "alert-pattern"
    area.className = "share-box"
    area.rows = 2
    area.placeholder = "Your (?<spell>.+?) spell has worn off\\."
    area.value = trigger.pattern
    area.addEventListener("input", () => patch({ trigger: { type: "regex", pattern: area.value } }, false))
    const wrap = field("Pattern", area)
    wrap.append(el("p", "faint", "The pattern is matched against the log line, without the timestamp. Create alert from this line escapes the text and turns numbers into capture groups."))
    return wrap
  }
  if (trigger.type === "debuffBreak" || trigger.type === "debuffWarn") {
    const type = trigger.type
    const select = document.createElement("select")
    select.id = "alert-debuff-scope"
    for (const scope of DEBUFF_SCOPES) {
      const option = document.createElement("option")
      option.value = scope.id
      option.textContent = scope.label
      if (scope.id === trigger.scope) option.selected = true
      select.append(option)
    }
    select.addEventListener("change", () => patch({ trigger: { type, scope: select.value as DebuffScope } }))
    const wrap = field("Debuff", select)
    wrap.append(el("p", "faint", triggerHelp(trigger)))
    return wrap
  }
  return el("p", "faint", triggerHelp(trigger))
}

function shareBox(s: Snapshot, send: (cmd: Command) => void): HTMLElement {
  const details = document.createElement("details")
  details.className = "card"
  const summary = document.createElement("summary")
  summary.textContent = "Share or import the whole set"
  details.append(summary)
  const body = el("div", "stack")
  body.append(el("p", "faint", "One string for every rule. Paste it in guild chat. Import previews the rules it will add, and it never replaces or deletes."))
  const out = document.createElement("textarea")
  out.className = "share-box"
  out.readOnly = true
  out.rows = 3
  out.id = "alert-set-share"
  out.value = s.setShare
  body.append(out)
  body.append(button("Select set string", () => out.select(), "ghost"))
  const incoming = document.createElement("textarea")
  incoming.className = "share-box"
  incoming.rows = 3
  incoming.id = "alert-import"
  incoming.placeholder = "Paste a rule string"
  incoming.value = ui.importText
  incoming.addEventListener("input", () => {
    ui.importText = incoming.value
  })
  body.append(incoming)
  const row = el("div", "row")
  row.append(button("Preview import", () => send({ type: "preview-alert-import", text: ui.importText }), "primary"))
  body.append(row)
  details.append(body)
  return details
}

function rulePreview(s: Snapshot, send: (cmd: Command) => void): HTMLElement {
  const preview = s.alertPreview
  if (!preview || !preview.ok) return el("div", "")
  const card = el("section", "card stack")
  card.id = "alert-import-preview"
  card.append(el("p", "kicker", "Import preview"))
  card.append(el("p", "", "These rules will be added. Rules you already have stay as they are. Nothing is removed."))
  if (!preview.add.length) card.append(el("p", "muted", "Nothing new to add."))
  for (const row of preview.add) {
    const item = el("p", "preview-add")
    item.append(el("b", "", row.name), el("span", "muted", ` — ${row.detail}`))
    card.append(item)
  }
  if (preview.skip.length) card.append(el("p", "faint", `Left as they are: ${preview.skip.map((row) => row.name).join(", ")}.`))
  const actions = el("div", "row")
  if (preview.add.length) actions.append(button("Add these rules", () => send({ type: "import-alerts", text: preview.source }), "primary"))
  actions.append(button("Cancel", () => send({ type: "preview-alert-import", text: "" }), "ghost"))
  card.append(actions)
  return card
}

function setupPreview(preview: Extract<Snapshot["setupPreview"], { ok: true }>, send: (cmd: Command) => void): HTMLElement {
  const card = el("div", "stack")
  card.id = "setup-import-preview"
  card.append(el("p", "kicker", "Setup preview"))
  for (const line of preview.changes) card.append(el("p", "", line))
  if (preview.add.length) {
    card.append(el("p", "", "Alerts to add:"))
    for (const row of preview.add) card.append(el("p", "preview-add", `${row.name} — ${row.detail}`))
  } else card.append(el("p", "muted", "No new alerts."))
  if (preview.skip.length) card.append(el("p", "faint", `Alerts left as they are: ${preview.skip.map((row) => row.name).join(", ")}.`))
  if (preview.ignored.length) card.append(el("p", "faint", `Left out: ${preview.ignored.join(", ")}. Those stay on this computer.`))
  card.append(el("p", "faint", "Nothing is deleted."))
  const row = el("div", "row")
  row.append(button("Apply this setup", () => send({ type: "import-setup", text: preview.source }), "primary"))
  row.append(button("Cancel", () => send({ type: "preview-setup-import", text: "" }), "ghost"))
  card.append(row)
  return card
}

function save(draft: AlertRule, send: (cmd: Command) => void) {
  const name = draft.name.trim()
  if (!name) {
    ui.formError = "Give the alert a name."
    renderSoon()
    return
  }
  if (draft.trigger.type === "regex" && !draft.trigger.pattern.trim()) {
    ui.formError = "That line is empty. Use a log line with some text."
    renderSoon()
    return
  }
  if (draft.trigger.type === "regex" && !patternOk(draft.trigger.pattern)) {
    ui.formError = "That pattern is not a valid regular expression."
    renderSoon()
    return
  }
  ui.formError = ""
  ui.editor = null
  send({ type: "save-alert", rule: { ...draft, name } })
}

function openEditor(rule: AlertRule) {
  ui.editor = {
    ...rule,
    trigger: { ...rule.trigger }
  }
  ui.formError = ""
  renderSoon()
}

function patch(partial: Partial<AlertRule>, draw = false) {
  if (!ui.editor) return
  ui.editor = { ...ui.editor, ...partial }
  if (draw) renderSoon()
}

function playOf(rule: AlertRule, master: number): AlertPlay {
  const sample: Record<string, string> = {
    "0": "sample line",
    "1": "1",
    spell: sampleSpell(rule.trigger),
    target: "a goblin",
    kind: "Mez",
    seconds: "6",
    by: "Rahh",
    from: "Rahh",
    message: "incoming",
    victim: "Emperor Chottal",
    killer: "a goblin",
    pet: "a wolf",
    mob: "Emperor Chottal",
    zone: "The Ruins of Sebilis",
    time: "60 seconds"
  }
  return {
    ruleId: rule.id,
    name: rule.name,
    action: rule.action,
    sound: rule.sound,
    speech: fillTemplate(rule.speech, sample),
    volume: Math.max(0, Math.min(1, (rule.volume / 100) * (master / 100))),
    voice: rule.voice,
    rate: rule.rate
  }
}

function sampleSpell(trigger: AlertTrigger): string {
  if (trigger.type === "debuffBreak" || trigger.type === "debuffWarn") return "Mesmerize"
  return trigger.type === "buffFaded" && trigger.spell ? trigger.spell : "Spirit of the Wolf"
}

const waitingSpeech: { play: AlertPlay; speech: SpeechPrefs }[] = []

function flushSpeech() {
  const queued = waitingSpeech.splice(0)
  for (const item of queued) perform(item.play, item.speech, "speech")
}

function perform(play: AlertPlay, speech: SpeechPrefs, phase: "all" | "speech" = "all") {
  const volume = Math.max(0, Math.min(1, play.volume))
  if (phase === "all" && (play.action === "sound" || play.action === "both")) {
    const audio = new Audio(SOUND_URL[play.sound])
    audio.volume = volume
    void audio.play().catch(() => undefined)
  }
  if ((play.action === "speech" || play.action === "both") && play.speech) {
    const prefs = speech || { voice: "", rate: 1, pitch: 1 }
    const synth = "speechSynthesis" in window ? window.speechSynthesis : null
    const names = voiceNames()
    const plan = speechPlan(Boolean(synth), names.length, voiceCatalogReady)
    if (plan === "wait") {
      waitingSpeech.push({ play, speech: prefs })
      watchVoices()
      return
    }
    if (plan === "unavailable" || !synth) {
      ui.speechNote = "No speech voices are installed on this computer."
      renderIfOpen()
      return
    }
    if (ui.speechNote) {
      ui.speechNote = ""
      renderIfOpen()
    }
    const utter = new SpeechSynthesisUtterance(play.speech)
    utter.volume = volume
    utter.rate = clampSpeechRate(play.rate ?? prefs.rate)
    utter.pitch = clampPitch(prefs.pitch)
    const chosen = resolveVoice(play.voice, prefs.voice, names, true)
    if (chosen.voice) {
      const found = synth.getVoices().find((voice) => voice.name === chosen.voice)
      if (found) utter.voice = found
    }
    synth.speak(utter)
  }
}

function ruleVoiceFields(draft: AlertRule): HTMLElement {
  const grid = el("div", "alert-grid")
  const names = voiceNames()
  grid.append(field("Voice", voiceSelect("alert-rule-voice", draft.voice || "", names, (voice) => {
    patch({ voice: voice || null })
  }, "Use the default voice")))
  const rateWrap = el("div", "stack")
  const useDefault = el("label", "checks")
  const box = document.createElement("input")
  box.type = "checkbox"
  box.id = "alert-rate-default"
  box.checked = draft.rate == null
  box.addEventListener("change", () => {
    patch({ rate: box.checked ? null : clampSpeechRate(draft.rate ?? 1) }, true)
  })
  useDefault.append(box, document.createTextNode(" Use the default rate"))
  rateWrap.append(useDefault)
  if (draft.rate != null) {
    rateWrap.append(speechSlider("Rule rate", "alert-rule-rate", draft.rate, (rate) => patch({ rate })))
  }
  if (draft.voice && resolveVoice(draft.voice, "", names, voiceCatalogReady || names.length > 0).missing) {
    rateWrap.append(el("p", "faint", `${draft.voice} is not installed. This rule uses the system voice.`))
  }
  grid.append(rateWrap)
  return grid
}

function setupSummary(s: Snapshot): string {
  const history = s.history === "7d" ? "last 7 days" : s.history === "30d" ? "last 30 days" : s.history === "40mb" ? "last 40 MB" : "whole log"
  const look = `${Math.round(s.overlayLook.opacity * 100)}% opacity${s.overlayLook.compact ? ", compact" : ""}`
  const voice = s.speech.voice ? s.speech.voice : "system voice"
  return `Included now: ${s.theme} theme, master ${s.alertVolume}%, speech ${voice} at ${s.speech.rate}×, overlay ${look}, buff warning ${s.buffWarnSec}s, ${s.loadoutMode} leveling, ${history}, ${s.alertRules.length} alerts.`
}

function triggerHelp(trigger: AlertTrigger): string {
  switch (trigger.type) {
    case "charmBreak":
      return "Fires when a charm break event arrives. The event log emits that."
    case "namedSlain":
      return "Fires when a named mob or a raid target is slain. Trash in a raid zone does not."
    case "tell":
      return "Fires on an incoming tell. Pet attack lines are not tells."
    case "youDied":
      return "Fires on “You have been slain”. A kill you make does not."
    case "debuffBreak":
      return "Fires when a debuff you put on a mob ends before its time. Words you can use: {target}, {spell}, {kind}, {seconds} left, and {by} when the log names who woke it."
    case "debuffWarn":
      return `Fires once per landing, ${WARN_NOTE}. Words you can use: {target}, {spell}, {kind}, and {seconds}.`
    case "spawnSoon":
      return "Fires once per timer, at the warning time set on the Spawns tab. Words you can use: {mob}, {zone}, {time}, {seconds}, and {named} when the mob is a placeholder."
    default:
      return ""
  }
}

const WARN_NOTE = "at the buff warning time or in the last quarter of a short debuff"

function triggerSelect(draft: AlertRule): HTMLSelectElement {
  const select = document.createElement("select")
  select.id = "alert-trigger"
  const options: [AlertTrigger["type"], string][] = [
    ["charmBreak", "Charm break"],
    ["buffFaded", "Buff faded"],
    ["debuffBreak", "Debuff on a mob broke early"],
    ["debuffWarn", "Debuff on a mob is wearing off"],
    ["namedSlain", "Raid target or named slain"],
    ["spawnSoon", "Tracked mob about to respawn"],
    ["tell", "Tell received"],
    ["youDied", "You died"],
    ["common", "Low health or a common line"],
    ["regex", "Custom log line"]
  ]
  for (const [value, label] of options) {
    const option = document.createElement("option")
    option.value = value
    option.textContent = label
    if (value === draft.trigger.type) option.selected = true
    select.append(option)
  }
  select.addEventListener("change", () => {
    patch({ trigger: defaultTrigger(select.value as AlertTrigger["type"]) }, true)
  })
  return select
}

function defaultTrigger(type: AlertTrigger["type"]): AlertTrigger {
  switch (type) {
    case "buffFaded":
      return { type, spell: "" }
    case "common":
      return { type, code: "lowHealth" }
    case "regex":
      return { type, pattern: "" }
    case "debuffBreak":
    case "debuffWarn":
      return { type, scope: "mez" }
    default:
      return { type }
  }
}

function actionSelect(draft: AlertRule): HTMLSelectElement {
  const select = document.createElement("select")
  select.id = "alert-action"
  for (const [value, label] of [
    ["sound", "Play a sound"],
    ["speech", "Speak"],
    ["both", "Sound and speech"]
  ] as const) {
    const option = document.createElement("option")
    option.value = value
    option.textContent = label
    if (value === draft.action) option.selected = true
    select.append(option)
  }
  select.addEventListener("change", () => patch({ action: select.value as AlertRule["action"] }))
  return select
}

function soundSelect(draft: AlertRule): HTMLSelectElement {
  const select = document.createElement("select")
  select.id = "alert-sound"
  for (const sound of SOUND_LIST) {
    const option = document.createElement("option")
    option.value = sound.id
    option.textContent = sound.label
    if (sound.id === draft.sound) option.selected = true
    select.append(option)
  }
  select.addEventListener("change", () => patch({ sound: select.value as AlertSoundId }))
  return select
}

function blankish(): AlertRule {
  return {
    id: `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    name: "New alert",
    enabled: false,
    trigger: { type: "regex", pattern: "" },
    action: "both",
    sound: "chime",
    speech: "Log match. {1}",
    volume: 80,
    cooldownSec: 5,
    voice: null,
    rate: null
  }
}

function slider(label: string, value: number, min: number, max: number, onChange: (value: number) => void): HTMLElement {
  return field(label, rangeInput(`vol-${label}`, value, onChange, min, max))
}

function rangeInput(
  id: string,
  value: number,
  onChange: (value: number) => void,
  min = 0,
  max = 100,
  live = false,
  step = 1,
  format: (value: number) => string = (n) => String(n)
): HTMLElement {
  const wrap = el("div", "vol")
  const input = document.createElement("input")
  input.type = "range"
  input.min = String(min)
  input.max = String(max)
  input.step = String(step)
  input.value = String(value)
  input.id = id
  const num = el("span", "muted", format(value))
  input.addEventListener("input", () => {
    num.textContent = format(Number(input.value))
    if (live) onChange(Number(input.value))
  })
  if (!live) input.addEventListener("change", () => onChange(Number(input.value)))
  wrap.append(input, num)
  return wrap
}

function textInput(id: string, value: string, onInput: (value: string) => void): HTMLInputElement {
  const input = document.createElement("input")
  input.type = "text"
  input.id = id
  input.value = value
  input.maxLength = id === "alert-speech" ? 240 : 80
  input.addEventListener("input", () => onInput(input.value))
  return input
}

function numberInput(id: string, value: number, min: number, max: number, onInput: (value: number) => void): HTMLInputElement {
  const input = document.createElement("input")
  input.type = "number"
  input.id = id
  input.min = String(min)
  input.max = String(max)
  input.value = String(value)
  input.addEventListener("input", () => onInput(Math.max(min, Math.min(max, Number(input.value) || 0))))
  return input
}

function field(label: string, control: HTMLElement): HTMLElement {
  const wrap = el("label", "stack")
  wrap.append(el("span", "muted", label))
  wrap.append(control)
  return wrap
}

function patternOk(pattern: string): boolean {
  try {
    new RegExp(pattern, "i")
    return true
  } catch {
    return false
  }
}

function banner(text: string, kind: string): HTMLElement {
  return el("p", `banner ${kind}`, text)
}

function button(text: string, onClick: () => void, kind = ""): HTMLButtonElement {
  const node = el("button", kind === "primary" ? "btn primary" : "ghost", text) as HTMLButtonElement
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

/** An alert plays while you are on any tab, so it must not switch to this one. */
function renderIfOpen() {
  if (document.getElementById("alert-head")) renderSoon()
}

function renderSoon() {
  window.__showTab?.("alerts")
}
