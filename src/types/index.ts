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
  time: string;
  pid: string;
  tid: string;
  level: 'V' | 'D' | 'I' | 'W' | 'E' | 'F';
  tag: string;
  message: string;
  raw: string;
}

export interface RecordingOptions {
  recordLaptopMic: boolean;
  autoExportLogcat: boolean;
  logFormat?: 'text' | 'json';
}

export interface RecordingResult {
  success: boolean;
  folderPath?: string;
  videoPath?: string;
  logcatPath?: string;
  error?: string;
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
