import { AdbDevice, RecordingOptions, RecordingResult } from '../types';

declare global {
  interface Window {
    electronAPI: {
      getDevices: () => Promise<AdbDevice[]>;
      connectWifi: (ipPort: string) => Promise<{ success: boolean; message: string }>;
      checkMicPermission: () => Promise<{ status: string; granted: boolean }>;
      openMacMicSettings: () => void;

      sendTap: (deviceId: string, x: number, y: number) => void;
      sendSwipe: (deviceId: string, x1: number, y1: number, x2: number, y2: number, duration?: number) => void;
      sendKey: (deviceId: string, keycode: string) => void;
      sendText: (deviceId: string, text: string) => void;

      startScreenStream: (deviceId: string) => void;
      stopScreenStream: () => void;
      onScreenFrame: (callback: (frameBase64: string) => void) => () => void;

      startLogcat: (deviceId: string) => void;
      stopLogcat: () => void;
      onLogcatData: (callback: (lines: string[]) => void) => () => void;

      startLogToFile: () => Promise<{ success: boolean; filePath: string }>;
      stopLogToFile: () => Promise<{ filePath: string | null }>;

      startRecording: (deviceId: string, options: RecordingOptions) => Promise<{ success: boolean; message: string }>;
      stopRecording: (deviceId: string, saveDir?: string) => Promise<RecordingResult>;

      openFileInFinder: (filePath: string) => void;
    };
  }
}
