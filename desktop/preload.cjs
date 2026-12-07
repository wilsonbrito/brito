const { contextBridge, ipcRenderer, webUtils } = require("electron");

contextBridge.exposeInMainWorld("brito", {
  pathOf: (file) => { try { return webUtils.getPathForFile(file); } catch { return ""; } },
  savePasted: (name, mime, data) => ipcRenderer.invoke("paste:save", { name, mime, data }),
  load: () => ipcRenderer.invoke("store:load"),
  save: (state) => ipcRenderer.invoke("store:save", state),
  pickFolder: () => ipcRenderer.invoke("pickFolder"),
  listDir: (root, rel) => ipcRenderer.invoke("fs:list", { root, rel }),
  readFile: (root, rel) => ipcRenderer.invoke("fs:read", { root, rel }),
  gitChanges: (root) => ipcRenderer.invoke("git:changes", { root }),
  env: () => ipcRenderer.invoke("env"),
  start: (sessionId, root, claudeId) => ipcRenderer.invoke("backend:start", { sessionId, root, claudeId }),
  write: (sessionId, msg) => ipcRenderer.send("backend:write", { sessionId, msg }),
  stop: (sessionId) => ipcRenderer.send("backend:stop", sessionId),
  endpoint: {
    save: (sessionId, form) => ipcRenderer.invoke("endpoint:save", { sessionId, ...form }),
    remove: (sessionId) => ipcRenderer.invoke("endpoint:remove", { sessionId }),
  },
  update: {
    check: (force) => ipcRenderer.invoke("update:check", { force: !!force }),
    install: () => ipcRenderer.invoke("update:install"),
    openPage: () => ipcRenderer.invoke("update:page"),
    onProgress: (cb) => ipcRenderer.on("update:progress", (_e, p) => cb(p)),
  },
  notify: (sessionId, title, body) => ipcRenderer.send("notify", { sessionId, title, body }),
  onOpen: (cb) => ipcRenderer.on("brito:open", (_e, id) => cb(id)),
  onEvent: (cb) => ipcRenderer.on("brito:event", (_e, p) => cb(p.sessionId, p.ev)),
});
