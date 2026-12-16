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

export async function refreshWikiCache(
  dir: string,
  fetchText: (url: string) => Promise<{ status: number; body: string }>
): Promise<CatalogBundle | null> {
  const schemaRes = await fetchText(`${DATA_RAW}/schema.json`)
  if (schemaRes.status !== 200) return null
  let schema: unknown
  try {
    schema = JSON.parse(schemaRes.body) as unknown
  } catch {
    return null
  }
  if (!payloadOk("schema.json", schema)) return null
  const files = new Map<string, unknown>([["schema.json", schema]])
  for (const name of DATA_FILES) {
    const res = await fetchText(`${DATA_RAW}/${name}`)
    if (res.status !== 200) return null
    let value: unknown
    try {
      value = JSON.parse(res.body) as unknown
    } catch {
      return null
    }
    if (!payloadOk(name, value)) return null
    files.set(name, value)
  }
  const tmp = `${dir}.partial`
  rmSync(tmp, { recursive: true, force: true })
  mkdirSync(tmp, { recursive: true })
  for (const [name, value] of files) writeFileSync(path.join(tmp, name), JSON.stringify(value))
  mkdirSync(dir, { recursive: true })
  for (const name of ["schema.json", ...DATA_FILES]) {
    renameSync(path.join(tmp, name), path.join(dir, name))
  }
  rmSync(tmp, { recursive: true, force: true })
  return existsSync(path.join(dir, "schema.json")) ? readWikiCache(dir) : null
}
