import type { Snapshot } from "../shared/view"

function tellStamp(view: Snapshot["tells"]): string {
  const messages = view.messages
  const first = messages[0]
  const last = messages.length > 1 ? messages[messages.length - 1] : first
  return [messages.length, first?.id ?? "", first?.t ?? "", last?.id ?? "", last?.t ?? "", last?.message ?? "", view.threads.length].join("|")
}

/** True when a live snapshot would paint the same main-window pixels as the last draw. */
export function snapshotPaintKey(snap: Snapshot, tab: string): string {
  const lastLoot = snap.loot.length ? snap.loot[0] : null
  const lastTell = snap.tells.messages.length ? snap.tells.messages[snap.tells.messages.length - 1] : null
  return [
    tab,
    snap.theme,
    snap.character,
    snap.server ?? "",
    snap.zone,
    snap.zoneNote,
    snap.level ?? "",
    snap.classes.join(","),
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
    snap.live ? "1" : "0",
    String(snap.selected),
    snap.coin,
    String(snap.session.dps),
    String(snap.session.damage),
    String(snap.session.healing),
    String(snap.session.kills),
    String(snap.meter.dps),
    String(snap.meter.damage),
    String(snap.meter.healing),
    String(snap.meter.duration),
    String(snap.meter.kills),
    String(snap.meter.xpPct),
    snap.meter.label,
    snap.meter.recent.join("\n"),
    snap.fights.map((fight) => `${fight.id}:${fight.dps}:${fight.duration}:${fight.label}`).join(","),
    String(snap.fightCount),
    String(snap.hiddenFights),
    snap.buffs.map((buff) => `${buff.name}:${buff.remaining ?? ""}:${buff.warn ? 1 : 0}`).join(","),
    snap.debuffs.map((mob) => `${mob.target}:${mob.timers.map((timer) => `${timer.name}:${timer.remaining}`).join("/")}`).join(","),
    snap.spawns.timers.map((timer) => `${timer.id}:${timer.remaining ?? ""}:${timer.state}:${timer.paused ? 1 : 0}`).join(","),
    snap.spawns.crawl ? `${snap.spawns.crawl.on ? 1 : 0}:${snap.spawns.crawl.muted ? 1 : 0}:${snap.spawns.crawl.armed ? 1 : 0}` : "",
    `${snap.farm.state}:${snap.farm.lastT}:${snap.farm.totals.kills}:${snap.farm.totals.xpPct}`,
    tellStamp(snap.tells),
    lastTell ? `${lastTell.id}:${lastTell.t}` : "",
    `${snap.loot.length}:${lastLoot?.item ?? ""}:${lastLoot?.t ?? ""}:${lastLoot?.count ?? ""}`,
    String(snap.alertTick.id),
    snap.alertDraft?.id ?? "",
    snap.alertQueue.map((row) => row.id).join(","),
    String(snap.progression.revision),
    snap.progression.stamp,
    snap.progression.note,
    String(snap.deaths.selected?.id ?? ""),
    String(snap.inventoryCount),
    snap.inventoryWhen ?? "",
    String(snap.leveling.current.length),
    snap.leveling.rankNote,
    snap.epics.note ?? "",
    String(snap.quests.resultCount),
    String(snap.sky.tests.length),
    String(snap.patches.cards.length),
    snap.patches.error ?? "",
    snap.logPath ?? "",
    snap.itemNote?.name ?? "",
    snap.compare.a ?? "",
    snap.compare.b ?? "",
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
    snap.epics.classes.map((row) => `${row.className}:${row.steps.filter((step) => step.done).length}`).join(",")
  ].join("\u0001")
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
  const detail = scope === "zone" ? snap.zoneDetail : snap.meter
  const last = detail.lines.length ? detail.lines[detail.lines.length - 1] : null
  return [
    panel ?? "",
    mode,
    scope,
    lineFilter,
    snap.theme ?? "",
    snap.overlayLocked ? "1" : "0",
    snap.fileLive ? "1" : "0",
    snap.berserk ?? "",
    String(detail.dps),
    String(detail.healing),
    String(detail.damage),
    String(detail.duration),
    detail.label,
    String(detail.lines.length),
    last?.raw ?? "",
    snap.buffs.map((buff) => `${buff.name}:${buff.remaining ?? ""}:${buff.warn ? 1 : 0}`).join(","),
    snap.debuffs.map((mob) => `${mob.target}:${mob.timers.map((timer) => `${timer.name}:${timer.remaining}`).join("/")}`).join(","),
    snap.spawns.timers.map((timer) => `${timer.id}:${timer.remaining ?? ""}:${timer.state}`).join(","),
    snap.spawns.crawl ? `${snap.spawns.crawl.on ? 1 : 0}:${snap.spawns.crawl.muted ? 1 : 0}` : ""
  ].join("\u0001")
}

export function pageIsHidden(doc: { hidden?: boolean } = document): boolean {
  return doc.hidden === true
}
