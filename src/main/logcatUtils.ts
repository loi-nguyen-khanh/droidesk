import { AdbDevice } from '../types';

export interface LogcatHeader {
  logLevel: string;
  pid: number;
  tid: number;
  applicationId: string;
  processName: string;
  tag: string;
  timestamp: {
    seconds: number;
    nanos: number;
  };
}

export interface AndroidStudioLogcatMessage {
  header: LogcatHeader;
  message: string;
}

export function parseLogcatLineToAndroidStudioMessage(rawLine: string): AndroidStudioLogcatMessage {
  const line = rawLine.trim();

  // Threadtime format regex: MM-DD HH:MM:SS.mmm PID TID LEVEL TAG: MESSAGE
  // Example: 08-06 17:50:00.123  1569  5691 I RenderThread: message body
  const match = line.match(/^(\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}\.\d{3})\s+(\d+)\s+(\d+)\s+([VDIWEF])\s+([^:]+):\s*(.*)$/);

  const levelMap: Record<string, string> = {
    V: 'VERBOSE',
    D: 'DEBUG',
    I: 'INFO',
    W: 'WARN',
    E: 'ERROR',
    F: 'FATAL'
  };

  if (!match) {
    return {
      header: {
        logLevel: 'INFO',
        pid: 0,
        tid: 0,
        applicationId: 'System',
        processName: 'System',
        tag: 'System',
        timestamp: {
          seconds: Math.floor(Date.now() / 1000),
          nanos: (Date.now() % 1000) * 1000000
        }
      },
      message: line
    };
  }

  const [, timeStr, pidStr, tidStr, levelChar, tagStr, messageStr] = match;

  const now = new Date();
  const currentYear = now.getFullYear();
  const parsedDate = new Date(`${currentYear}-${timeStr}`);
  const timestampMs = isNaN(parsedDate.getTime()) ? Date.now() : parsedDate.getTime();

  const tag = tagStr.trim();
  const pid = parseInt(pidStr, 10) || 0;
  const tid = parseInt(tidStr, 10) || 0;

  return {
    header: {
      logLevel: levelMap[levelChar] || 'INFO',
      pid,
      tid,
      applicationId: tag,
      processName: tag,
      tag,
      timestamp: {
        seconds: Math.floor(timestampMs / 1000),
        nanos: (timestampMs % 1000) * 1000000
      }
    },
    message: messageStr
  };
}

export function buildAndroidStudioLogcatJson(lines: string[], device?: AdbDevice | null) {
  const messages = lines.map((line) => parseLogcatLineToAndroidStudioMessage(line));

  return {
    metadata: {
      device: {
        deviceId: device?.id || '192.168.1.56:5555',
        name: device?.model || 'rockchip rk3368',
        serialNumber: device?.id || '192.168.1.56:5555',
        isOnline: true,
        release: '8.1',
        apiLevel: {
          majorVersion: 27,
          minorVersion: 0
        },
        featureLevel: 27,
        model: device?.model || 'rk3368',
        type: 'HANDHELD',
        isEmulator: false
      },
      filter: '',
      projectApplicationIds: []
    },
    logcatMessages: messages
  };
}
