import { existsSync, mkdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { Worker } from "node:worker_threads"
import { ItemUseBook, type ItemNote } from "../shared/itemUses"

export class ItemClient {
  private worker: Worker | null = null
  private ready: Promise<void> = Promise.resolve()
  private seq = 0
  private pending = new Map<number, { resolve: (note: ItemNote) => void; reject: (err: Error) => void }>()
  private failed = false
  private book = new ItemUseBook()

  constructor(private file: string, private workerPath: string | null = null) {}

  /** Parse off the main thread when a worker is available. */
  warmup(): Promise<void> {
    this.ensureWorker()
    return this.ready
  }

  async lookup(name: string): Promise<ItemNote> {
    this.ensureWorker()
    if (!this.failed && this.worker) {
      try {
        await this.ready
        return await this.ask(name)
      } catch {
        // A dead worker should respawn on the next lookup. A live worker that failed stays down.
        if (this.worker) this.failed = true
      }
    }
    return this.lookupLocal(name)
  }

  close() {
    const worker = this.worker
    this.worker = null
    this.failPending(new Error("item worker closed"))
    // The worker's exit rejects the startup promise. Swallow it so close is quiet.
    void this.ready.catch(() => undefined)
    void worker?.terminate()
  }

  private failPending(err: Error) {
    const waiters = [...this.pending.values()]
    this.pending.clear()
    for (const waiter of waiters) waiter.reject(err)
  }

  private ensureWorker() {
    if (this.worker || this.failed) return
    const script = this.workerPath || workerScript()
    const modulePath = itemModule()
    if (!script || !modulePath || !existsSync(this.file)) {
      this.failed = true
      return
    }
    try {
      const worker = new Worker(script, { workerData: { file: this.file, modulePath } })
      this.worker = worker
      this.ready = new Promise((resolve, reject) => {
        let settled = false
        const settleReject = (err: Error) => {
          if (settled) return
          settled = true
          reject(err)
        }
        const fail = (err: Error) => {
          this.failed = true
          if (this.worker === worker) this.worker = null
          this.failPending(err)
          settleReject(err)
        }
        const onMessage = (msg: { type?: string; id?: number; note?: ItemNote }) => {
          if (msg?.type === "ready") {
            if (!settled) {
              settled = true
              resolve()
            }
            return
          }
          if (msg?.type === "note" && typeof msg.id === "number" && msg.note) {
            const done = this.pending.get(msg.id)
            if (done) {
              this.pending.delete(msg.id)
              done.resolve(msg.note)
            }
          }
        }
        worker.on("message", onMessage)
        worker.on("error", (err) => fail(err instanceof Error ? err : new Error(String(err))))
        worker.on("exit", (code) => {
          if (this.worker === worker) this.worker = null
          if (code === 0 && this.pending.size === 0) {
            this.failed = false
            settleReject(new Error(`item worker exited (${code})`))
            return
          }
          fail(new Error(`item worker exited (${code})`))
        })
      })
    } catch {
      this.failed = true
    }
  }

  private ask(name: string): Promise<ItemNote> {
    const worker = this.worker
    if (!worker) return Promise.reject(new Error("no item worker"))
    const id = ++this.seq
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      try {
        worker.postMessage({ type: "lookup", id, name })
      } catch (err) {
        this.pending.delete(id)
        reject(err instanceof Error ? err : new Error(String(err)))
      }
    })
  }

  private lookupLocal(name: string): ItemNote {
    if (!this.book.loaded) {
      try {
        this.book.loadJson(JSON.parse(readFileSync(this.file, "utf8")))
      } catch {
        this.book.loadJson({ items: [] })
      }
    }
    return this.book.lookup(name)
  }
}

export function workerScript(): string | null {
  const candidates = [path.join(__dirname, "itemWorker.cjs"), path.resolve("src/main/itemWorker.cjs")]
  return candidates.find((file) => existsSync(file)) ?? null
}

export function itemModule(): string | null {
  const compiled = [
    path.join(__dirname, "../shared/itemUses.js"),
    path.resolve("dist/shared/itemUses.js")
  ].find((file) => existsSync(file))
  if (compiled) return compiled
  const src = path.resolve("src/shared/itemUses.ts")
  if (!existsSync(src)) return null
  try {
    // Compiled as CommonJS. esbuild is only needed when the shared module is not built yet.
    const esbuild = require("esbuild") as typeof import("esbuild")
    const outfile = path.join(path.resolve("node_modules/.cache"), "lorekeeper-item-uses.cjs")
    mkdirSync(path.dirname(outfile), { recursive: true })
    esbuild.buildSync({
      entryPoints: [src],
      bundle: true,
      platform: "node",
      format: "cjs",
      outfile,
      logLevel: "silent"
    })
    return outfile
  } catch {
    return null
  }
}
