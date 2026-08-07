import { app, BrowserWindow, ipcMain, shell, systemPreferences, dialog } from 'electron';
import path from 'path';
import fs from 'fs';
import { AdbService } from './adbService';
import { RecordingOptions, VysorConfig } from '../types';

let mainWindow: BrowserWindow | null = null;
const adbService = new AdbService();

const getVysorConfigPath = () => path.join(app.getPath('userData'), 'vysor_custom_config.json');

async function checkMacPermissions(): Promise<{ status: string; granted: boolean }> {
  if (process.platform === 'darwin') {
    try {
      const status = systemPreferences.getMediaAccessStatus('microphone');
      if (status === 'not-determined') {
        const granted = await systemPreferences.askForMediaAccess('microphone');
        return { status: granted ? 'granted' : 'denied', granted };
      }
      return { status, granted: status === 'granted' };
    } catch (e) {
      console.error('Failed to request mac mic permission:', e);
      return { status: 'error', granted: false };
    }
  }
  return { status: 'granted', granted: true };
}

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
    mainWindow.loadFile(path.join(__dirname, '../../dist/index.html'));
  }

  mainWindow.on('closed', () => {
    adbService.stopScreenStream();
    adbService.stopLogcat();
    mainWindow = null;
  });
}

app.whenReady().then(async () => {
  await checkMacPermissions();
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

ipcMain.handle('check-mic-permission', async () => {
  return await checkMacPermissions();
});

ipcMain.on('open-mac-mic-settings', () => {
  if (process.platform === 'darwin') {
    shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone');
  }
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

ipcMain.on('run-shell-command', (_, { deviceId, shellCmd }: { deviceId: string; shellCmd: string }) => {
  adbService.runShellCommand(deviceId, shellCmd);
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

ipcMain.handle('start-log-to-file', async (_, format?: 'text' | 'json') => {
  return adbService.startLogToFile(format);
});

ipcMain.handle('stop-log-to-file', async () => {
  return adbService.stopLogToFile();
});

ipcMain.handle('start-recording', async (_, { deviceId, options }: { deviceId: string; options: RecordingOptions }) => {
  await checkMacPermissions();
  return await adbService.startRecording(deviceId, options);
});

ipcMain.handle('stop-recording', async (_, { deviceId }: { deviceId: string }) => {
  return await adbService.stopRecording(deviceId);
});

import { DriveService } from './driveService';

const driveService = new DriveService();

ipcMain.handle('get-drive-status', () => {
  return driveService.getStatus();
});

ipcMain.handle('save-drive-client-credentials', (_, { clientId, clientSecret }) => {
  driveService.saveClientCredentials(clientId, clientSecret);
  return driveService.getStatus();
});

ipcMain.handle('start-drive-auth', async () => {
  return await driveService.startAuthFlow(mainWindow || undefined);
});

ipcMain.handle('logout-drive', () => {
  driveService.logout();
  return driveService.getStatus();
});

ipcMain.on('open-external-link', (_, url: string) => {
  if (url && (url.startsWith('http://') || url.startsWith('https://'))) {
    shell.openExternal(url);
  }
});

ipcMain.handle('upload-to-drive', async (_, { localFolderPath, targetFolderName, parentDriveFolderUrlOrId }) => {
  return await driveService.uploadFolder(localFolderPath, targetFolderName, parentDriveFolderUrlOrId, (progress) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('drive-upload-progress', progress);
    }
  });
});

ipcMain.on('open-file-in-finder', (_, targetPath: string) => {
  if (fs.existsSync(targetPath)) {
    const stat = fs.statSync(targetPath);
    if (stat.isDirectory()) {
      shell.openPath(targetPath);
    } else {
      shell.showItemInFolder(targetPath);
    }
  } else {
    const dir = path.dirname(targetPath);
    if (fs.existsSync(dir)) {
      shell.openPath(dir);
    }
  }
});

// Vysor Custom Config IPC Handlers
ipcMain.handle('get-vysor-config', async (): Promise<{ success: boolean; config?: VysorConfig; error?: string }> => {
  const configPath = getVysorConfigPath();
  if (fs.existsSync(configPath)) {
    try {
      const content = fs.readFileSync(configPath, 'utf-8');
      const config = JSON.parse(content);
      return { success: true, config };
    } catch (e: any) {
      return { success: false, error: e.message };
    }
  }
  return { success: false };
});

ipcMain.handle('import-vysor-config', async (): Promise<{ success: boolean; config?: VysorConfig; error?: string }> => {
  if (!mainWindow) return { success: false, error: 'No window available' };

  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Select Vysor Custom Config JSON File',
    filters: [{ name: 'JSON Files', extensions: ['json'] }],
    properties: ['openFile']
  });

  if (result.canceled || result.filePaths.length === 0) {
    return { success: false, error: 'User canceled file selection' };
  }

  const selectedPath = result.filePaths[0];
  try {
    const content = fs.readFileSync(selectedPath, 'utf-8');
    const config = JSON.parse(content);
    fs.writeFileSync(getVysorConfigPath(), JSON.stringify(config, null, 2), 'utf-8');
    return { success: true, config };
  } catch (e: any) {
    return { success: false, error: `Invalid JSON format: ${e.message}` };
  }
});

ipcMain.handle('save-vysor-config', async (_, jsonContent: string): Promise<{ success: boolean; config?: VysorConfig; error?: string }> => {
  try {
    const config = JSON.parse(jsonContent);
    fs.writeFileSync(getVysorConfigPath(), JSON.stringify(config, null, 2), 'utf-8');
    return { success: true, config };
  } catch (e: any) {
    return { success: false, error: `Invalid JSON format: ${e.message}` };
  }
});

ipcMain.handle('clear-vysor-config', async (): Promise<{ success: boolean }> => {
  const configPath = getVysorConfigPath();
  if (fs.existsSync(configPath)) {
    try {
      fs.unlinkSync(configPath);
    } catch (e) {}
  }
  return { success: true };
});
