const {
  app,
  BrowserWindow,
  desktopCapturer,
  ipcMain,
  screen,
  session,
  shell
} = require('electron');
const http = require('http');
const path = require('path');

const PORT = Number(process.env.PORT) || 3000;

// Otimizações de baixa latência e captura moderna WGC/DXGI no Windows
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch(
  'enable-features',
  'AllowWgcDesktopCapturer,AllowWgcScreenCapturer,AllowWgcWindowCapturer'
);

let mainWindow = null;
let pendingSelection = null;

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

function checkLocalServerAlive(port) {
  return new Promise((resolve) => {
    const req = http.get(`http://127.0.0.1:${port}/api/info`, { timeout: 600 }, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function ensureMirraServerRunning() {
  const alive = await checkLocalServerAlive(PORT);
  if (alive) return { startedHere: false };

  const { startServer } = require('../server');
  await startServer(PORT);
  return { startedHere: true };
}

function parseBrowserWindowMeta(rawName = '') {
  const browserPatterns = [
    { regex: /\s*[-—]\s*Google Chrome$/i, label: 'Google Chrome' },
    { regex: /\s*[-—]\s*Microsoft​?\s*Edge$/i, label: 'Microsoft Edge' },
    { regex: /\s*[-—]\s*Brave$/i, label: 'Brave' },
    { regex: /\s*[-—]\s*Mozilla Firefox$/i, label: 'Mozilla Firefox' },
    { regex: /\s*[-—]\s*Opera$/i, label: 'Opera' },
    { regex: /\s*[-—]\s*Vivaldi$/i, label: 'Vivaldi' }
  ];

  for (const item of browserPatterns) {
    if (item.regex.test(rawName)) {
      const cleanTitle = rawName.replace(item.regex, '').trim() || rawName;
      return {
        isBrowser: true,
        title: cleanTitle,
        meta: item.label
      };
    }
  }

  return {
    isBrowser: false,
    title: rawName,
    meta: 'Janela de aplicativo'
  };
}

async function listFormattedCaptureSources() {
  const displays = screen.getAllDisplays();
  const primaryDisplay = screen.getPrimaryDisplay();

  const rawSources = await desktopCapturer.getSources({
    types: ['screen', 'window'],
    thumbnailSize: { width: 480, height: 270 },
    fetchWindowIcons: true
  });

  const screens = [];
  const windows = [];
  const browsers = [];

  let screenIndex = 0;

  const ignoredSystemTitles =
    /^(Program Manager|Windows Input Experience|Microsoft Text Input Application|Settings|Configurações|NVIDIA GeForce Overlay|Default IME|MSCTFIME UI)$/i;

  for (const src of rawSources) {
    const isScreen = src.id.startsWith('screen:');
    const hasValidThumb = Boolean(
      src.thumbnail &&
        !src.thumbnail.isEmpty() &&
        src.thumbnail.getSize().width >= 16 &&
        src.thumbnail.getSize().height >= 16
    );

    const thumbSize = hasValidThumb ? src.thumbnail.getSize() : { width: 1920, height: 1080 };
    const thumbnailDataUrl = hasValidThumb
      ? `data:image/jpeg;base64,${src.thumbnail.toJPEG(82).toString('base64')}`
      : null;
    const appIconDataUrl =
      src.appIcon && !src.appIcon.isEmpty() ? src.appIcon.toDataURL() : null;

    if (isScreen) {
      screenIndex += 1;
      const matchedDisplay =
        displays.find((d) => String(d.id) === String(src.display_id)) ||
        displays[screenIndex - 1] ||
        null;

      const isPrimary =
        matchedDisplay && primaryDisplay && matchedDisplay.id === primaryDisplay.id;
      const resText = matchedDisplay
        ? `${matchedDisplay.size.width}×${matchedDisplay.size.height}`
        : `${thumbSize.width}×${thumbSize.height}`;
      const hzText =
        matchedDisplay && matchedDisplay.displayFrequency
          ? ` · ${Math.round(matchedDisplay.displayFrequency)} Hz`
          : '';

      screens.push({
        id: src.id,
        category: 'screen',
        title: isPrimary ? `Tela ${screenIndex} (Principal)` : `Tela ${screenIndex}`,
        meta: `${resText}${hzText}`,
        thumbnail: thumbnailDataUrl,
        appIcon: null,
        isPrimary: Boolean(isPrimary)
      });
    } else {
      const rawTitle = (src.name || '').trim();
      if (!rawTitle || ignoredSystemTitles.test(rawTitle)) continue;

      // Ignora a própria janela do Mirra Desktop para evitar espelho infinito acidental
      if (/^Mirra\s*[—-]\s*Cinema Cast$/i.test(rawTitle) && !rawTitle.includes('Chrome') && !rawTitle.includes('Edge')) {
        continue;
      }

      const parsed = parseBrowserWindowMeta(rawTitle);
      const item = {
        id: src.id,
        category: parsed.isBrowser ? 'browser' : 'window',
        title: parsed.title,
        meta: parsed.meta,
        thumbnail: thumbnailDataUrl,
        appIcon: appIconDataUrl,
        isPrimary: false
      };

      if (parsed.isBrowser) {
        browsers.push(item);
      } else {
        windows.push(item);
      }
    }
  }

  return {
    screens,
    windows,
    browsers
  };
}

function registerCaptureHandlers() {
  ipcMain.handle('mirra:get-capture-sources', async () => {
    try {
      return await listFormattedCaptureSources();
    } catch (err) {
      return { screens: [], windows: [], browsers: [], error: String(err.message || err) };
    }
  });

  ipcMain.handle('mirra:select-capture-source', (_event, payload = {}) => {
    pendingSelection = {
      sourceId: payload.sourceId || null,
      includeAudio: payload.includeAudio !== false
    };
    return { ok: true };
  });

  session.defaultSession.setDisplayMediaRequestHandler(
    async (request, callback) => {
      try {
        const selection = pendingSelection;

        const sources = await desktopCapturer.getSources({
          types: ['screen', 'window'],
          thumbnailSize: { width: 16, height: 16 }
        });

        if (!sources || sources.length === 0) {
          callback({});
          return;
        }

        const chosen =
          (selection && selection.sourceId && sources.find((s) => s.id === selection.sourceId)) ||
          sources.find((s) => s.id.startsWith('screen:')) ||
          sources[0];

        const response = { video: chosen };
        const wantAudio = selection ? Boolean(selection.includeAudio) : true;
        if (wantAudio && request.audioRequested !== false) {
          response.audio = 'loopback';
        }

        callback(response);
      } catch (_err) {
        callback({});
      }
    },
    { useSystemPicker: false }
  );
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 620,
    title: 'Mirra — Cinema Cast',
    backgroundColor: '#070709',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  });

  mainWindow.setMenuBarVisibility(false);

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(`http://localhost:${PORT}`) || url.startsWith(`http://127.0.0.1:${PORT}`)) {
      return { action: 'allow' };
    }
    shell.openExternal(url).catch(() => {});
    return { action: 'deny' };
  });

  mainWindow.loadURL(`http://localhost:${PORT}/sender`);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(async () => {
  await ensureMirraServerRunning();
  registerCaptureHandlers();
  createMainWindow();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
