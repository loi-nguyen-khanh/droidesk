import { Channel, invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { AdbDevice, DriveStatus, DriveUploadProgress, LogFormat, RecordingOptions, RecordingResult, VysorConfig } from '../types';

type ConfigResult = { success: boolean; config?: VysorConfig; error?: string };

/** Rust commands reject with a plain string; components expect an Error. */
const call = <T>(command: string, args?: Record<string, unknown>): Promise<T> =>
  invoke<T>(command, args).catch((e) => {
    throw e instanceof Error ? e : new Error(String(e));
  });

/** For commands whose result nobody waits for. */
const send = (command: string, args?: Record<string, unknown>) => {
  call(command, args).catch((e) => console.error(`${command}:`, e));
};

const subscribe = <T>(event: string, callback: (payload: T) => void) => {
  const unlisten = listen<T>(event, (e) => callback(e.payload));
  return () => {
    unlisten.then((stop) => stop());
  };
};

let nextStreamId = Date.now() % 2 ** 31;

/** Starts a backend stream and returns the function that stops it. */
const stream = <T>(name: 'screen_stream' | 'logcat', deviceId: string, onData: (data: T) => void) => {
  const id = nextStreamId++;
  const channel = new Channel<T>();
  let active = true;
  channel.onmessage = (data) => {
    if (active) onData(data);
  };
  send(`start_${name}`, { id, deviceId, channel });
  return () => {
    active = false;
    send(`stop_${name}`, { id });
  };
};

export const api = {
  /** Widens the window for the advanced panel, or takes that width back. */
  setAdvancedWindow: (advanced: boolean) => send('set_advanced_window', { advanced }),

  getDevices: () => call<AdbDevice[]>('get_devices'),
  connectWifi: (ipPort: string) => call<{ success: boolean; message: string }>('connect_wifi', { ipPort }),
  checkMicPermission: () => call<{ status: string; granted: boolean }>('check_mic_permission'),
  openMacMicSettings: () => send('open_mac_mic_settings'),

  sendTap: (deviceId: string, x: number, y: number) => send('send_tap', { deviceId, x, y }),
  sendSwipe: (deviceId: string, x1: number, y1: number, x2: number, y2: number, duration = 300) =>
    send('send_swipe', { deviceId, x1, y1, x2, y2, duration }),
  sendKey: (deviceId: string, keycode: string) => send('send_key', { deviceId, keycode }),
  sendText: (deviceId: string, text: string) => send('send_text', { deviceId, text }),
  runShellCommand: (deviceId: string, shellCmd: string) => send('run_shell_command', { deviceId, shellCmd }),

  /** Delivers H.264 access units: one key-frame flag byte followed by Annex B data. */
  streamScreen: (deviceId: string, onFrame: (message: ArrayBuffer) => void) => stream('screen_stream', deviceId, onFrame),
  streamLogcat: (deviceId: string, onLines: (lines: string[]) => void) => stream('logcat', deviceId, onLines),

  startLogToFile: (format: LogFormat) => call<string>('start_log_to_file', { format }),
  stopLogToFile: () => call<string | null>('stop_log_to_file'),
  exportLogcat: (lines: string[], format: LogFormat) => call<string>('export_logcat', { lines, format }),

  startRecording: (deviceId: string, options: RecordingOptions) =>
    call<{ success: boolean; message: string }>('start_recording', { deviceId, options }),
  stopRecording: () => call<RecordingResult>('stop_recording'),

  openFileInFinder: (path: string) => send('open_file_in_finder', { path }),
  openExternalLink: (url: string) => send('open_external_link', { url }),

  getVysorConfig: () => call<ConfigResult>('get_vysor_config'),
  importVysorConfig: () => call<ConfigResult>('import_vysor_config'),
  saveVysorConfig: (jsonContent: string) => call<ConfigResult>('save_vysor_config', { jsonContent }),
  clearVysorConfig: () => call<void>('clear_vysor_config'),

  getDriveStatus: () => call<DriveStatus>('get_drive_status'),
  saveDriveClientCredentials: (clientId: string, clientSecret: string) =>
    call<DriveStatus>('save_drive_client_credentials', { clientId, clientSecret }),
  startDriveAuth: () => call<void>('start_drive_auth'),
  logoutDrive: () => call<DriveStatus>('logout_drive'),
  uploadToDrive: (localFolderPath: string, targetFolderName: string, parentFolder?: string) =>
    call<{ success: boolean; shareUrl?: string; folderId?: string; error?: string }>('upload_to_drive', {
      localFolderPath,
      targetFolderName,
      parentFolder
    }),
  onDriveUploadProgress: (callback: (progress: DriveUploadProgress) => void) => subscribe('drive-upload-progress', callback),
  onDriveAuthSuccess: (callback: (status: DriveStatus) => void) => subscribe('drive-auth-success', callback)
};
