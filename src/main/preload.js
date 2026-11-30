'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const EVENTS = new Set(['game:progress', 'game:state', 'game:log', 'game:exit', 'update:state']);

contextBridge.exposeInMainWorld('vortex', {
  info: () => ipcRenderer.invoke('app:info'),
  login: () => ipcRenderer.invoke('auth:login'),
  loginOffline: (username) => ipcRenderer.invoke('auth:loginOffline', username),
  logout: (uuid) => ipcRenderer.invoke('auth:logout', uuid),
  listAccounts: () => ipcRenderer.invoke('auth:list'),
  selectAccount: (uuid) => ipcRenderer.invoke('auth:select', uuid),
  saveSettings: (patch) => ipcRenderer.invoke('settings:save', patch),
  versions: () => ipcRenderer.invoke('versions:list'),
  updateState: () => ipcRenderer.invoke('update:state'),
  launch: () => ipcRenderer.invoke('game:launch'),
  cancel: () => ipcRenderer.invoke('game:cancel'),
  serverStatus: () => ipcRenderer.invoke('server:status'),
  open: (what) => ipcRenderer.invoke('shell:open', what),
  openUrl: (url) => ipcRenderer.invoke('shell:url', url),
  minimize: () => ipcRenderer.send('win:minimize'),
  close: () => ipcRenderer.send('win:close'),
  on: (channel, callback) => {
    if (!EVENTS.has(channel)) return () => {};
    const handler = (_event, data) => callback(data);
    ipcRenderer.on(channel, handler);
    return () => ipcRenderer.removeListener(channel, handler);
  },
});
