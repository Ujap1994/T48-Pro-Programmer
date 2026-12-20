import { contextBridge, ipcRenderer } from "electron";
import { CH } from "../shared/channels";
import type { JobEvent, T48Api, UpdateInfo } from "../shared/api";

function subscribe<T>(channel: string, callback: (payload: T) => void): () => void {
  const listener = (_event: unknown, payload: T): void => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

const api: T48Api = {
  device: { status: () => ipcRenderer.invoke(CH.deviceStatus) },
  chips: {
    search: (query, filter) => ipcRenderer.invoke(CH.chipsSearch, query, filter),
    facets: () => ipcRenderer.invoke(CH.chipsFacets),
    byIds: (ids) => ipcRenderer.invoke(CH.chipsByIds, ids),
  },
  job: {
    run: (spec) => ipcRenderer.invoke(CH.jobRun, spec),
    cancel: () => ipcRenderer.invoke(CH.jobCancel),
    onEvent: (callback) => subscribe<JobEvent>(CH.jobEvent, callback),
  },
  history: {
    list: () => ipcRenderer.invoke(CH.historyList),
    read: (id) => ipcRenderer.invoke(CH.historyRead, id),
    setNote: (id, note) => ipcRenderer.invoke(CH.historyNote, id, note),
    remove: (id) => ipcRenderer.invoke(CH.historyRemove, id),
    reveal: (id) => ipcRenderer.invoke(CH.historyReveal, id),
  },
  files: {
    open: () => ipcRenderer.invoke(CH.filesOpen),
    save: (suggestedName, data) => ipcRenderer.invoke(CH.filesSave, suggestedName, data),
  },
  settings: {
    get: () => ipcRenderer.invoke(CH.settingsGet),
    set: (patch) => ipcRenderer.invoke(CH.settingsSet, patch),
  },
  update: {
    check: () => ipcRenderer.invoke(CH.updateCheck),
    skip: (version) => ipcRenderer.invoke(CH.updateSkip, version),
    openDownload: (url) => ipcRenderer.invoke(CH.updateOpen, url),
    onAvailable: (callback) => subscribe<UpdateInfo>(CH.updateAvailable, callback),
  },
  app: { info: () => ipcRenderer.invoke(CH.appInfo) },
};

contextBridge.exposeInMainWorld("t48", api);
