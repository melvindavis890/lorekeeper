import { spawn } from "node:child_process"
import { existsSync, renameSync, unlinkSync, writeFileSync } from "node:fs"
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

export function windowsSwapScript(pid: number, exe: string): string {
  const old = `${exe}.old`
  const fresh = `${exe}.new`
  const q = (value: string) => `"${value.replace(/"/g, "")}"`
  return [
    "@echo off",
    "setlocal",
    `set PID=${pid}`,
    ":wait",
    'tasklist /FI "PID eq %PID%" | find "%PID%" >nul',
    "if not errorlevel 1 (",
    "  timeout /t 1 /nobreak >nul",
    "  goto wait",
    ")",
    `if exist ${q(old)} del /f /q ${q(old)}`,
    `move /Y ${q(exe)} ${q(old)}`,
    `move /Y ${q(fresh)} ${q(exe)}`,
    `start "" ${q(exe)}`,
    "timeout /t 8 /nobreak >nul",
    'tasklist /FI "IMAGENAME eq Lorekeeper.exe" | find /I "Lorekeeper.exe" >nul',
    "if errorlevel 1 (",
    `  if exist ${q(old)} move /Y ${q(old)} ${q(exe)}`,
    `  start "" ${q(exe)}`,
    ")",
    "endlocal",
    ""
  ].join("\r\n")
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

/** Silent per-user install. The installer adds the shortcuts; this relaunches the same exe afterward. */
export function windowsInstallScript(pid: number, setup: string, relaunch: string): string {
  const q = (value: string) => `"${value.replace(/"/g, "")}"`
  return [
    "@echo off",
    "setlocal",
    `set PID=${pid}`,
    ":wait",
    'tasklist /FI "PID eq %PID%" | find "%PID%" >nul',
    "if not errorlevel 1 (",
    "  timeout /t 1 /nobreak >nul",
    "  goto wait",
    ")",
    `start "" /wait ${q(setup)} /S`,
    `start "" ${q(relaunch)}`,
    "endlocal",
    ""
  ].join("\r\n")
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

export function stageAndSwap(exe: string, bytes: Buffer, pid = process.pid) {
  const fresh = `${exe}.new`
  stageBytes(fresh, bytes)
  const script = path.join(path.dirname(exe), "lorekeeper-update.bat")
  writeFileSync(script, windowsSwapScript(pid, exe), "utf8")
  const child = spawn("cmd.exe", ["/c", script], { detached: true, stdio: "ignore", windowsHide: true })
  child.unref()
}

export function stageInstaller(exe: string, bytes: Buffer, pid = process.pid) {
  const setup = path.join(path.dirname(exe), "Lorekeeper-Setup.exe")
  stageBytes(setup, bytes)
  const script = path.join(path.dirname(exe), "lorekeeper-update.bat")
  writeFileSync(script, windowsInstallScript(pid, setup, exe), "utf8")
  const child = spawn("cmd.exe", ["/c", script], { detached: true, stdio: "ignore", windowsHide: true })
  child.unref()
}
