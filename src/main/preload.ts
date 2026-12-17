import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron"

contextBridge.exposeInMainWorld("lorekeeper", {
  command: (message: unknown) => ipcRenderer.invoke("lorekeeper", message),
  onSnapshot: (cb: (snapshot: unknown) => void) => {
    const listener = (_event: IpcRendererEvent, snapshot: unknown) => cb(snapshot)
    ipcRenderer.on("snapshot", listener)
  }
})
