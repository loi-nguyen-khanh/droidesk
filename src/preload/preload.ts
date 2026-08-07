import { contextBridge, ipcRenderer } from 'electron';
import { AdbDevice, RecordingOptions, RecordingResult, VysorConfig } from '../types';

export const electronAPI = {
  getDevices: (): Promise<AdbDevice[]> => ipcRenderer.invoke('get-devices'),
  connectWifi: (ipPort: string): Promise<{ success: boolean; message: string }> => ipcRenderer.invoke('connect-wifi', ipPort),
  checkMicPermission: (): Promise<{ status: string; granted: boolean }> => ipcRenderer.invoke('check-mic-permission'),
  openMacMicSettings: () => ipcRenderer.send('open-mac-mic-settings'),

  sendTap: (deviceId: string, x: number, y: number) => ipcRenderer.send('send-tap', { deviceId, x, y }),
  sendSwipe: (deviceId: string, x1: number, y1: number, x2: number, y2: number, duration?: number) => ipcRenderer.send('send-swipe', { deviceId, x1, y1, x2, y2, duration }),
  sendKey: (deviceId: string, keycode: string) => ipcRenderer.send('send-key', { deviceId, keycode }),
  sendText: (deviceId: string, text: string) => ipcRenderer.send('send-text', { deviceId, text }),
  runShellCommand: (deviceId: string, shellCmd: string) => ipcRenderer.send('run-shell-command', { deviceId, shellCmd }),

  startScreenStream: (deviceId: string) => ipcRenderer.send('start-screen-stream', deviceId),
  stopScreenStream: () => ipcRenderer.send('stop-screen-stream'),
  onScreenFrame: (callback: (frameBase64: string) => void) => {
    const handler = (_: any, frame: string) => callback(frame);
    ipcRenderer.on('screen-frame', handler);
    return () => ipcRenderer.removeListener('screen-frame', handler);
  },

  startLogcat: (deviceId: string) => ipcRenderer.send('start-logcat', deviceId),
  stopLogcat: () => ipcRenderer.send('stop-logcat'),
  onLogcatData: (callback: (lines: string[]) => void) => {
    const handler = (_: any, lines: string[]) => callback(lines);
    ipcRenderer.on('logcat-data', handler);
    return () => ipcRenderer.removeListener('logcat-data', handler);
  },

  startLogToFile: (format?: 'text' | 'json'): Promise<{ success: boolean; filePath: string }> => ipcRenderer.invoke('start-log-to-file', format),
  stopLogToFile: (): Promise<{ filePath: string | null }> => ipcRenderer.invoke('stop-log-to-file'),

  startRecording: (deviceId: string, options: RecordingOptions): Promise<{ success: boolean; message: string }> =>
    ipcRenderer.invoke('start-recording', { deviceId, options }),
  stopRecording: (deviceId: string, saveDir?: string): Promise<RecordingResult> =>
    ipcRenderer.invoke('stop-recording', { deviceId, saveDir }),

  openFileInFinder: (filePath: string) => ipcRenderer.send('open-file-in-finder', filePath),
  openExternalLink: (url: string) => ipcRenderer.send('open-external-link', url),

  // Vysor Custom Config APIs
  getVysorConfig: (): Promise<{ success: boolean; config?: VysorConfig; error?: string }> => ipcRenderer.invoke('get-vysor-config'),
  importVysorConfig: (): Promise<{ success: boolean; config?: VysorConfig; error?: string }> => ipcRenderer.invoke('import-vysor-config'),
  saveVysorConfig: (jsonContent: string): Promise<{ success: boolean; config?: VysorConfig; error?: string }> => ipcRenderer.invoke('save-vysor-config', jsonContent),
  clearVysorConfig: (): Promise<{ success: boolean }> => ipcRenderer.invoke('clear-vysor-config'),

  // Google Drive APIs
  getDriveStatus: (): Promise<{ isAuthenticated: boolean; hasClientSecret: boolean; userEmail?: string }> => ipcRenderer.invoke('get-drive-status'),
  saveDriveClientCredentials: (clientId: string, clientSecret: string): Promise<{ isAuthenticated: boolean; hasClientSecret: boolean }> =>
    ipcRenderer.invoke('save-drive-client-credentials', { clientId, clientSecret }),
  startDriveAuth: (): Promise<{ authUrl: string }> => ipcRenderer.invoke('start-drive-auth'),
  logoutDrive: (): Promise<{ isAuthenticated: boolean; hasClientSecret: boolean }> => ipcRenderer.invoke('logout-drive'),
  uploadToDrive: (localFolderPath: string, targetFolderName: string, parentDriveFolderUrlOrId?: string): Promise<{ success: boolean; shareUrl?: string; folderId?: string; error?: string }> =>
    ipcRenderer.invoke('upload-to-drive', { localFolderPath, targetFolderName, parentDriveFolderUrlOrId }),
  onDriveUploadProgress: (callback: (progress: any) => void) => {
    const handler = (_: any, progress: any) => callback(progress);
    ipcRenderer.on('drive-upload-progress', handler);
    return () => ipcRenderer.removeListener('drive-upload-progress', handler);
  },
  onDriveAuthSuccess: (callback: (status: any) => void) => {
    const handler = (_: any, status: any) => callback(status);
    ipcRenderer.on('drive-auth-success', handler);
    return () => ipcRenderer.removeListener('drive-auth-success', handler);
  }
};

contextBridge.exposeInMainWorld('electronAPI', electronAPI);
