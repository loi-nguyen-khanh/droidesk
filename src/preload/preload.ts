import { contextBridge, ipcRenderer } from 'electron';
import { AdbDevice, RecordingOptions, RecordingResult } from '../types';

export const electronAPI = {
  getDevices: (): Promise<AdbDevice[]> => ipcRenderer.invoke('get-devices'),
  connectWifi: (ipPort: string): Promise<{ success: boolean; message: string }> => ipcRenderer.invoke('connect-wifi', ipPort),
  checkMicPermission: (): Promise<{ status: string; granted: boolean }> => ipcRenderer.invoke('check-mic-permission'),
  openMacMicSettings: () => ipcRenderer.send('open-mac-mic-settings'),

  sendTap: (deviceId: string, x: number, y: number) => ipcRenderer.send('send-tap', { deviceId, x, y }),
  sendSwipe: (deviceId: string, x1: number, y1: number, x2: number, y2: number, duration?: number) => ipcRenderer.send('send-swipe', { deviceId, x1, y1, x2, y2, duration }),
  sendKey: (deviceId: string, keycode: string) => ipcRenderer.send('send-key', { deviceId, keycode }),
  sendText: (deviceId: string, text: string) => ipcRenderer.send('send-text', { deviceId, text }),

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

  startLogToFile: (): Promise<{ success: boolean; filePath: string }> => ipcRenderer.invoke('start-log-to-file'),
  stopLogToFile: (): Promise<{ filePath: string | null }> => ipcRenderer.invoke('stop-log-to-file'),

  startRecording: (deviceId: string, options: RecordingOptions): Promise<{ success: boolean; message: string }> =>
    ipcRenderer.invoke('start-recording', { deviceId, options }),
  stopRecording: (deviceId: string, saveDir?: string): Promise<RecordingResult> =>
    ipcRenderer.invoke('stop-recording', { deviceId, saveDir }),

  openFileInFinder: (filePath: string) => ipcRenderer.send('open-file-in-finder', filePath)
};

contextBridge.exposeInMainWorld('electronAPI', electronAPI);
