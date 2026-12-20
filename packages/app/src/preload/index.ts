import { contextBridge, ipcRenderer } from "electron";
import { CH } from "../shared/channels";
import type { DiagEvent, JobEvent, T48Api, UpdateInfo } from "../shared/api";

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
  diagnostics: {
    start: (request) => ipcRenderer.invoke(CH.diagStart, request),
    stop: () => ipcRenderer.invoke(CH.diagStop),
    setPulls: (request) => ipcRenderer.invoke(CH.diagSetPulls, request),
    scan: () => ipcRenderer.invoke(CH.diagScan),
    selfTest: (request) => ipcRenderer.invoke(CH.diagSelfTest, request),
    onEvent: (callback) => subscribe<DiagEvent>(CH.diagEvent, callback),
  },
  history: {
    list: () => ipcRenderer.invoke(CH.historyList),
    read: (id) => ipcRenderer.invoke(CH.historyRead, id),
    setNote: (id, note) => ipcRenderer.invoke(CH.historyNote, id, note),
    remove: (id) => ipcRenderer.invoke(CH.historyRemove, id),
    reveal: (id) => ipcRenderer.invoke(CH.historyReveal, id),
  },
  profiles: {
    list: () => ipcRenderer.invoke(CH.profilesList),
    create: (request) => ipcRenderer.invoke(CH.profilesCreate, request),
    load: (id) => ipcRenderer.invoke(CH.profilesLoad, id),
    accept: (id) => ipcRenderer.invoke(CH.profilesAccept, id),
    relink: (id) => ipcRenderer.invoke(CH.profilesRelink, id),
    rename: (id, name) => ipcRenderer.invoke(CH.profilesRename, id, name),
    remove: (id) => ipcRenderer.invoke(CH.profilesRemove, id),
    markRun: (id, ok) => ipcRenderer.invoke(CH.profilesMarkRun, id, ok),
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
