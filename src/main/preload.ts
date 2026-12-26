import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron"
import { ALERT_FROM_LINE_CHANNEL } from "../shared/alerts"

contextBridge.exposeInMainWorld("lorekeeper", {
  command: (message: unknown) => ipcRenderer.invoke("lorekeeper", message),
  lookupItem: (name: unknown) => ipcRenderer.invoke("lookup-item", name),
  onSnapshot: (cb: (snapshot: unknown) => void) => {
    const listener = (_event: IpcRendererEvent, snapshot: unknown) => cb(snapshot)
    ipcRenderer.on("snapshot", listener)
  },
  onAlerts: (cb: (pulse: unknown) => void) => {
    const listener = (_event: IpcRendererEvent, pulse: unknown) => cb(pulse)
    ipcRenderer.on("alerts", listener)
  },
  setMainDrawing: (drawing: boolean) => ipcRenderer.send("main-drawing", drawing),
  needDetail: (need: unknown) => ipcRenderer.send("detail-need", need),
  createAlertFromLine: (line: string) => ipcRenderer.invoke(ALERT_FROM_LINE_CHANNEL, line),
  openFeedback: (url: unknown) => ipcRenderer.invoke("open-feedback", url),
  system: {
    platform: process.platform,
    version: process.getSystemVersion(),
    arch: process.arch,
    electron: process.versions.electron
  }
})
