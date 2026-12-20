/** IPC channel names (one place, so main and preload cannot drift apart). */
export const CH = {
  deviceStatus: "device:status",
  chipsSearch: "chips:search",
  chipsFacets: "chips:facets",
  chipsByIds: "chips:byIds",
  jobRun: "job:run",
  jobCancel: "job:cancel",
  jobEvent: "job:event",
  filesOpen: "files:open",
  filesSave: "files:save",
  settingsGet: "settings:get",
  settingsSet: "settings:set",
  updateCheck: "update:check",
  updateSkip: "update:skip",
  updateOpen: "update:open",
  updateAvailable: "update:available",
  appInfo: "app:info",
} as const;
