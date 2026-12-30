export interface AdbDevice {
  id: string;
  type: string; // 'device', 'offline', 'unauthorized'
  model?: string;
  product?: string;
  isWifi?: boolean;
  screenWidth?: number;
  screenHeight?: number;
}

export interface LogcatEntry {
  id: number;
  date: string;
  pid: string;
  level: 'V' | 'D' | 'I' | 'W' | 'E' | 'F';
  tag: string;
  message: string;
  raw: string;
}

export type LogFormat = 'text' | 'json';

export interface RecordingOptions {
  recordLaptopMic: boolean;
  autoExportLogcat: boolean;
  logFormat?: LogFormat;
}

export interface RecordingResult {
  success: boolean;
  folderPath?: string;
  videoPath?: string;
  logcatPath?: string;
  error?: string;
}

export interface DriveStatus {
  isAuthenticated: boolean;
  hasClientSecret: boolean;
}

export interface DriveUploadProgress {
  currentFile: string;
  bytesUploaded: number;
  totalBytes: number;
  percentage: number;
  status: 'uploading' | 'completed';
}

export interface VysorNavButton {
  class?: string;
  title: string;
  event: string | { type: string; shell?: string; code?: string; meta?: boolean };
  stopClass?: string;
  stopColor?: string;
  command?: string;
}

export interface VysorConfig {
  dark?: boolean;
  dense?: boolean;
  themeColor?: string;
  accentColor?: string;
  backgroundColor?: string;
  android?: {
    adb?: {
      path?: string | null;
      arguments?: string[];
    };
    mousedown?: Record<string, string | object>;
    keydown?: Record<string, string | object>;
    navigationBar?: {
      buttons?: VysorNavButton[];
    };
    titleBar?: {
      buttonGroups?: Array<{
        buttons?: VysorNavButton[];
        menuClass?: string;
      }>;
    };
  };
  apple?: Record<string, any>;
  darwin?: Record<string, any>;
  notifications?: Record<string, any>;
  devices?: Record<string, any>;
  titleBar?: Record<string, any>;
}
