const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('gm', {
  // 存档槽位读写（含关窗同步写入）
  saveWrite: (name, data) => ipcRenderer.invoke('save:write', name, data),
  saveWriteSync: (name, data) => ipcRenderer.sendSync('save:write-sync', name, data),
  saveList: () => ipcRenderer.invoke('save:list'),
  saveRead: (name) => ipcRenderer.invoke('save:read', name),
  saveRemove: (name) => ipcRenderer.invoke('save:remove', name)
});
