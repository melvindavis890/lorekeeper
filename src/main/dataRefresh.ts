import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"
import { DATA_FILES, payloadOk, schemaAccepts } from "../shared/dataSync"
import type { EpicGuide } from "../shared/epics"
import type { SpellFile } from "../shared/loadout"
import { DATA_RAW } from "../shared/update"

export interface CatalogBundle {
  spells: SpellFile
  ranks: unknown
  procs: unknown
  epics: EpicGuide[]
  stacking: unknown
}

export function wikiCacheDir(userData: string): string {
  return path.join(userData, "wiki-data")
}

export function readWikiCache(dir: string): CatalogBundle | null {
  try {
    const schema = JSON.parse(readFileSync(path.join(dir, "schema.json"), "utf8")) as unknown
    if (!schemaAccepts(schema)) return null
    const files = new Map<string, unknown>()
    for (const name of DATA_FILES) {
      const value = JSON.parse(readFileSync(path.join(dir, name), "utf8")) as unknown
      if (!payloadOk(name, value)) return null
      files.set(name, value)
    }
    return {
      spells: files.get("spells.json") as SpellFile,
      ranks: files.get("ranks.json"),
      procs: files.get("procs.json"),
      epics: files.get("epics.json") as EpicGuide[],
      stacking: files.get("stacking.json")
    }
  } catch {
    return null
  }
}

export const WIKI_REFRESH_TTL_MS = 12 * 60 * 60 * 1000

export interface WikiFetchResult {
  status: number
  body: string
  etag?: string | null
}

export type WikiFetch = (url: string, headers?: Record<string, string>) => Promise<WikiFetchResult>

interface RefreshMeta {
  checkedAt: number
  etags: Record<string, string>
}

export function wikiRefreshDue(checkedAt: number | null, now: number, ttl = WIKI_REFRESH_TTL_MS): boolean {
  if (checkedAt == null || !Number.isFinite(checkedAt)) return true
  return now - checkedAt >= ttl
}

export function wikiMetaPath(dir: string): string {
  return path.join(dir, "refresh-meta.json")
}

export async function refreshWikiCache(
  dir: string,
  fetchText: WikiFetch,
  opts?: { now?: number; ttlMs?: number; force?: boolean }
): Promise<CatalogBundle | null> {
  const now = opts?.now ?? Date.now()
  const ttl = opts?.ttlMs ?? WIKI_REFRESH_TTL_MS
  const meta = readMeta(dir)
  if (!opts?.force && !wikiRefreshDue(meta?.checkedAt ?? null, now, ttl) && readWikiCache(dir)) return null
  const names = ["schema.json", ...DATA_FILES]
  const files = new Map<string, unknown>()
  const etags: Record<string, string> = { ...(meta?.etags ?? {}) }
  let anyNew = false
  for (const name of names) {
    const headers: Record<string, string> = {}
    const previous = etags[name]
    const onDisk = path.join(dir, name)
    if (previous && existsSync(onDisk)) headers["If-None-Match"] = previous
    const res = await fetchText(`${DATA_RAW}/${name}`, headers)
    if (res.status === 304 && existsSync(onDisk)) {
      try {
        files.set(name, JSON.parse(readFileSync(onDisk, "utf8")) as unknown)
      } catch {
        return null
      }
      continue
    }
    if (res.status !== 200) return null
    let value: unknown
    try {
      value = JSON.parse(res.body) as unknown
    } catch {
      return null
    }
    if (!payloadOk(name, value)) return null
    files.set(name, value)
    if (res.etag) etags[name] = res.etag
    anyNew = true
  }
  if (!anyNew) {
    writeMeta(dir, { checkedAt: now, etags })
    return null
  }
  const tmp = `${dir}.partial`
  rmSync(tmp, { recursive: true, force: true })
  mkdirSync(tmp, { recursive: true })
  for (const [name, value] of files) writeFileSync(path.join(tmp, name), JSON.stringify(value))
  mkdirSync(dir, { recursive: true })
  for (const name of names) renameSync(path.join(tmp, name), path.join(dir, name))
  rmSync(tmp, { recursive: true, force: true })
  writeMeta(dir, { checkedAt: now, etags })
  return existsSync(path.join(dir, "schema.json")) ? readWikiCache(dir) : null
}

function readMeta(dir: string): RefreshMeta | null {
  try {
    const raw = JSON.parse(readFileSync(wikiMetaPath(dir), "utf8")) as Partial<RefreshMeta>
    if (!raw || typeof raw.checkedAt !== "number") return null
    const etags: Record<string, string> = {}
    if (raw.etags && typeof raw.etags === "object") {
      for (const [key, value] of Object.entries(raw.etags)) {
        if (typeof value === "string" && value) etags[key] = value
      }
    }
    return { checkedAt: raw.checkedAt, etags }
  } catch {
    return null
  }
}

function writeMeta(dir: string, meta: RefreshMeta) {
  try {
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
    writeFileSync(wikiMetaPath(dir), JSON.stringify(meta))
  } catch {
    // A missed meta file only means the next launch checks again.
  }
}
