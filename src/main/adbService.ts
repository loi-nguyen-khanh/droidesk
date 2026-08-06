import { spawn, exec, ChildProcess } from 'child_process';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { BrowserWindow } from 'electron';
import { AdbDevice, RecordingOptions, RecordingResult } from '../types';

export class AdbService {
  private adbPath: string = '';
  private ffmpegPath: string = '/opt/homebrew/bin/ffmpeg';
  private logcatProcess: ChildProcess | null = null;
  private screenStreamProcess: ChildProcess | null = null;
  private ffmpegStreamProcess: ChildProcess | null = null;
  private ffmpegRecordProcess: ChildProcess | null = null;
  private screenRecordDeviceProcess: ChildProcess | null = null;
  
  private currentDeviceId: string | null = null;
  private recordingLogcatBuffer: string[] = [];
  private isRecordingActive: boolean = false;
  private recordingOptions: RecordingOptions = {
    recordDeviceAudio: false,
    recordLaptopMic: false,
    autoExportLogcat: true
  };

  constructor() {
    this.detectPaths();
  }

  private detectPaths() {
    const defaultMacPath = '/Users/naebolo/Library/Android/sdk/platform-tools/adb';
    if (fs.existsSync(defaultMacPath)) {
      this.adbPath = defaultMacPath;
    } else {
      const homeMacPath = path.join(os.homedir(), 'Library/Android/sdk/platform-tools/adb');
      if (fs.existsSync(homeMacPath)) {
        this.adbPath = homeMacPath;
      } else {
        this.adbPath = 'adb';
      }
    }

    if (!fs.existsSync(this.ffmpegPath)) {
      this.ffmpegPath = 'ffmpeg';
    }
  }

  public getAdbPath(): string {
    return this.adbPath;
  }

  public async getDevices(): Promise<AdbDevice[]> {
    return new Promise((resolve) => {
      exec(`"${this.adbPath}" devices -l`, (err, stdout) => {
        if (err || !stdout) {
          return resolve([]);
        }

        const lines = stdout.split('\n');
        const devices: AdbDevice[] = [];

        for (let i = 1; i < lines.length; i++) {
          const line = lines[i].trim();
          if (!line) continue;

          const parts = line.split(/\s+/);
          if (parts.length >= 2) {
            const id = parts[0];
            const type = parts[1];

            let model = id;
            for (const part of parts) {
              if (part.startsWith('model:')) {
                model = part.replace('model:', '');
              }
            }

            devices.push({
              id,
              type,
              model,
              isWifi: id.includes(':')
            });
          }
        }
        resolve(devices);
      });
    });
  }

  public async connectWifiDevice(ipPort: string): Promise<{ success: boolean; message: string }> {
    return new Promise((resolve) => {
      exec(`"${this.adbPath}" connect ${ipPort}`, (err, stdout, stderr) => {
        const output = stdout || stderr || '';
        const success = output.includes('connected to');
        resolve({
          success,
          message: output.trim() || (err ? err.message : 'Unknown response')
        });
      });
    });
  }

  public sendTap(deviceId: string, x: number, y: number) {
    exec(`"${this.adbPath}" -s ${deviceId} shell input tap ${Math.round(x)} ${Math.round(y)}`);
  }

  public sendSwipe(deviceId: string, x1: number, y1: number, x2: number, y2: number, durationMs: number = 300) {
    exec(`"${this.adbPath}" -s ${deviceId} shell input swipe ${Math.round(x1)} ${Math.round(y1)} ${Math.round(x2)} ${Math.round(y2)} ${durationMs}`);
  }

  public sendKey(deviceId: string, keycode: string) {
    exec(`"${this.adbPath}" -s ${deviceId} shell input keyevent ${keycode}`);
  }

  public sendText(deviceId: string, text: string) {
    const escaped = text.replace(/"/g, '\\"').replace(/\s/g, '%s');
    exec(`"${this.adbPath}" -s ${deviceId} shell input text "${escaped}"`);
  }

  /**
   * Ultra Low-Latency High-FPS H.264 Streamer using ADB + FFmpeg MJPEG
   */
  public startScreenStream(deviceId: string, window: BrowserWindow) {
    this.stopScreenStream();
    this.currentDeviceId = deviceId;

    // Spawn ADB screenrecord producing raw H.264 stream to stdout
    this.screenStreamProcess = spawn(this.adbPath, [
      '-s', deviceId,
      'exec-out',
      'screenrecord',
      '--bit-rate', '4000000',
      '--output-format=h264',
      '-'
    ]);

    // Spawn FFmpeg to convert H.264 stream into MJPEG image frames
    this.ffmpegStreamProcess = spawn(this.ffmpegPath, [
      '-i', 'pipe:0',
      '-vf', 'scale=720:-1', // scale for fast rendering
      '-f', 'image2pipe',
      '-vcodec', 'mjpeg',
      '-q:v', '5',
      'pipe:1'
    ]);

    // Pipe ADB stdout to FFmpeg stdin
    if (this.screenStreamProcess.stdout && this.ffmpegStreamProcess.stdin) {
      this.screenStreamProcess.stdout.pipe(this.ffmpegStreamProcess.stdin);
    }

    let imageBuffer = Buffer.alloc(0);

    this.ffmpegStreamProcess.stdout?.on('data', (chunk: Buffer) => {
      imageBuffer = Buffer.concat([imageBuffer, chunk]);

      // Parse JPEG frames bounded by 0xFF 0xD8 (SOI) and 0xFF 0xD9 (EOI)
      let soi = imageBuffer.indexOf(Buffer.from([0xff, 0xd8]));
      let eoi = imageBuffer.indexOf(Buffer.from([0xff, 0xd9]));

      while (soi !== -1 && eoi !== -1 && eoi > soi) {
        const jpegFrame = imageBuffer.subarray(soi, eoi + 2);
        imageBuffer = imageBuffer.subarray(eoi + 2);

        const base64Image = `data:image/jpeg;base64,${jpegFrame.toString('base64')}`;
        try {
          if (window && !window.isDestroyed() && !window.webContents.isDestroyed()) {
            window.webContents.send('screen-frame', base64Image);
          }
        } catch (err) {
          // Ignore disposed frame errors during reload or window close
        }

        soi = imageBuffer.indexOf(Buffer.from([0xff, 0xd8]));
        eoi = imageBuffer.indexOf(Buffer.from([0xff, 0xd9]));
      }

    });

    this.screenStreamProcess.on('error', (err) => {
      console.error('Screen stream process error:', err);
    });

    this.ffmpegStreamProcess.on('error', (err) => {
      console.error('FFmpeg stream process error:', err);
    });
  }

  public stopScreenStream() {
    if (this.screenStreamProcess) {
      this.screenStreamProcess.kill('SIGKILL');
      this.screenStreamProcess = null;
    }
    if (this.ffmpegStreamProcess) {
      this.ffmpegStreamProcess.kill('SIGKILL');
      this.ffmpegStreamProcess = null;
    }
  }

  public startLogcat(deviceId: string, window: BrowserWindow) {
    this.stopLogcat();

    // Clear previous logcat
    exec(`"${this.adbPath}" -s ${deviceId} logcat -c`);

    this.logcatProcess = spawn(this.adbPath, ['-s', deviceId, 'logcat', '-v', 'threadtime']);

    let buffer = '';
    this.logcatProcess.stdout?.on('data', (data: Buffer) => {
      buffer += data.toString('utf-8');
      const lines = buffer.split('\n');
      buffer = lines.pop() || ''; // Keep unfinished line in buffer

      if (lines.length > 0) {
        if (this.isRecordingActive) {
          this.recordingLogcatBuffer.push(...lines);
        }
        try {
          if (window && !window.isDestroyed() && !window.webContents.isDestroyed()) {
            window.webContents.send('logcat-data', lines);
          }
        } catch (err) {
          // Ignore disposed frame errors during reload or window close
        }
      }

    });

    this.logcatProcess.on('close', () => {
      this.logcatProcess = null;
    });
  }

  public stopLogcat() {
    if (this.logcatProcess) {
      this.logcatProcess.kill('SIGTERM');
      this.logcatProcess = null;
    }
  }

  public async startRecording(deviceId: string, options: RecordingOptions): Promise<{ success: boolean; message: string }> {
    if (this.ffmpegRecordProcess || this.screenRecordDeviceProcess) {
      return { success: false, message: 'Recording is already running' };
    }

    this.recordingOptions = options;
    this.isRecordingActive = true;
    this.recordingLogcatBuffer = [];

    // Fallback device screenrecord if audio is not requested
    if (!options.recordLaptopMic && !options.recordDeviceAudio) {
      return new Promise((resolve) => {
        this.screenRecordDeviceProcess = spawn(this.adbPath, [
          '-s', deviceId,
          'shell',
          'screenrecord',
          '--bit-rate', '6000000',
          '/sdcard/support_rec.mp4'
        ]);

        this.screenRecordDeviceProcess.on('error', (err) => {
          this.screenRecordDeviceProcess = null;
          this.isRecordingActive = false;
          resolve({ success: false, message: err.message });
        });

        setTimeout(() => {
          resolve({ success: true, message: 'Recording started (Video only)' });
        }, 500);
      });
    }

    // Audio-enabled recording using FFmpeg on Mac
    return new Promise((resolve) => {
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const downloadsDir = path.join(os.homedir(), 'Downloads');
      const tempVideoPath = path.join(downloadsDir, `android_record_${timestamp}.mp4`);

      // ADB H.264 stream
      this.screenStreamProcess = spawn(this.adbPath, [
        '-s', deviceId,
        'exec-out',
        'screenrecord',
        '--bit-rate', '6000000',
        '--output-format=h264',
        '-'
      ]);

      const ffmpegArgs: string[] = ['-i', 'pipe:0'];

      // Add Mac Laptop Microphone input if requested
      if (options.recordLaptopMic) {
        ffmpegArgs.push('-f', 'avfoundation', '-i', ':default');
      }

      ffmpegArgs.push(
        '-c:v', 'copy',
        '-c:a', 'aac',
        '-b:a', '128k',
        '-y',
        tempVideoPath
      );

      this.ffmpegRecordProcess = spawn(this.ffmpegPath, ffmpegArgs);
      if (this.screenStreamProcess.stdout && this.ffmpegRecordProcess.stdin) {
        this.screenStreamProcess.stdout.pipe(this.ffmpegRecordProcess.stdin);
      }

      this.ffmpegRecordProcess.on('error', (err) => {
        console.error('FFmpeg record error:', err);
      });

      setTimeout(() => {
        resolve({ success: true, message: 'Recording started with Audio' });
      }, 500);
    });
  }

  public async stopRecording(deviceId: string, saveDir?: string): Promise<RecordingResult> {
    this.isRecordingActive = false;
    const targetDir = saveDir || path.join(os.homedir(), 'Downloads');
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const baseFilename = `android_record_${timestamp}`;
    const localVideoPath = path.join(targetDir, `${baseFilename}.mp4`);
    const localLogcatPath = path.join(targetDir, `${baseFilename}.log`);

    return new Promise((resolve) => {
      if (this.screenRecordDeviceProcess) {
        // Device-only recording stop & pull
        exec(`"${this.adbPath}" -s ${deviceId} shell pkill -2 screenrecord`, () => {
          setTimeout(() => {
            if (this.screenRecordDeviceProcess) {
              this.screenRecordDeviceProcess.kill('SIGTERM');
              this.screenRecordDeviceProcess = null;
            }

            exec(`"${this.adbPath}" -s ${deviceId} pull /sdcard/support_rec.mp4 "${localVideoPath}"`, (err) => {
              exec(`"${this.adbPath}" -s ${deviceId} shell rm -f /sdcard/support_rec.mp4`);

              if (err) {
                return resolve({ success: false, error: `Failed to pull video: ${err.message}` });
              }

              let exportedLogPath: string | undefined;
              if (this.recordingOptions.autoExportLogcat && this.recordingLogcatBuffer.length > 0) {
                fs.writeFileSync(localLogcatPath, this.recordingLogcatBuffer.join('\n'), 'utf-8');
                exportedLogPath = localLogcatPath;
              }

              resolve({ success: true, videoPath: localVideoPath, logcatPath: exportedLogPath });
            });
          }, 1000);
        });
      } else if (this.ffmpegRecordProcess) {
        // FFmpeg audio-video recording stop
        this.ffmpegRecordProcess.kill('SIGINT');
        setTimeout(() => {
          if (this.ffmpegRecordProcess) {
            this.ffmpegRecordProcess.kill('SIGKILL');
            this.ffmpegRecordProcess = null;
          }

          let exportedLogPath: string | undefined;
          if (this.recordingOptions.autoExportLogcat && this.recordingLogcatBuffer.length > 0) {
            fs.writeFileSync(localLogcatPath, this.recordingLogcatBuffer.join('\n'), 'utf-8');
            exportedLogPath = localLogcatPath;
          }

          resolve({ success: true, videoPath: localVideoPath, logcatPath: exportedLogPath });
        }, 1200);
      } else {
        resolve({ success: false, error: 'No active recording process found' });
      }
    });
  }
}
