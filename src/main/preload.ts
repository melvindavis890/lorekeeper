import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron"
import { ALERT_FROM_LINE_CHANNEL } from "../shared/alerts"

/** One listener per channel. A second subscribe replaces the first instead of stacking. */
function listen(channel: string, cb: (payload: unknown) => void): () => void {
  if (typeof cb !== "function") return () => undefined
  ipcRenderer.removeAllListeners(channel)
  const listener = (_event: IpcRendererEvent, payload: unknown) => cb(payload)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

contextBridge.exposeInMainWorld("lorekeeper", {
  command: (message: unknown) => ipcRenderer.invoke("lorekeeper", message),
  lookupItem: (name: unknown) => ipcRenderer.invoke("lookup-item", name),
  onSnapshot: (cb: (snapshot: unknown) => void) => listen("snapshot", cb),
  onAlerts: (cb: (pulse: unknown) => void) => listen("alerts", cb),
  setMainDrawing: (drawing: boolean) => ipcRenderer.send("main-drawing", drawing),
  needDetail: (need: unknown) => ipcRenderer.send("detail-need", need),
  needProc: (need: unknown) => ipcRenderer.send("proc-need", need),
  createAlertFromLine: (line: string) => ipcRenderer.invoke(ALERT_FROM_LINE_CHANNEL, line),
  openFeedback: (url: unknown) => ipcRenderer.invoke("open-feedback", url),
  system: {
    platform: process.platform,
    version: process.getSystemVersion(),
    arch: process.arch,
    electron: process.versions.electron
  }
})
