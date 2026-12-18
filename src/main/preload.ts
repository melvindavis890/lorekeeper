import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron"
import { ALERT_FROM_LINE_CHANNEL } from "../shared/alerts"

contextBridge.exposeInMainWorld("lorekeeper", {
  command: (message: unknown) => ipcRenderer.invoke("lorekeeper", message),
  lookupItem: (name: unknown) => ipcRenderer.invoke("lookup-item", name),
  onSnapshot: (cb: (snapshot: unknown) => void) => {
    const listener = (_event: IpcRendererEvent, snapshot: unknown) => cb(snapshot)
    ipcRenderer.on("snapshot", listener)
  },
  createAlertFromLine: (line: string) => ipcRenderer.invoke(ALERT_FROM_LINE_CHANNEL, line)
})
