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

  private recordStreamProcess: ChildProcess | null = null;
  private ffmpegRecordProcess: ChildProcess | null = null;
  private audioRecordProcess: ChildProcess | null = null;

  private currentDeviceId: string | null = null;
  private currentWindow: BrowserWindow | null = null;
  private recordingLogcatBuffer: string[] = [];
  private isRecordingActive: boolean = false;
  private recordingOptions: RecordingOptions = {
    recordLaptopMic: false,
    autoExportLogcat: true
  };
  private currentSessionFolderPath: string | null = null;

  private lastFrameSentTime: number = 0;
  private minFrameIntervalMs: number = 33; // ~30 FPS max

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
   * Stream Screen with H.264 + FFmpeg MJPEG
   */
  public startScreenStream(deviceId: string, window: BrowserWindow) {
    if (this.screenStreamProcess && this.currentDeviceId === deviceId) {
      return; // Keep ongoing live stream active
    }

    this.stopScreenStream();
    this.currentDeviceId = deviceId;
    this.currentWindow = window;
    this.lastFrameSentTime = 0;

    this.screenStreamProcess = spawn(this.adbPath, [
      '-s', deviceId,
      'exec-out',
      'screenrecord',
      '--bit-rate', '4000000',
      '--output-format=h264',
      '-'
    ]);

    this.ffmpegStreamProcess = spawn(this.ffmpegPath, [
      '-i', 'pipe:0',
      '-vf', 'scale=720:-1',
      '-f', 'image2pipe',
      '-vcodec', 'mjpeg',
      '-q:v', '5',
      'pipe:1'
    ]);

    this.screenStreamProcess.on('error', () => {});
    this.screenStreamProcess.stdout?.on('error', () => {});
    this.ffmpegStreamProcess.on('error', () => {});
    this.ffmpegStreamProcess.stdin?.on('error', () => {});

    if (this.screenStreamProcess.stdout && this.ffmpegStreamProcess.stdin) {
      this.screenStreamProcess.stdout.pipe(this.ffmpegStreamProcess.stdin);
    }

    let imageBuffer = Buffer.alloc(0);

    this.ffmpegStreamProcess.stdout?.on('data', (chunk: Buffer) => {
      imageBuffer = Buffer.concat([imageBuffer, chunk]);

      if (imageBuffer.length > 5 * 1024 * 1024) {
        imageBuffer = Buffer.alloc(0);
        return;
      }

      let soi = imageBuffer.indexOf(Buffer.from([0xff, 0xd8]));
      let eoi = imageBuffer.indexOf(Buffer.from([0xff, 0xd9]));

      while (soi !== -1 && eoi !== -1 && eoi > soi) {
        const jpegFrame = imageBuffer.subarray(soi, eoi + 2);
        imageBuffer = imageBuffer.subarray(eoi + 2);

        const now = Date.now();
        if (now - this.lastFrameSentTime >= this.minFrameIntervalMs) {
          this.lastFrameSentTime = now;
          const base64Image = `data:image/jpeg;base64,${jpegFrame.toString('base64')}`;
          try {
            if (window && !window.isDestroyed() && !window.webContents.isDestroyed()) {
              window.webContents.send('screen-frame', base64Image);
            }
          } catch (err) {
            // Ignore
          }
        }

        soi = imageBuffer.indexOf(Buffer.from([0xff, 0xd8]));
        eoi = imageBuffer.indexOf(Buffer.from([0xff, 0xd9]));
      }
    });
  }

  public stopScreenStream() {
    if (this.screenStreamProcess) {
      this.screenStreamProcess.stdout?.unpipe();
      this.screenStreamProcess.stdout?.destroy();
      this.screenStreamProcess.kill('SIGKILL');
      this.screenStreamProcess = null;
    }
    if (this.ffmpegStreamProcess) {
      this.ffmpegStreamProcess.stdin?.destroy();
      this.ffmpegStreamProcess.kill('SIGKILL');
      this.ffmpegStreamProcess = null;
    }
  }

  public startLogcat(deviceId: string, window: BrowserWindow) {
    this.stopLogcat();
    exec(`"${this.adbPath}" -s ${deviceId} logcat -c`);

    this.logcatProcess = spawn(this.adbPath, ['-s', deviceId, 'logcat', '-v', 'threadtime']);
    this.logcatProcess.on('error', () => {});
    this.logcatProcess.stdout?.on('error', () => {});

    let buffer = '';
    this.logcatProcess.stdout?.on('data', (data: Buffer) => {
      buffer += data.toString('utf-8');
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      if (lines.length > 0) {
        if (this.isRecordingActive) {
          this.recordingLogcatBuffer.push(...lines);
        }
        try {
          if (window && !window.isDestroyed() && !window.webContents.isDestroyed()) {
            window.webContents.send('logcat-data', lines);
          }
        } catch (err) {
          // Ignore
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
    if (this.ffmpegRecordProcess || this.recordStreamProcess) {
      return { success: false, message: 'Recording is already running' };
    }

    this.recordingOptions = options;
    this.isRecordingActive = true;
    this.recordingLogcatBuffer = [];

    // Create a dedicated folder in ~/Downloads for this recording session
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const folderName = `Android_Record_${timestamp}`;
    const downloadsDir = path.join(os.homedir(), 'Downloads');
    this.currentSessionFolderPath = path.join(downloadsDir, folderName);
    fs.mkdirSync(this.currentSessionFolderPath, { recursive: true });

    const rawVideoPath = path.join(this.currentSessionFolderPath, 'raw_video.mp4');

    return new Promise((resolve) => {
      // 1. Record H.264 stream with 30 FPS wallclock timestamps to fix 2x playback speed
      this.recordStreamProcess = spawn(this.adbPath, [
        '-s', deviceId,
        'exec-out',
        'screenrecord',
        '--bit-rate', '6000000',
        '--output-format=h264',
        '-'
      ]);

      this.ffmpegRecordProcess = spawn(this.ffmpegPath, [
        '-use_wallclock_as_timestamps', '1',
        '-r', '30',
        '-i', 'pipe:0',
        '-c:v', 'copy',
        '-y',
        rawVideoPath
      ]);

      this.recordStreamProcess.on('error', () => {});
      this.recordStreamProcess.stdout?.on('error', () => {});
      this.ffmpegRecordProcess.on('error', () => {});
      this.ffmpegRecordProcess.stdin?.on('error', () => {});

      if (this.recordStreamProcess.stdout && this.ffmpegRecordProcess.stdin) {
        this.recordStreamProcess.stdout.pipe(this.ffmpegRecordProcess.stdin);
      }

      // 2. Audio recording via Mac microphone if enabled
      if (options.recordLaptopMic) {
        const rawAudioPath = path.join(this.currentSessionFolderPath!, 'raw_audio.aac');

        this.audioRecordProcess = spawn(this.ffmpegPath, [
          '-f', 'avfoundation',
          '-i', ':1',
          '-ar', '44100',
          '-ac', '2',
          '-c:a', 'aac',
          '-b:a', '128k',
          '-y',
          rawAudioPath
        ]);

        this.audioRecordProcess.on('error', (err) => {
          console.error('Audio recorder process error:', err);
          this.audioRecordProcess = null;
        });
      }

      setTimeout(() => {
        resolve({ success: true, message: 'Recording started successfully' });
      }, 500);
    });
  }

  public async stopRecording(deviceId: string): Promise<RecordingResult> {
    this.isRecordingActive = false;
    const sessionFolder = this.currentSessionFolderPath || path.join(os.homedir(), 'Downloads');
    const rawVideoPath = path.join(sessionFolder, 'raw_video.mp4');
    const rawAudioPath = path.join(sessionFolder, 'raw_audio.aac');
    const finalVideoPath = path.join(sessionFolder, 'video.mp4');
    const finalLogcatPath = path.join(sessionFolder, 'logcat.log');

    return new Promise((resolve) => {
      // 1. Stop video recording processes cleanly without touching live screen mirror stream
      if (this.recordStreamProcess) {
        this.recordStreamProcess.stdout?.unpipe();
        this.recordStreamProcess.kill('SIGKILL');
        this.recordStreamProcess = null;
      }

      if (this.ffmpegRecordProcess) {
        try {
          this.ffmpegRecordProcess.stdin?.end();
          this.ffmpegRecordProcess.kill('SIGINT');
        } catch (e) {
          // Ignore
        }
        this.ffmpegRecordProcess = null;
      }

      // 2. Stop audio recording process
      if (this.audioRecordProcess) {
        try {
          this.audioRecordProcess.stdin?.end();
          this.audioRecordProcess.kill('SIGINT');
        } catch (e) {
          // Ignore
        }
        this.audioRecordProcess = null;
      }

      // 3. Process output files
      setTimeout(() => {
        const hasRawVideo = fs.existsSync(rawVideoPath) && fs.statSync(rawVideoPath).size > 0;
        const hasRawAudio = fs.existsSync(rawAudioPath) && fs.statSync(rawAudioPath).size > 100;

        const finishRecording = () => {
          // Export Logcat if requested
          let exportedLogPath: string | undefined;
          if (this.recordingOptions.autoExportLogcat && this.recordingLogcatBuffer.length > 0) {
            try {
              fs.writeFileSync(finalLogcatPath, this.recordingLogcatBuffer.join('\n'), 'utf-8');
              exportedLogPath = finalLogcatPath;
            } catch (e) {
              console.error('Failed to write logcat file:', e);
            }
          }

          const videoExists = fs.existsSync(finalVideoPath);
          resolve({
            success: videoExists || hasRawVideo,
            folderPath: sessionFolder,
            videoPath: videoExists ? finalVideoPath : (hasRawVideo ? rawVideoPath : undefined),
            logcatPath: exportedLogPath
          });
        };

        if (hasRawVideo && hasRawAudio) {
          // Merge video + audio using FFmpeg with 1.0x wallclock sync
          exec(
            `"${this.ffmpegPath}" -i "${rawVideoPath}" -i "${rawAudioPath}" -c:v copy -c:a aac -shortest -y "${finalVideoPath}"`,
            () => {
              try {
                if (fs.existsSync(rawVideoPath)) fs.unlinkSync(rawVideoPath);
                if (fs.existsSync(rawAudioPath)) fs.unlinkSync(rawAudioPath);
              } catch (e) {}
              finishRecording();
            }
          );
        } else if (hasRawVideo) {
          try {
            fs.renameSync(rawVideoPath, finalVideoPath);
          } catch (e) {
            console.error('Failed to rename raw video:', e);
          }
          finishRecording();
        } else {
          finishRecording();
        }
      }, 1000);
    });
  }
}
