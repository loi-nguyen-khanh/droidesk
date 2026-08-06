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
}

export interface RecordingResult {
  success: boolean;
  folderPath?: string;
  videoPath?: string;
  logcatPath?: string;
  error?: string;
}
