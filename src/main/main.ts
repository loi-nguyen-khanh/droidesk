import { app, BrowserWindow, ipcMain, shell } from 'electron';
import path from 'path';
import { AdbService } from './adbService';
import { RecordingOptions } from '../types';

let mainWindow: BrowserWindow | null = null;
const adbService = new AdbService();

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 850,
    minWidth: 900,
    minHeight: 600,
    titleBarStyle: 'hiddenInset',
    backgroundColor: '#181818',
    webPreferences: {
      preload: path.join(__dirname, '../preload/preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  if (process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../../index.html'));
  }

  mainWindow.on('closed', () => {
    adbService.stopScreenStream();
    adbService.stopLogcat();
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// IPC Handler Registrations
ipcMain.handle('get-devices', async () => {
  return await adbService.getDevices();
});

ipcMain.handle('connect-wifi', async (_, ipPort: string) => {
  return await adbService.connectWifiDevice(ipPort);
});

ipcMain.on('send-tap', (_, { deviceId, x, y }) => {
  adbService.sendTap(deviceId, x, y);
});

ipcMain.on('send-swipe', (_, { deviceId, x1, y1, x2, y2, duration }) => {
  adbService.sendSwipe(deviceId, x1, y1, x2, y2, duration);
});

ipcMain.on('send-key', (_, { deviceId, keycode }) => {
  adbService.sendKey(deviceId, keycode);
});

ipcMain.on('send-text', (_, { deviceId, text }) => {
  adbService.sendText(deviceId, text);
});

ipcMain.on('start-screen-stream', (_, deviceId: string) => {
  if (mainWindow) {
    adbService.startScreenStream(deviceId, mainWindow);
  }
});

ipcMain.on('stop-screen-stream', () => {
  adbService.stopScreenStream();
});

ipcMain.on('start-logcat', (_, deviceId: string) => {
  if (mainWindow) {
    adbService.startLogcat(deviceId, mainWindow);
  }
});

ipcMain.on('stop-logcat', () => {
  adbService.stopLogcat();
});

ipcMain.handle('start-recording', async (_, { deviceId, options }: { deviceId: string; options: RecordingOptions }) => {
  return await adbService.startRecording(deviceId, options);
});

ipcMain.handle('stop-recording', async (_, { deviceId, saveDir }: { deviceId: string; saveDir?: string }) => {
  return await adbService.stopRecording(deviceId, saveDir);
});

ipcMain.on('open-file-in-finder', (_, filePath: string) => {
  shell.showItemInFolder(filePath);
});
