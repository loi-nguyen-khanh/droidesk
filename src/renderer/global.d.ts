import { AdbDevice, RecordingOptions, RecordingResult, VysorConfig } from '../types';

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
      runShellCommand: (deviceId: string, shellCmd: string) => void;

      startScreenStream: (deviceId: string) => void;
      stopScreenStream: () => void;
      onScreenFrame: (callback: (frameBase64: string) => void) => () => void;

      startLogcat: (deviceId: string) => void;
      stopLogcat: () => void;
      onLogcatData: (callback: (lines: string[]) => void) => () => void;

      startLogToFile: (format?: 'text' | 'json') => Promise<{ success: boolean; filePath: string }>;
      stopLogToFile: () => Promise<{ filePath: string | null }>;

      startRecording: (deviceId: string, options: RecordingOptions) => Promise<{ success: boolean; message: string }>;
      stopRecording: (deviceId: string, saveDir?: string) => Promise<RecordingResult>;

      openFileInFinder: (filePath: string) => void;
      openExternalLink: (url: string) => void;

      getVysorConfig: () => Promise<{ success: boolean; config?: VysorConfig; error?: string }>;
      importVysorConfig: () => Promise<{ success: boolean; config?: VysorConfig; error?: string }>;
      saveVysorConfig: (jsonContent: string) => Promise<{ success: boolean; config?: VysorConfig; error?: string }>;
      clearVysorConfig: () => Promise<{ success: boolean }>;

      getDriveStatus: () => Promise<{ isAuthenticated: boolean; hasClientSecret: boolean; userEmail?: string }>;
      saveDriveClientCredentials: (clientId: string, clientSecret: string) => Promise<{ isAuthenticated: boolean; hasClientSecret: boolean }>;
      startDriveAuth: () => Promise<{ authUrl: string }>;
      logoutDrive: () => Promise<{ isAuthenticated: boolean; hasClientSecret: boolean }>;
      uploadToDrive: (localFolderPath: string, targetFolderName: string, parentDriveFolderUrlOrId?: string) => Promise<{ success: boolean; shareUrl?: string; folderId?: string; error?: string }>;
      onDriveUploadProgress: (callback: (progress: any) => void) => () => void;
      onDriveAuthSuccess: (callback: (status: any) => void) => () => void;
    };
  }
}
