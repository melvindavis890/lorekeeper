/**
 * Holds the item-use book off the Electron main thread.
 * Lookups return one note. The parsed file never crosses back.
 */
const { parentPort, workerData } = require("node:worker_threads")
const { readFileSync } = require("node:fs")

const { ItemUseBook } = require(workerData.modulePath)
const book = new ItemUseBook()
try {
  book.loadJson(JSON.parse(readFileSync(workerData.file, "utf8")))
} catch {
  book.loadJson({ items: [] })
}

parentPort.postMessage({ type: "ready", size: book.size })
parentPort.on("message", (msg) => {
  if (!msg || msg.type !== "lookup") return
  parentPort.postMessage({ type: "note", id: msg.id, note: book.lookup(String(msg.name || "")) })
})
