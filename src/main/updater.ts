import { spawn } from "node:child_process"
import { existsSync, mkdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { allowedUpdateUrl, checksumMatches, type ReleaseInfo } from "../shared/update"
import { getBuffer, getResponse } from "./net"

export interface UpdateTarget {
  kind: "portable" | "installed"
  exe: string
}

/** Portable builds report PORTABLE_EXECUTABLE_FILE. An installed copy uses its own exe. */
export function updateTarget(input: { platform: NodeJS.Platform; portableFile?: string; execPath: string }): UpdateTarget | null {
  if (input.platform !== "win32") return null
  const portable = input.portableFile || ""
  if (/lorekeeper\.exe$/i.test(portable)) return { kind: "portable", exe: portable }
  if (/lorekeeper\.exe$/i.test(input.execPath)) return { kind: "installed", exe: input.execPath }
  return null
}

export function installedExePath(): string | null {
  return updateTarget({
    platform: process.platform,
    portableFile: process.env.PORTABLE_EXECUTABLE_FILE,
    execPath: process.execPath
  })?.exe ?? null
}

/** Give up and force-close the old process. The helper must not wait forever. */
export const UPDATE_WAIT_MS = 45_000
export const UPDATE_POLL_MS = 400
export const UPDATE_KILL_GRACE_MS = 800
/** Let Windows drop the exe lock after the process handle closes. */
export const UPDATE_SETTLE_MS = 500
/** How long the portable swap watches the new process before rolling back. */
export const UPDATE_HEALTH_MS = 8_000

export interface UpdateScriptOptions {
  waitMs?: number
  pollMs?: number
  killGraceMs?: number
  healthMs?: number
  fresh?: string
  scriptPath?: string
}

export interface UpdateWaitOutcome {
  polls: number
  forced: boolean
  elapsedMs: number
}

/**
 * Same decisions the helper script makes. A stuck pid is force-closed once,
 * after a finite number of polls.
 */
export function updateWaitOutcome(aliveMs: number, waitMs = UPDATE_WAIT_MS, pollMs = UPDATE_POLL_MS): UpdateWaitOutcome {
  const poll = Math.max(1, Math.trunc(pollMs))
  const limit = Math.max(0, Math.trunc(waitMs))
  const alive = Math.max(0, aliveMs)
  let elapsed = 0
  let polls = 0
  let forced = false
  while (alive > elapsed) {
    if (elapsed >= limit) {
      forced = true
      break
    }
    polls += 1
    elapsed += poll
    if (polls > 1_000_000) break
  }
  return { polls, forced, elapsedMs: elapsed }
}

export interface UpdateShutdownPlan {
  /** app.exit, not app.quit. A cancelled quit leaves the pid the helper is waiting on. */
  hardExit: true
  exitCode: 0
  destroyTray: true
  destroyWindows: true
  /** Close handlers can hide the main window to the tray and abort a graceful quit. */
  skipCloseHandlers: true
  releaseSingleInstanceLock: true
}

export function planUpdateShutdown(): UpdateShutdownPlan {
  return {
    hardExit: true,
    exitCode: 0,
    destroyTray: true,
    destroyWindows: true,
    skipCloseHandlers: true,
    releaseSingleInstanceLock: true
  }
}

export interface UpdateShutdownActions {
  markQuitting: () => void
  destroyTray: () => void
  destroyWindows: () => void
  releaseSingleInstanceLock: () => void
  exit: (code: number) => void
}

/** Tray and window errors must not cancel the exit. The helper is already waiting on this pid. */
export function performUpdateShutdown(actions: UpdateShutdownActions) {
  const plan = planUpdateShutdown()
  actions.markQuitting()
  if (plan.destroyTray) {
    try {
      actions.destroyTray()
    } catch {
      // The tray may already be gone.
    }
  }
  if (plan.destroyWindows) {
    try {
      actions.destroyWindows()
    } catch {
      // A window may already be destroyed.
    }
  }
  if (plan.releaseSingleInstanceLock) {
    try {
      actions.releaseSingleInstanceLock()
    } catch {
      // The lock is released when the process ends.
    }
  }
  actions.exit(plan.exitCode)
}

export interface UpdateWindow {
  isDestroyed(): boolean
  removeAllListeners(event: string): void
  destroy(): void
}

/** destroy() skips the close event, so minimize-to-tray cannot cancel the update. */
export function destroyWindowsForUpdate(windows: readonly UpdateWindow[]) {
  for (const win of windows) {
    if (win.isDestroyed()) continue
    win.removeAllListeners("close")
    win.destroy()
  }
}

export interface UpdateTray {
  isDestroyed(): boolean
  destroy(): void
}

export function destroyTrayForUpdate<T extends UpdateTray>(tray: T | null): null {
  if (tray && !tray.isDestroyed()) tray.destroy()
  return null
}

/** Installer and helper stay out of the install directory so NSIS can replace that folder. */
export function updateStagingDir(tmp: string = os.tmpdir()): string {
  return path.join(tmp, "lorekeeper-update")
}

/**
 * Detached cmd.exe sets DETACHED_PROCESS, which ignores CREATE_NO_WINDOW.
 * cmd then allocates a console, and Windows 11 shows it as a Terminal window
 * titled with the current command (`find <pid>`). wscript.exe is a GUI
 * program, so it does not allocate a console. Detach it so it outlives app.exit.
 */
export const HIDDEN_HELPER_OPTIONS = {
  detached: true,
  stdio: "ignore",
  windowsHide: true,
  shell: false
} as const

export function hiddenHelperLaunch(scriptPath: string, systemRoot = process.env.SystemRoot || "C:\\Windows") {
  return {
    command: path.win32.join(systemRoot, "System32", "wscript.exe"),
    args: ["//B", "//Nologo", scriptPath],
    options: HIDDEN_HELPER_OPTIONS
  }
}

export interface HiddenHelperChild {
  unref?: () => void
}

export type HiddenHelperSpawn = (
  command: string,
  args: readonly string[],
  options: typeof HIDDEN_HELPER_OPTIONS
) => HiddenHelperChild

function defaultHelperSpawn(command: string, args: readonly string[], options: typeof HIDDEN_HELPER_OPTIONS): HiddenHelperChild {
  return spawn(command, args as string[], options)
}

export function launchHiddenHelper(scriptPath: string, spawnImpl: HiddenHelperSpawn = defaultHelperSpawn, systemRoot?: string) {
  const launch = hiddenHelperLaunch(scriptPath, systemRoot)
  const child = spawnImpl(launch.command, launch.args, launch.options)
  child.unref?.()
  return launch
}

export function windowsSwapScript(pid: number, exe: string, options: UpdateScriptOptions = {}): string {
  const timing = scriptTiming(options)
  const fresh = options.fresh ?? `${exe}.new`
  const previous = `${exe}.old`
  const image = path.win32.basename(exe)
  const lines = [
    "' Lorekeeper portable update. Runs under wscript so no console opens.",
    "Option Explicit",
    "Dim shell, fso, waited, pid, exe, previous, fresh, moved",
    "Set shell = CreateObject(\"WScript.Shell\")",
    "Set fso = CreateObject(\"Scripting.FileSystemObject\")",
    `pid = ${safePid(pid)}`,
    `exe = ${vbsLiteral(exe)}`,
    `previous = ${vbsLiteral(previous)}`,
    `fresh = ${vbsLiteral(fresh)}`,
    ...waitLoopLines(timing),
    "On Error Resume Next",
    "If fso.FileExists(previous) Then fso.DeleteFile previous, True",
    "moved = TryMove(exe, previous)",
    "If Not moved Then",
    "  TerminateProcess pid",
    `  WScript.Sleep ${timing.killGraceMs}`,
    "  If fso.FileExists(previous) Then fso.DeleteFile previous, True",
    "  moved = TryMove(exe, previous)",
    "End If",
    "If Not moved Then",
    "  shell.Run Quote(exe), 1, False",
    "ElseIf Not TryMove(fresh, exe) Then",
    "  If fso.FileExists(exe) Then fso.DeleteFile exe, True",
    "  TryMove previous, exe",
    "  shell.Run Quote(exe), 1, False",
    "Else",
    "  shell.Run Quote(exe), 1, False",
    `  WScript.Sleep ${timing.healthMs}`,
    `  If Not ImageRunning(${vbsLiteral(image)}) Then`,
    "    If fso.FileExists(exe) Then fso.DeleteFile exe, True",
    "    TryMove previous, exe",
    "    shell.Run Quote(exe), 1, False",
    "  End If",
    "End If",
    ...cleanupLines([fresh, options.scriptPath]),
    ...vbsRuntime(true)
  ]
  return lines.join("\r\n")
}

/** Silent per-user install. The installer does not relaunch after /S; this starts the same exe afterward. */
export function windowsInstallScript(pid: number, setup: string, relaunch: string, options: UpdateScriptOptions = {}): string {
  const timing = scriptTiming(options)
  const lines = [
    "' Lorekeeper install update. Runs under wscript so no console opens.",
    "Option Explicit",
    "Dim shell, fso, waited, pid, setup, relaunch",
    "Set shell = CreateObject(\"WScript.Shell\")",
    "Set fso = CreateObject(\"Scripting.FileSystemObject\")",
    `pid = ${safePid(pid)}`,
    `setup = ${vbsLiteral(setup)}`,
    `relaunch = ${vbsLiteral(relaunch)}`,
    ...waitLoopLines(timing),
    "shell.Run Quote(setup) & \" /S\", 0, True",
    "shell.Run Quote(relaunch), 1, False",
    ...cleanupLines([setup, options.scriptPath]),
    ...vbsRuntime(false)
  ]
  return lines.join("\r\n")
}

/** Leave the previous exe until the helper has had time to roll back. */
export function scheduleOldExeCleanup(exe: string) {
  const old = `${exe}.old`
  const timer = setTimeout(() => {
    try {
      if (existsSync(old)) unlinkSync(old)
    } catch {
      // The helper may already have moved it back into place.
    }
  }, 20000)
  timer.unref?.()
}

export async function downloadVerifiedFile(url: string, shaUrl: string): Promise<Buffer> {
  if (!allowedUpdateUrl(url) || !allowedUpdateUrl(shaUrl)) {
    throw new Error("The release URL is not from the Lorekeeper GitHub repository.")
  }
  const sha = await getResponse(shaUrl, 20000)
  if (sha.status !== 200) throw new Error("The checksum file could not be downloaded.")
  const file = await getBuffer(url, 120000)
  if (file.status !== 200) throw new Error("The new build could not be downloaded.")
  if (!checksumMatches(file.body, sha.body)) throw new Error("The download did not match its checksum.")
  return file.body
}

export async function downloadVerified(release: ReleaseInfo): Promise<Buffer> {
  return downloadVerifiedFile(release.exeUrl, release.shaUrl)
}

/** Write `dest` via a sibling `.part` file so a killed process cannot leave a half exe. */
export function stageBytes(dest: string, bytes: Buffer) {
  const part = `${dest}.part`
  try {
    writeFileSync(part, bytes)
    renameSync(part, dest)
  } catch (err) {
    try {
      if (existsSync(part)) unlinkSync(part)
    } catch {
      // The partial is removed on the next attempt.
    }
    throw err
  }
}

export function abortPartial(dest: string) {
  const part = `${dest}.part`
  try {
    if (existsSync(part)) unlinkSync(part)
  } catch {
    // Already gone.
  }
}

/** A bad checksum never replaces `dest`. A leftover `.part` is removed. */
export function acceptDownload(bytes: Buffer, shaText: string, dest: string): { ok: true } | { ok: false; reason: string } {
  if (!checksumMatches(bytes, shaText)) {
    abortPartial(dest)
    return { ok: false, reason: "The download did not match its checksum." }
  }
  stageBytes(dest, bytes)
  return { ok: true }
}

/** Put the previous exe back when the new process did not stay up. */
export function rollbackSwap(exe: string): "restored" | "kept" | "missing" {
  const old = `${exe}.old`
  if (!existsSync(old)) return existsSync(exe) ? "kept" : "missing"
  try {
    if (existsSync(exe)) unlinkSync(exe)
    renameSync(old, exe)
  } catch {
    return "kept"
  }
  return "restored"
}

export interface StageUpdateOptions {
  tmp?: string
  spawn?: HiddenHelperSpawn
  systemRoot?: string
}

export interface StagedUpdate {
  dir: string
  script: string
  fresh?: string
  setup?: string
}

export function stageAndSwap(exe: string, bytes: Buffer, pid = process.pid, opts: StageUpdateOptions = {}): StagedUpdate {
  const dir = updateStagingDir(opts.tmp ?? os.tmpdir())
  mkdirSync(dir, { recursive: true })
  const fresh = path.join(dir, "Lorekeeper.exe.new")
  const script = path.join(dir, "lorekeeper-update.vbs")
  stageBytes(fresh, bytes)
  writeScript(script, windowsSwapScript(pid, exe, { fresh, scriptPath: script }))
  launchHiddenHelper(script, opts.spawn, opts.systemRoot)
  return { dir, script, fresh }
}

export function stageInstaller(exe: string, bytes: Buffer, pid = process.pid, opts: StageUpdateOptions = {}): StagedUpdate {
  const dir = updateStagingDir(opts.tmp ?? os.tmpdir())
  mkdirSync(dir, { recursive: true })
  const setup = path.join(dir, "Lorekeeper-Setup.exe")
  const script = path.join(dir, "lorekeeper-update.vbs")
  stageBytes(setup, bytes)
  writeScript(script, windowsInstallScript(pid, setup, exe, { scriptPath: script }))
  launchHiddenHelper(script, opts.spawn, opts.systemRoot)
  return { dir, script, setup }
}

/**
 * Windows Script Host reads a script as the system code page unless it opens with a UTF-16 mark.
 * Without that, an accent in your Windows user name breaks every path in the script.
 */
export function writeScript(dest: string, text: string) {
  stageBytes(dest, Buffer.from(`\ufeff${text}`, "utf16le"))
}

function safePid(pid: number): number {
  const n = Math.trunc(Number(pid))
  if (!Number.isFinite(n) || n <= 0 || n > 0x7fffffff) return 0
  return n
}

function clampMs(value: number | undefined, fallback: number, min: number, max: number): number {
  const n = Math.trunc(Number(value))
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, n))
}

function scriptTiming(options: UpdateScriptOptions) {
  return {
    waitMs: clampMs(options.waitMs, UPDATE_WAIT_MS, 0, 10 * 60 * 1000),
    pollMs: clampMs(options.pollMs, UPDATE_POLL_MS, 200, 10_000),
    killGraceMs: clampMs(options.killGraceMs, UPDATE_KILL_GRACE_MS, 0, 10_000),
    healthMs: clampMs(options.healthMs, UPDATE_HEALTH_MS, 0, 60_000)
  }
}

/** A path inside a VBScript string. Quotes are escaped. Newlines cannot break out of the line. */
export function vbsLiteral(value: string): string {
  return `"${value.replace(/[\r\n]/g, "").replace(/"/g, "\"\"")}"`
}

function waitLoopLines(timing: { waitMs: number; pollMs: number; killGraceMs: number }): string[] {
  return [
    "waited = 0",
    "Do While ProcessAlive(pid)",
    `  If waited >= ${timing.waitMs} Then`,
    "    TerminateProcess pid",
    `    WScript.Sleep ${timing.killGraceMs}`,
    "    Exit Do",
    "  End If",
    `  WScript.Sleep ${timing.pollMs}`,
    `  waited = waited + ${timing.pollMs}`,
    "Loop",
    `WScript.Sleep ${UPDATE_SETTLE_MS}`
  ]
}

function cleanupLines(files: Array<string | undefined>): string[] {
  const lines = ["On Error Resume Next"]
  for (const file of files) {
    if (!file) continue
    const literal = vbsLiteral(file)
    lines.push(`If fso.FileExists(${literal}) Then fso.DeleteFile ${literal}, True`)
  }
  return lines
}

function vbsRuntime(includeImage: boolean): string[] {
  const lines = [
    "",
    "Function Quote(value)",
    "  Quote = \"\"\"\" & value & \"\"\"\"",
    "End Function",
    "",
    "Function ProcessAlive(targetPid)",
    "  On Error Resume Next",
    "  ProcessAlive = True",
    "  Err.Clear",
    "  Dim locator, service, procs",
    "  Set locator = CreateObject(\"WbemScripting.SWbemLocator\")",
    "  If Err.Number <> 0 Then Exit Function",
    "  Set service = locator.ConnectServer(\".\", \"root\\cimv2\")",
    "  If Err.Number <> 0 Then Exit Function",
    "  Set procs = service.ExecQuery(\"SELECT ProcessId FROM Win32_Process WHERE ProcessId=\" & CStr(CLng(targetPid)))",
    "  If Err.Number <> 0 Then Exit Function",
    "  ProcessAlive = (procs.Count > 0)",
    "  Err.Clear",
    "End Function",
    "",
    "Sub TerminateProcess(targetPid)",
    "  On Error Resume Next",
    "  Dim locator, service, procs, proc",
    "  Err.Clear",
    "  Set locator = CreateObject(\"WbemScripting.SWbemLocator\")",
    "  If Err.Number <> 0 Then Exit Sub",
    "  Set service = locator.ConnectServer(\".\", \"root\\cimv2\")",
    "  If Err.Number <> 0 Then Exit Sub",
    "  Set procs = service.ExecQuery(\"SELECT * FROM Win32_Process WHERE ProcessId=\" & CStr(CLng(targetPid)))",
    "  If Err.Number <> 0 Then Exit Sub",
    "  For Each proc In procs",
    "    proc.Terminate",
    "  Next",
    "  Err.Clear",
    "End Sub"
  ]
  if (includeImage) {
    lines.push(
      "",
      "Function ImageRunning(imageName)",
      "  On Error Resume Next",
      "  ImageRunning = False",
      "  Err.Clear",
      "  Dim locator, service, procs, safeName",
      "  safeName = Replace(imageName, \"'\", \"''\")",
      "  Set locator = CreateObject(\"WbemScripting.SWbemLocator\")",
      "  If Err.Number <> 0 Then Exit Function",
      "  Set service = locator.ConnectServer(\".\", \"root\\cimv2\")",
      "  If Err.Number <> 0 Then Exit Function",
      "  Set procs = service.ExecQuery(\"SELECT ProcessId FROM Win32_Process WHERE Name='\" & safeName & \"'\")",
      "  If Err.Number <> 0 Then Exit Function",
      "  If procs.Count > 0 Then ImageRunning = True",
      "  Err.Clear",
      "End Function",
      "",
      "Function TryMove(source, dest)",
      "  On Error Resume Next",
      "  Err.Clear",
      "  fso.MoveFile source, dest",
      "  TryMove = (Err.Number = 0)",
      "  Err.Clear",
      "End Function"
    )
  }
  lines.push("")
  return lines
}
