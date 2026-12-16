import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { app, BrowserWindow, globalShortcut, ipcMain } from 'electron';
import { ConfigStore, type WallDesktopConfig } from './config-store.js';
import { PersistentPrintQueue, type PrintExecutorInput } from './print-queue.js';
import { DesktopSseListener } from './sse-listener.js';

const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  app.quit();
}

let wallWindow: BrowserWindow | null = null;
let settingsWindow: BrowserWindow | null = null;
let sseListener: DesktopSseListener | null = null;
let queueTimer: ReturnType<typeof setInterval> | undefined;
let sseStatus: 'connecting' | 'live' | 'reconnecting' | 'idle' = 'idle';
let lastSseError: string | null = null;
let crashTimestamps: number[] = [];
let isQuitting = false;

let configStore: ConfigStore;
let printQueue: PersistentPrintQueue;

function getPreloadPath(): string {
  return resolve(__dirname, 'preload.cjs');
}

function getSettingsHtmlPath(): string {
  return resolve(__dirname, 'settings-ui.html');
}

function applyWindowsAutoStart(config: WallDesktopConfig): void {
  if (process.platform !== 'win32') {
    return;
  }
  try {
    app.setLoginItemSettings({
      openAtLogin: config.autoStart,
      path: process.execPath,
    });
  } catch {
    // Ignora caso o ambiente Windows bloqueie edição de LoginItems
  }
}

async function listSystemPrinters(): Promise<
  Array<{ name: string; displayName: string; isDefault: boolean }>
> {
  const refWindow = wallWindow ?? settingsWindow;
  if (!refWindow || refWindow.isDestroyed()) {
    return [];
  }
  try {
    const printers = await refWindow.webContents.getPrintersAsync();
    return printers.map((printer) => ({
      name: printer.name,
      displayName: printer.displayName || printer.name,
      isDefault: printer.isDefault,
    }));
  } catch {
    return [];
  }
}

async function buildDesktopState() {
  const config = configStore.load();
  const printers = await listSystemPrinters();
  return {
    config,
    printers,
    queue: printQueue.getSnapshot(),
    sseStatus,
    lastSseError,
  };
}

function broadcastDesktopState(): void {
  if (!settingsWindow || settingsWindow.isDestroyed()) {
    return;
  }
  void buildDesktopState().then((state) => {
    if (settingsWindow && !settingsWindow.isDestroyed()) {
      settingsWindow.webContents.send('desktop:state-updated', state);
    }
  });
}

async function executeSilentElectronPrint(input: PrintExecutorInput): Promise<void> {
  const config = configStore.load();
  const printWin = new BrowserWindow({
    show: false,
    width: 480,
    height: 720,
    webPreferences: {
      sandbox: true,
    },
  });

  try {
    const htmlUrl = `data:text/html;charset=utf-8,${encodeURIComponent(input.html)}`;
    await printWin.loadURL(htmlUrl);

    if (config.dryRunPrint) {
      const pdfBuffer = await printWin.webContents.printToPDF({
        printBackground: true,
        pageSize: { width: 3.937, height: 5.905 },
      });
      const pdfDir = join(app.getPath('userData'), 'printed-pdfs');
      mkdirSync(pdfDir, { recursive: true });
      writeFileSync(join(pdfDir, `${input.item.jobId}.pdf`), pdfBuffer);
      return;
    }

    await new Promise<void>((resolvePrint, rejectPrint) => {
      printWin.webContents.print(
        {
          silent: true,
          printBackground: true,
          copies: input.copies,
          ...(config.printerName ? { deviceName: config.printerName } : {}),
        },
        (success, failureReason) => {
          if (!success) {
            rejectPrint(
              new Error(failureReason || 'A impressora do Windows recusou ou falhou ao imprimir'),
            );
            return;
          }
          resolvePrint();
        },
      );
    });
  } finally {
    if (!printWin.isDestroyed()) {
      printWin.destroy();
    }
  }
}

function scheduleCrashRecovery(reason: string): void {
  if (isQuitting) {
    return;
  }
  const now = Date.now();
  crashTimestamps = crashTimestamps.filter((ts) => now - ts < 60_000);
  crashTimestamps.push(now);
  lastSseError = `Recuperação automática após falha: ${reason}`;
  broadcastDesktopState();

  const delayMs = crashTimestamps.length > 4 ? 10_000 : 1_500;
  setTimeout(() => {
    if (!isQuitting) {
      openOrFocusWallWindow();
    }
  }, delayMs);
}

function openOrFocusWallWindow(): void {
  const config = configStore.load();
  if (!config.pairingCode.trim()) {
    openSettingsWindow();
    return;
  }

  if (wallWindow && !wallWindow.isDestroyed()) {
    wallWindow.setKiosk(config.kioskMode);
    wallWindow.setFullScreen(config.kioskMode);
    const targetUrl = `${config.webBaseUrl.replace(/\/+$/, '')}/wall/${encodeURIComponent(config.pairingCode)}`;
    if (wallWindow.webContents.getURL() !== targetUrl) {
      void wallWindow.loadURL(targetUrl);
    }
    wallWindow.focus();
    return;
  }

  wallWindow = new BrowserWindow({
    width: 1280,
    height: 720,
    kiosk: config.kioskMode,
    fullscreen: config.kioskMode,
    autoHideMenuBar: true,
    backgroundColor: '#0b0f19',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const targetUrl = `${config.webBaseUrl.replace(/\/+$/, '')}/wall/${encodeURIComponent(config.pairingCode)}`;
  void wallWindow.loadURL(targetUrl);

  wallWindow.webContents.on('render-process-gone', (_event, details) => {
    if (wallWindow && !wallWindow.isDestroyed()) {
      wallWindow.destroy();
    }
    wallWindow = null;
    scheduleCrashRecovery(`Processo de renderização encerrado (${details.reason})`);
  });

  wallWindow.on('closed', () => {
    wallWindow = null;
  });
}

function openSettingsWindow(): void {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.show();
    settingsWindow.focus();
    broadcastDesktopState();
    return;
  }

  settingsWindow = new BrowserWindow({
    width: 980,
    height: 760,
    autoHideMenuBar: true,
    backgroundColor: '#0b0f19',
    title: 'FestaToon Wall — Configurações',
    webPreferences: {
      preload: getPreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  void settingsWindow.loadFile(getSettingsHtmlPath());
  settingsWindow.on('closed', () => {
    settingsWindow = null;
  });
}

function restartSseListener(): void {
  sseListener?.stop();
  sseListener = null;

  const config = configStore.load();
  if (!config.pairingCode.trim()) {
    sseStatus = 'idle';
    broadcastDesktopState();
    return;
  }

  sseListener = new DesktopSseListener({
    apiBaseUrl: config.apiBaseUrl,
    pairingCode: config.pairingCode,
    onStatusChange: (nextStatus) => {
      sseStatus = nextStatus;
      if (nextStatus === 'live') {
        lastSseError = null;
      }
      broadcastDesktopState();
    },
    onError: (message) => {
      lastSseError = message;
      broadcastDesktopState();
    },
    onJobReady: async (jobReadyEvent) => {
      await printQueue.enqueueFromEvent(jobReadyEvent, config.apiBaseUrl);
      await printQueue.processDueItems();
    },
  });
  sseListener.start();
}

app.on('second-instance', () => {
  openOrFocusWallWindow();
});

app.on('child-process-gone', (_event, details) => {
  if (details.type === 'GPU' || details.type === 'Utility') {
    scheduleCrashRecovery(`Processo auxiliar encerrado (${details.type})`);
  }
});

process.on('uncaughtException', (error) => {
  scheduleCrashRecovery(error.message);
});

app.whenReady().then(() => {
  const userDataDir = app.getPath('userData');
  configStore = new ConfigStore(join(userDataDir, 'wall-desktop-config.json'));
  const initialConfig = configStore.load();
  applyWindowsAutoStart(initialConfig);

  printQueue = new PersistentPrintQueue({
    storageDir: dirname(join(userDataDir, 'print-queue.json')),
    downloadImage: async (url) => {
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`Erro HTTP ${response.status} ao baixar imagem`);
      }
      const arrayBuffer = await response.arrayBuffer();
      return {
        buffer: Buffer.from(arrayBuffer),
        mimeType: response.headers.get('content-type') ?? 'image/png',
      };
    },
    executePrint: executeSilentElectronPrint,
    notifyPrinted: async (jobId) => {
      const cfg = configStore.load();
      if (!cfg.pairingCode.trim()) {
        return;
      }
      const base = cfg.apiBaseUrl.replace(/\/+$/, '');
      const code = encodeURIComponent(cfg.pairingCode.trim().toUpperCase());
      await fetch(`${base}/v1/wall/${code}/jobs/${encodeURIComponent(jobId)}/printed`, {
        method: 'POST',
      });
    },
    onChanged: broadcastDesktopState,
  });

  ipcMain.handle('desktop:get-state', () => buildDesktopState());

  ipcMain.handle('desktop:save-config', async (_event, partial: Partial<WallDesktopConfig>) => {
    const saved = configStore.save(partial);
    applyWindowsAutoStart(saved);
    restartSseListener();
    return buildDesktopState();
  });

  ipcMain.handle('desktop:open-wall', () => {
    openOrFocusWallWindow();
  });

  ipcMain.handle('desktop:test-print', async () => {
    printQueue.enqueueTestPrint();
    await printQueue.processDueItems();
    return buildDesktopState();
  });

  ipcMain.handle('desktop:retry-failed', async () => {
    printQueue.retryFailedItems();
    await printQueue.processDueItems();
    return buildDesktopState();
  });

  ipcMain.handle('desktop:clear-errors', () => {
    printQueue.clearErrorLog();
    return buildDesktopState();
  });

  globalShortcut.register('CommandOrControl+Shift+S', () => {
    openSettingsWindow();
  });
  globalShortcut.register('F10', () => {
    openSettingsWindow();
  });

  restartSseListener();
  void printQueue.processDueItems();
  queueTimer = setInterval(() => {
    void printQueue.processDueItems();
  }, 3_000);

  if (initialConfig.pairingCode.trim()) {
    openOrFocusWallWindow();
  } else {
    openSettingsWindow();
  }
});

app.on('before-quit', () => {
  isQuitting = true;
  if (queueTimer) {
    clearInterval(queueTimer);
  }
  sseListener?.stop();
  globalShortcut.unregisterAll();
});

app.on('window-all-closed', () => {
  if (!isQuitting) {
    // Em modo kiosk, mantém o aplicativo ativo ou reabre configurações caso todas as janelas fechem
    openSettingsWindow();
  }
});
