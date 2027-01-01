import type { Snapshot } from "../shared/view"

export interface PaintView {
  breakdownScope?: "fight" | "zone"
  lineFilter?: string
  procScope?: "fight" | "zone" | "session"
}

function tellStamp(view: Snapshot["tells"] | undefined): string {
  if (!view) return ""
  const messages = view.messages
  const first = messages[0]
  const last = messages.length > 1 ? messages[messages.length - 1] : first
  return [messages.length, first?.id ?? "", first?.t ?? "", last?.id ?? "", last?.t ?? "", last?.message ?? "", view.threads.length].join("|")
}

export function chromeKey(snap: Snapshot): string {
  return [
    snap.theme,
    snap.character,
    snap.server ?? "",
    snap.zone,
    snap.zoneNote,
    snap.level ?? "",
    snap.classes.join(","),
    snap.whoClasses.join(","),
    snap.stance ?? "",
    snap.invocation ?? "",
    snap.berserk ?? "",
    snap.alerts.join("\n"),
    snap.reading ? "1" : "0",
    String(snap.progress),
    snap.historyLoading ? "1" : "0",
    String(snap.historyProgress),
    snap.settingsNotice ?? "",
    snap.reincarnationNotice ? "1" : "0",
    snap.updateStatus,
    snap.updateVersion ?? "",
    snap.updateDismissed ? "1" : "0",
    snap.fileLive ? "1" : "0",
    snap.logPath ?? "",
    snap.logs.map((row) => `${row.character}:${row.server}:${row.mtime}`).join(","),
    snap.itemNote?.name ?? "",
    tellStamp(snap.tells),
    snap.hidePetTells ? "1" : "0",
    (snap.hiddenTellSenders ?? []).join(",")
  ].join("\u0001")
}

function meterKey(snap: Snapshot): string {
  return [
    snap.live ? "1" : "0",
    String(snap.selected),
    snap.coin,
    String(snap.session.dps),
    String(snap.session.damage),
    String(snap.session.healing),
    String(snap.session.kills),
    String(snap.session.xpPct),
    String(snap.meter.dps),
    String(snap.meter.damage),
    String(snap.meter.healing),
    String(snap.meter.incoming),
    String(snap.meter.duration),
    String(snap.meter.kills),
    String(snap.meter.xpPct),
    snap.meter.label,
    snap.meter.recent.join("\n"),
    snap.fights.map((fight) => `${fight.id}:${fight.dps}:${fight.duration}:${fight.label}`).join(","),
    String(snap.fightCount),
    String(snap.hiddenFights)
  ].join("\u0001")
}

function detailKey(detail: Snapshot["meter"]): string {
  const last = detail.lines.length ? detail.lines[detail.lines.length - 1] : null
  return [
    String(detail.dps),
    String(detail.damage),
    String(detail.healing),
    String(detail.duration),
    detail.label,
    String(detail.lines.length),
    last?.raw ?? "",
    String(detail.marks.length),
    detail.actors.map((actor) => `${actor.name}:${actor.damage}`).join(",")
  ].join("\u0001")
}

/** Only the rows the Procs tab draws: the current fight, this zone, or the session. */
function procKey(snap: Snapshot, scope: PaintView["procScope"] = "fight"): string {
  const view = scope ?? "fight"
  if (view === "zone") return JSON.stringify(["zone", snap.procWindow?.zone, snap.procWindow?.zoneCombatMs, snap.meter.spells])
  if (view === "session") return JSON.stringify(["session", snap.procWindow?.session, snap.procWindow?.sessionCombatMs, snap.meter.spells])
  const whole = snap.selected === "session"
  const fightRows = snap.procWindow?.fight ?? (whole ? snap.logProcs : snap.meter.procs)
  return JSON.stringify(["fight", whole, fightRows, snap.meter.spells])
}

function tabKey(snap: Snapshot, tab: string, view: PaintView): string {
  switch (tab) {
    case "meter":
      return meterKey(snap)
    case "breakdown":
      return [meterKey(snap), view.breakdownScope ?? "fight", view.lineFilter ?? "all", detailKey(view.breakdownScope === "zone" ? snap.zoneDetail : snap.meter)].join("\u0001")
    case "procs":
      return procKey(snap, view.procScope)
    case "leveling":
      return [String(snap.levelUsed), String(snap.leveling.current.length), snap.leveling.rankNote, snap.charts.earned, snap.charts.spent, String(snap.charts.aa.length), String(snap.charts.levels.length)].join("\u0001")
    case "epics":
      return [snap.epics.note ?? "", snap.epics.classes.map((row) => `${row.className}:${row.steps.map((step) => `${step.n}:${step.done ? 1 : 0}:${step.ready ? 1 : 0}`).join("/")}`).join(",")].join("\u0001")
    case "quests":
      return JSON.stringify(snap.quests)
    case "inventory":
      return [String(snap.inventoryCount), snap.inventoryWhen ?? "", snap.inventoryName ?? ""].join("\u0001")
    case "exaltations":
      return JSON.stringify(snap.exaltations)
    case "raids":
      return JSON.stringify({ raids: snap.raids, week: snap.raidWeek })
    case "races":
      return JSON.stringify(snap.races)
    case "drops": {
      const last = snap.loot.length ? snap.loot[0] : null
      return `${snap.playSession.id}:${snap.loot.length}:${last?.item ?? ""}:${last?.t ?? ""}:${last?.count ?? ""}`
    }
    case "xp":
    case "motes":
    case "tradeskills":
    case "worn":
      return [String(snap.progression.revision), snap.progression.stamp, snap.progression.note].join("\u0001")
    case "rates":
      return JSON.stringify(snap.farm)
    case "compare":
      return JSON.stringify(snap.compare)
    case "bows":
      return JSON.stringify(snap.bows)
    case "spawns":
      return JSON.stringify(snap.spawns, (key, value) => key === "elapsedMs" ? 0 : value)
    case "upgrades":
      return JSON.stringify(snap.upgrades)
    case "deaths":
      return JSON.stringify(snap.deaths)
    case "crafting":
      return JSON.stringify(snap.crafting)
    case "patches":
      return [String(snap.patches.cards.length), snap.patches.error ?? "", snap.patches.loading ? "1" : "0"].join("\u0001")
    case "tells":
      return [tellStamp(snap.tells), snap.hidePetTells ? "1" : "0", (snap.hiddenTellSenders ?? []).join(",")].join("|")
    case "alerts":
      return [
        String(snap.alertTick.id),
        snap.alertDraft?.id ?? "",
        snap.alertQueue.map((row) => row.id).join(","),
        String(snap.alertVolume),
        snap.alertRules.map((rule) => `${rule.id}:${rule.enabled ? 1 : 0}`).join(","),
        snap.alertPreview ? "1" : "0",
        snap.setupPreview ? "1" : "0"
      ].join("\u0001")
    case "settings":
      return [
        String(snap.buffWarnSec),
        snap.loadoutMode,
        snap.groupRecipient,
        snap.keepScribed,
        snap.classSource,
        snap.history,
        snap.followNewest ? "1" : "0",
        snap.minimizeToTray ? "1" : "0",
        snap.updateCheck ? "1" : "0",
        String(snap.overlayOpacity),
        snap.overlayLocked ? "1" : "0",
        snap.logDir,
        snap.updateDetail ?? "",
        String(snap.levelUsed),
        snap.detectedClasses.join(","),
        snap.inventoryPath ?? ""
      ].join("\u0001")
    default:
      return meterKey(snap)
  }
}

/** Live ticks skip a redraw when this key is unchanged. Full snapshots always paint. */
export function snapshotPaintKey(snap: Snapshot, tab: string, view: PaintView = {}): string {
  return [tab, chromeKey(snap), tabKey(snap, tab, view)].join("\u0002")
}

export function overlayPaintKey(snap: {
  theme?: string
  overlayLocked?: boolean
  fileLive?: boolean
  berserk?: string | null
  meter: Snapshot["meter"]
  zoneDetail: Snapshot["zoneDetail"]
  buffs: Snapshot["buffs"]
  debuffs: Snapshot["debuffs"]
  spawns: Snapshot["spawns"]
}, panel: string | null, mode: string, scope: string, lineFilter: string): string {
  const chrome = [panel ?? "", snap.theme ?? "", snap.overlayLocked ? "1" : "0", snap.fileLive ? "1" : "0", snap.berserk ?? ""].join("\u0001")
  if (panel === "buffs") {
    return [
      chrome,
      snap.buffs.map((buff) => `${buff.name}:${buff.remaining ?? ""}:${buff.warn ? 1 : 0}:${buff.overdue ? 1 : 0}:${buff.timerOnly ? 1 : 0}`).join(","),
      snap.debuffs.map((mob) => `${mob.target}:${mob.timers.map((timer) => `${timer.name}:${timer.remaining}:${timer.warn ? 1 : 0}:${timer.overdue ? 1 : 0}:${timer.count}:${timer.estimated ? 1 : 0}`).join("/")}`).join(","),
      snap.spawns.timers.map((timer) => `${timer.id}:${timer.mob}:${timer.remaining ?? ""}:${timer.state}:${timer.paused ? 1 : 0}:${timer.here ? 1 : 0}:${timer.source}:${timer.estimate ? 1 : 0}:${timer.placeholderFor.join("/")}`).join(","),
      snap.spawns.crawl ? `${snap.spawns.crawl.on ? 1 : 0}:${snap.spawns.crawl.muted ? 1 : 0}:${snap.spawns.crawl.armed ? 1 : 0}:${snap.spawns.crawl.raidMuted ? 1 : 0}:${snap.spawns.crawl.raidInstance ? 1 : 0}` : ""
    ].join("\u0002")
  }
  const detail = scope === "zone" ? snap.zoneDetail : snap.meter
  const last = detail.lines.length ? detail.lines[detail.lines.length - 1] : null
  return [
    chrome,
    mode,
    scope,
    lineFilter,
    String(detail.dps),
    String(detail.healing),
    String(detail.damage),
    String(detail.duration),
    detail.label,
    String(detail.lines.length),
    last?.raw ?? ""
  ].join("\u0002")
}

export function pageIsHidden(doc: { hidden?: boolean; visibilityState?: string } = document): boolean {
  return doc.hidden === true || doc.visibilityState === "hidden"
}
