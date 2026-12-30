import { LogcatEntry } from '../types';

// Threadtime format: 08-06 17:50:00.123 1234 5678 D Tag: Message
const THREADTIME = /^(\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}\.\d+)\s+(\d+)\s+(\d+)\s+([VDIWEF])\s+([^:]+):\s+(.*)$/;

let nextId = 0;

export const parseLogcatLine = (raw: string): LogcatEntry => {
  const match = raw.match(THREADTIME);
  if (!match) return { id: nextId++, date: '', pid: '', level: 'I', tag: 'System', message: raw, raw };
  return {
    id: nextId++,
    date: match[1],
    pid: match[2],
    level: match[4] as LogcatEntry['level'],
    tag: match[5].trim(),
    message: match[6],
    raw
  };
};
