import { contextBridge, ipcRenderer } from 'electron';
import type { WallDesktopConfig } from './config-store.js';
import type { PrintQueueSnapshot } from './print-queue.js';

export interface PrinterOption {
  name: string;
  displayName: string;
  isDefault: boolean;
}

export interface DesktopStatePayload {
  config: WallDesktopConfig;
  printers: PrinterOption[];
  queue: PrintQueueSnapshot;
  sseStatus: 'connecting' | 'live' | 'reconnecting' | 'idle';
  lastSseError: string | null;
}

contextBridge.exposeInMainWorld('wallDesktop', {
  getState: (): Promise<DesktopStatePayload> => ipcRenderer.invoke('desktop:get-state'),
  saveConfig: (partial: Partial<WallDesktopConfig>): Promise<DesktopStatePayload> =>
    ipcRenderer.invoke('desktop:save-config', partial),
  openWallWindow: (): Promise<void> => ipcRenderer.invoke('desktop:open-wall'),
  runTestPrint: (): Promise<DesktopStatePayload> => ipcRenderer.invoke('desktop:test-print'),
  retryFailedPrints: (): Promise<DesktopStatePayload> => ipcRenderer.invoke('desktop:retry-failed'),
  clearErrors: (): Promise<DesktopStatePayload> => ipcRenderer.invoke('desktop:clear-errors'),
  onStateUpdated: (callback: (state: DesktopStatePayload) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: DesktopStatePayload) => {
      callback(payload);
    };
    ipcRenderer.on('desktop:state-updated', handler);
    return () => {
      ipcRenderer.removeListener('desktop:state-updated', handler);
    };
  },
});
