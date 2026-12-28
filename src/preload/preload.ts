import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('dive', {
  call: async (method: string, ...args: unknown[]) => { const r = await ipcRenderer.invoke('call', method, ...args); if (r.error) throw new Error(r.error); return r.value; },
  on: (f: (e: unknown) => void) => { ipcRenderer.on('event', (_e, m) => f(m)); },
  onOverlay: (f: (e: unknown) => void) => { ipcRenderer.on('overlay', (_e, m) => f(m)); },
});
