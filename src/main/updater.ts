import { spawn } from "node:child_process"
import { existsSync, renameSync, unlinkSync, writeFileSync } from "node:fs"
import path from "node:path"
import { allowedUpdateUrl, checksumMatches, type ReleaseInfo } from "../shared/update"
import { getBuffer, getResponse } from "./net"

/** The portable build's real exe, not the temp copy Electron extracts. */
export function installedExePath(): string | null {
  if (process.platform !== "win32") return null
  const portable = process.env.PORTABLE_EXECUTABLE_FILE || ""
  if (/lorekeeper\.exe$/i.test(portable)) return portable
  if (/lorekeeper\.exe$/i.test(process.execPath)) return process.execPath
  return null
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

export async function downloadVerified(release: ReleaseInfo): Promise<Buffer> {
  if (!allowedUpdateUrl(release.exeUrl) || !allowedUpdateUrl(release.shaUrl)) {
    throw new Error("The release URL is not from the Lorekeeper GitHub repository.")
  }
  const sha = await getResponse(release.shaUrl, 20000)
  if (sha.status !== 200) throw new Error("The checksum file could not be downloaded.")
  const exe = await getBuffer(release.exeUrl, 120000)
  if (exe.status !== 200) throw new Error("The new build could not be downloaded.")
  if (!checksumMatches(exe.body, sha.body)) throw new Error("The download did not match its checksum.")
  return exe.body
}

export function stageAndSwap(exe: string, bytes: Buffer, pid = process.pid) {
  const fresh = `${exe}.new`
  const part = `${exe}.new.part`
  writeFileSync(part, bytes)
  renameSync(part, fresh)
  const script = path.join(path.dirname(exe), "lorekeeper-update.bat")
  writeFileSync(script, windowsSwapScript(pid, exe), "utf8")
  const child = spawn("cmd.exe", ["/c", script], { detached: true, stdio: "ignore", windowsHide: true })
  child.unref()
}
