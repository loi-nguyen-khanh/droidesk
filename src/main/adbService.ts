import { spawn, exec, ChildProcess } from 'child_process';
import fs from 'fs';
import path from 'path';
import os from 'os';
import zlib from 'zlib';
import { BrowserWindow } from 'electron';
import { AdbDevice, RecordingOptions, RecordingResult } from '../types';
import { buildAndroidStudioLogcatJson } from './logcatUtils';

export class AdbService {
  private adbPath: string = '';
  private ffmpegPath: string = '/opt/homebrew/bin/ffmpeg';
  private logcatProcess: ChildProcess | null = null;
  private screenStreamProcess: ChildProcess | null = null;
  private ffmpegStreamProcess: ChildProcess | null = null;
  private isStreamingActive: boolean = false;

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
      exec(`"${this.adbPath}" devices -l`, async (err, stdout) => {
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

            const device: AdbDevice = {
              id,
              type,
              model,
              isWifi: id.includes(':')
            };

            // Fetch screen resolution for connected devices
            if (type === 'device') {
              try {
                const size = await this.getDeviceScreenSize(id);
                device.screenWidth = size.width;
                device.screenHeight = size.height;
              } catch (e) {
                // Ignore — will use fallback in renderer
              }
            }

            devices.push(device);
          }
        }
        resolve(devices);
      });
    });
  }

  private getDeviceScreenSize(deviceId: string): Promise<{ width: number; height: number }> {
    return new Promise((resolve, reject) => {
      exec(`"${this.adbPath}" -s ${deviceId} shell wm size`, (err, stdout) => {
        if (err || !stdout) return reject(err);
        // Parse "Physical size: 1024x600"
        const match = stdout.match(/(\d+)x(\d+)/);
        if (match) {
          resolve({ width: parseInt(match[1]), height: parseInt(match[2]) });
        } else {
          reject(new Error('Could not parse screen size'));
        }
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

  /**
   * Persistent ADB shell for fast input commands.
   * Uses sendevent to write directly to the Linux input device (/dev/input/event0)
   * instead of the slow `input tap` Java VM (~2.7s → ~0.1s with persistent shell).
   *
   * Touchscreen device: gslX680 at /dev/input/event0
   * ABS_MT_TRACKING_ID = 0x39 (57), ABS_MT_POSITION_X = 0x35 (53),
   * ABS_MT_POSITION_Y = 0x36 (54), ABS_MT_TOUCH_MAJOR = 0x30 (48)
   * EV_ABS = 3, EV_SYN = 0
   */
  private inputShellProcess: ChildProcess | null = null;
  private inputShellDeviceId: string | null = null;
  private static readonly INPUT_DEV = '/dev/input/event0';

  private ensureInputShell(deviceId: string) {
    if (this.inputShellProcess && this.inputShellDeviceId === deviceId) {
      return;
    }

    if (this.inputShellProcess) {
      this.inputShellProcess.kill('SIGKILL');
      this.inputShellProcess = null;
    }

    this.inputShellDeviceId = deviceId;
    this.inputShellProcess = spawn(this.adbPath, ['-s', deviceId, 'shell']);
    this.inputShellProcess.on('error', () => {
      this.inputShellProcess = null;
    });
    this.inputShellProcess.on('close', () => {
      this.inputShellProcess = null;
    });
    this.inputShellProcess.stdin?.on('error', () => {});
    this.inputShellProcess.stdout?.on('data', () => {});
    this.inputShellProcess.stderr?.on('data', () => {});
  }

  private sendShellCommand(deviceId: string, cmd: string) {
    this.ensureInputShell(deviceId);
    try {
      this.inputShellProcess?.stdin?.write(cmd + '\n');
    } catch (e) {
      this.inputShellProcess = null;
    }
  }

  public sendTap(deviceId: string, x: number, y: number) {
    const d = AdbService.INPUT_DEV;
    const ix = Math.round(x);
    const iy = Math.round(y);
    // Batch all sendevent calls into a single shell command (finger down + sync + finger up + sync)
    const cmd = [
      `sendevent ${d} 3 57 0`,       // ABS_MT_TRACKING_ID = 0
      `sendevent ${d} 3 53 ${ix}`,   // ABS_MT_POSITION_X
      `sendevent ${d} 3 54 ${iy}`,   // ABS_MT_POSITION_Y
      `sendevent ${d} 3 48 1`,       // ABS_MT_TOUCH_MAJOR = 1
      `sendevent ${d} 0 0 0`,        // SYN_REPORT (finger down)
      `sendevent ${d} 3 57 4294967295`, // ABS_MT_TRACKING_ID = -1
      `sendevent ${d} 0 0 0`,        // SYN_REPORT (finger up)
    ].join(' && ');
    this.sendShellCommand(deviceId, cmd);
  }

  public sendSwipe(deviceId: string, x1: number, y1: number, x2: number, y2: number, durationMs: number = 300) {
    const d = AdbService.INPUT_DEV;
    const steps = Math.max(Math.round(durationMs / 16), 5); // ~60fps steps
    const cmds: string[] = [];

    // Finger down at start position
    cmds.push(`sendevent ${d} 3 57 0`);
    cmds.push(`sendevent ${d} 3 53 ${Math.round(x1)}`);
    cmds.push(`sendevent ${d} 3 54 ${Math.round(y1)}`);
    cmds.push(`sendevent ${d} 3 48 1`);
    cmds.push(`sendevent ${d} 0 0 0`);

    // Intermediate move points
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const cx = Math.round(x1 + (x2 - x1) * t);
      const cy = Math.round(y1 + (y2 - y1) * t);
      cmds.push(`sendevent ${d} 3 53 ${cx}`);
      cmds.push(`sendevent ${d} 3 54 ${cy}`);
      cmds.push(`sendevent ${d} 0 0 0`);
    }

    // Finger up
    cmds.push(`sendevent ${d} 3 57 4294967295`);
    cmds.push(`sendevent ${d} 0 0 0`);

    this.sendShellCommand(deviceId, cmds.join(' && '));
  }

  public sendKey(deviceId: string, keycode: string) {
    this.sendShellCommand(deviceId, `input keyevent ${keycode}`);
  }

  public sendText(deviceId: string, text: string) {
    const escaped = text.replace(/"/g, '\\"').replace(/\s/g, '%s');
    this.sendShellCommand(deviceId, `input text "${escaped}"`);
  }

  public runShellCommand(deviceId: string, shellCmd: string) {
    this.sendShellCommand(deviceId, shellCmd);
  }

  /**
   * Stream Screen with H.264 + FFmpeg MJPEG.
   * Uses auto-loop to overcome Android's 180s screenrecord limit.
   * FFmpeg MJPEG converter stays running; ADB screenrecord restarts every 180s.
   */
  public startScreenStream(deviceId: string, window: BrowserWindow) {
    if (this.isStreamingActive && this.currentDeviceId === deviceId) {
      return;
    }

    this.stopScreenStream();
    this.currentDeviceId = deviceId;
    this.currentWindow = window;
    this.lastFrameSentTime = 0;
    this.isStreamingActive = true;

    // Start FFmpeg MJPEG converter — stays running for the entire stream session
    this.ffmpegStreamProcess = spawn(this.ffmpegPath, [
      '-f', 'h264',
      '-i', 'pipe:0',
      '-vf', 'scale=720:-1',
      '-f', 'image2pipe',
      '-vcodec', 'mjpeg',
      '-q:v', '5',
      'pipe:1'
    ]);

    this.ffmpegStreamProcess.on('error', () => {});
    this.ffmpegStreamProcess.stdin?.on('error', () => {});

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

    // Auto-loop ADB screenrecord every 180s to keep the stream alive indefinitely
    const spawnStreamScreenrecord = () => {
      if (!this.isStreamingActive || !this.ffmpegStreamProcess) return;

      const adbProc = spawn(this.adbPath, [
        '-s', deviceId,
        'exec-out',
        'screenrecord',
        '--time-limit', '180',
        '--bit-rate', '4000000',
        '--output-format=h264',
        '-'
      ]);

      this.screenStreamProcess = adbProc;
      adbProc.on('error', () => {});
      adbProc.stdout?.on('error', () => {});

      if (adbProc.stdout && this.ffmpegStreamProcess?.stdin) {
        adbProc.stdout.pipe(this.ffmpegStreamProcess.stdin, { end: false });
      }

      adbProc.on('close', () => {
        if (this.screenStreamProcess === adbProc) {
          this.screenStreamProcess = null;
        }
        // Auto-restart for next 180s segment if stream is still active
        if (this.isStreamingActive) {
          spawnStreamScreenrecord();
        }
      });
    };

    spawnStreamScreenrecord();
  }

  public stopScreenStream() {
    this.isStreamingActive = false;

    if (this.screenStreamProcess) {
      this.screenStreamProcess.stdout?.unpipe();
      this.screenStreamProcess.kill('SIGKILL');
      this.screenStreamProcess = null;
    }
    if (this.ffmpegStreamProcess) {
      this.ffmpegStreamProcess.stdin?.destroy();
      this.ffmpegStreamProcess.kill('SIGKILL');
      this.ffmpegStreamProcess = null;
    }
  }
  private logToFileStream: fs.WriteStream | null = null;
  private logToFilePath: string | null = null;
  private logToFileFormat: 'text' | 'json' = 'text';
  private logToFileBuffer: string[] = [];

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

        // Write to log file if active
        if (this.logToFileStream) {
          if (this.logToFileFormat === 'text') {
            this.logToFileStream.write(lines.join('\n') + '\n');
          } else {
            this.logToFileBuffer.push(...lines);
          }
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

  public startLogToFile(format: 'text' | 'json' = 'text'): { success: boolean; filePath: string } {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const downloadsDir = path.join(os.homedir(), 'Downloads');
    this.logToFileFormat = format;
    this.logToFileBuffer = [];
    this.logToFilePath = path.join(downloadsDir, `logcat_${timestamp}.logcat`);

    try {
      this.logToFileStream = fs.createWriteStream(this.logToFilePath, { flags: 'a' });
      return { success: true, filePath: this.logToFilePath };
    } catch (e) {
      console.error('Failed to start log-to-file:', e);
      return { success: false, filePath: '' };
    }
  }

  public stopLogToFile(): { filePath: string | null } {
    const filePath = this.logToFilePath;
    if (this.logToFileStream) {
      if (this.logToFileFormat === 'json') {
        const jsonObj = buildAndroidStudioLogcatJson(this.logToFileBuffer);
        this.logToFileStream.write(JSON.stringify(jsonObj, null, 2));
      }
      this.logToFileStream.end();
      this.logToFileStream = null;
    }
    this.logToFilePath = null;
    this.logToFileBuffer = [];
    return { filePath };
  }

  /**
   * Start screen recording using fragmented MP4 format.
   * Uses a screenrecord auto-loop to overcome Android's 180s limit.
   * Fragmented MP4 (-movflags +frag_keyframe+empty_moov) ensures the
   * file is always playable even if the process is killed abruptly.
   */
  public async startRecording(deviceId: string, options: RecordingOptions): Promise<{ success: boolean; message: string }> {
    if (this.ffmpegRecordProcess || this.recordStreamProcess) {
      return { success: false, message: 'Recording is already running' };
    }

    this.recordingOptions = options;
    this.isRecordingActive = true;
    this.recordingLogcatBuffer = [];

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const folderName = `Android_Record_${timestamp}`;
    const downloadsDir = path.join(os.homedir(), 'Downloads');
    this.currentSessionFolderPath = path.join(downloadsDir, folderName);
    fs.mkdirSync(this.currentSessionFolderPath, { recursive: true });

    const rawVideoPath = path.join(this.currentSessionFolderPath, 'raw_video.mp4');

    return new Promise((resolve) => {
      // 1. Start FFmpeg with fragmented MP4 — file is always valid, no moov finalization needed
      this.ffmpegRecordProcess = spawn(this.ffmpegPath, [
        '-use_wallclock_as_timestamps', '1',
        '-r', '30',
        '-f', 'h264',           // Explicitly tell FFmpeg input is raw H.264
        '-i', 'pipe:0',
        '-c:v', 'copy',
        '-movflags', '+frag_keyframe+empty_moov',  // Fragmented MP4: always playable
        '-y',
        rawVideoPath
      ]);

      this.ffmpegRecordProcess.on('error', (err) => {
        console.error('[Recording] FFmpeg process error:', err.message);
      });
      this.ffmpegRecordProcess.stdin?.on('error', () => {});

      this.ffmpegRecordProcess.stderr?.on('data', (data: Buffer) => {
        // Log FFmpeg stderr for debugging (only errors)
        const msg = data.toString();
        if (msg.includes('Error') || msg.includes('error') || msg.includes('Invalid')) {
          console.error('[Recording] FFmpeg:', msg.trim());
        }
      });

      // 2. Auto-loop screenrecord to overcome Android's 180s hard limit
      const spawnScreenrecord = () => {
        if (!this.isRecordingActive || !this.ffmpegRecordProcess) return;

        const adbProc = spawn(this.adbPath, [
          '-s', deviceId,
          'exec-out',
          'screenrecord',
          '--time-limit', '180',
          '--bit-rate', '6000000',
          '--output-format=h264',
          '-'
        ]);

        this.recordStreamProcess = adbProc;
        adbProc.on('error', () => {});
        adbProc.stdout?.on('error', () => {});

        if (adbProc.stdout && this.ffmpegRecordProcess?.stdin) {
          adbProc.stdout.pipe(this.ffmpegRecordProcess.stdin, { end: false });
        }

        adbProc.on('close', () => {
          if (this.recordStreamProcess === adbProc) {
            this.recordStreamProcess = null;
          }
          // Auto-restart for next 180s segment if still recording
          if (this.isRecordingActive) {
            spawnScreenrecord();
          }
        });
      };

      spawnScreenrecord();

      // 3. Audio recording via Mac microphone if enabled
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
          console.error('[Recording] Audio process error:', err);
          this.audioRecordProcess = null;
        });
      }

      setTimeout(() => {
        resolve({ success: true, message: 'Recording started successfully' });
      }, 500);
    });
  }

  /**
   * Stop recording and finalize output files.
   * Because we use fragmented MP4, the raw_video.mp4 is always valid
   * even if FFmpeg is killed — no moov finalization step needed.
   */
  public async stopRecording(deviceId: string): Promise<RecordingResult> {
    this.isRecordingActive = false;
    const sessionFolder = this.currentSessionFolderPath || path.join(os.homedir(), 'Downloads');
    const rawVideoPath = path.join(sessionFolder, 'raw_video.mp4');
    const rawAudioPath = path.join(sessionFolder, 'raw_audio.aac');
    const finalVideoPath = path.join(sessionFolder, 'video.mp4');
    const finalLogcatPath = path.join(sessionFolder, 'logcat.logcat.gz');

    // 1. Kill ADB screenrecord stream first
    if (this.recordStreamProcess) {
      this.recordStreamProcess.stdout?.unpipe();
      this.recordStreamProcess.kill('SIGKILL');
      this.recordStreamProcess = null;
    }

    // 2. Gracefully close FFmpeg stdin, then wait for it to exit
    const ffmpegExitPromise = new Promise<void>((resolve) => {
      if (!this.ffmpegRecordProcess) {
        resolve();
        return;
      }

      const proc = this.ffmpegRecordProcess;

      // Safety timeout: force kill after 5s if FFmpeg hangs
      const killTimer = setTimeout(() => {
        try { proc.kill('SIGKILL'); } catch (e) {}
        resolve();
      }, 5000);

      proc.on('close', () => {
        clearTimeout(killTimer);
        resolve();
      });

      // Close stdin to signal EOF — FFmpeg will flush and exit cleanly
      try {
        proc.stdin?.end();
      } catch (e) {}

      this.ffmpegRecordProcess = null;
    });

    // 3. Stop audio recording
    if (this.audioRecordProcess) {
      try {
        this.audioRecordProcess.stdin?.end();
        this.audioRecordProcess.kill('SIGINT');
      } catch (e) {}
      this.audioRecordProcess = null;
    }

    // 4. Wait for FFmpeg to finish writing
    await ffmpegExitPromise;

    // 5. Small extra delay to ensure filesystem sync
    await new Promise(r => setTimeout(r, 500));

    // 6. Process output files
    const hasRawVideo = fs.existsSync(rawVideoPath) && fs.statSync(rawVideoPath).size > 0;
    const hasRawAudio = fs.existsSync(rawAudioPath) && fs.statSync(rawAudioPath).size > 100;

    const finishRecording = (): RecordingResult => {
      // Export Logcat if requested (compressed with Gzip)
      let exportedLogPath: string | undefined;
      if (this.recordingOptions.autoExportLogcat && this.recordingLogcatBuffer.length > 0) {
        try {
          let rawContent: string;
          if (this.recordingOptions.logFormat === 'json') {
            const jsonObj = buildAndroidStudioLogcatJson(this.recordingLogcatBuffer);
            rawContent = JSON.stringify(jsonObj, null, 2);
          } else {
            rawContent = this.recordingLogcatBuffer.join('\n');
          }
          const compressedBuffer = zlib.gzipSync(Buffer.from(rawContent, 'utf-8'));
          fs.writeFileSync(finalLogcatPath, compressedBuffer);
          exportedLogPath = finalLogcatPath;
        } catch (e) {
          console.error('Failed to write compressed logcat file:', e);
        }
      }

      const videoExists = fs.existsSync(finalVideoPath);
      return {
        success: videoExists || hasRawVideo,
        folderPath: sessionFolder,
        videoPath: videoExists ? finalVideoPath : (hasRawVideo ? rawVideoPath : undefined),
        logcatPath: exportedLogPath
      };
    };

    if (hasRawVideo && hasRawAudio) {
      // Merge video + audio
      return new Promise((resolve) => {
        exec(
          `"${this.ffmpegPath}" -i "${rawVideoPath}" -i "${rawAudioPath}" -c:v copy -c:a aac -shortest -y "${finalVideoPath}"`,
          () => {
            try {
              if (fs.existsSync(rawVideoPath)) fs.unlinkSync(rawVideoPath);
              if (fs.existsSync(rawAudioPath)) fs.unlinkSync(rawAudioPath);
            } catch (e) {}
            resolve(finishRecording());
          }
        );
      });
    } else if (hasRawVideo) {
      try {
        fs.renameSync(rawVideoPath, finalVideoPath);
      } catch (e) {
        console.error('Failed to rename raw video:', e);
      }
      return finishRecording();
    } else {
      return finishRecording();
    }
  }
}
